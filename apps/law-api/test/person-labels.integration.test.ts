import type { LawSession } from '@fokus/auth';
import type { LawPeopleExport, LawPeopleImportPreview, LawPeopleListPage, LawPersonLabels } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, registerPeopleRoutes } from '../src/people.js';
import { PersonMergeService } from '../src/person-merge.js';
import { buildRouteTestApp } from './helpers/route-app.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Person labels integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const SECRET = 'synthetic-person-key-'.padEnd(48, 'x');
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId },
});

integration('profession and tags of a contact in isolated MySQL (Jorge, 30/12/2026)', { timeout: 30_000 }, () => {
  let pool: Pool;
  let people: PeopleService;
  const lead = sessionFor('lead-synthetic');
  const call = async <T>(role: LawRole, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: Record<string, unknown>, session = lead) => {
    const app = buildRouteTestApp({ session, authorization: resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false }) });
    registerPeopleRoutes(app, pool, SECRET);
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as T };
  };
  const names = async (role: LawRole, query: Record<string, string>) =>
    (await call<LawPeopleListPage>(role, 'GET', `/people?${new URLSearchParams(query)}`)).body.people.map((person) => person.fullName);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    people = new PeopleService(pool, SECRET);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('keeps one spelling per unit, filters the list, and a name nobody uses leaves the suggestions', async () => {
    const officer = await people.create(lead, { fullName: 'Ana Etiquetada', professions: ['Policial  militar', 'policial militar'], tags: ['Plantão', 'Testemunha frequente'] });
    expect(officer).toMatchObject({ professions: ['Policial militar'], tags: ['Plantão', 'Testemunha frequente'] });
    const second = await people.create(lead, { fullName: 'Bruno Etiquetado', professions: ['POLICIAL MILITAR'], tags: ['plantao'] });
    expect(second).toMatchObject({ professions: ['Policial militar'], tags: ['Plantão'] });
    await people.create(lead, { nature: 'legal', fullName: 'Clínica Etiquetada Ltda', tags: ['Plantão'] });
    expect(await names('server', { tag: 'plantão' })).toEqual(['Ana Etiquetada', 'Bruno Etiquetado', 'Clínica Etiquetada Ltda']);
    expect(await names('server', { tag: 'Plantão', profession: 'Policial militar', q: 'Bruno' })).toEqual(['Bruno Etiquetado']);
    expect(await names('server', { profession: 'Plantão' })).toEqual([]);
    await people.update(lead, second.id, { documents: [{ type: 'cpf', number: '52998224725' }] });
    const byCpf = async (tag: string) => (await call<LawPeopleListPage>('server', 'POST', '/people/search', { taxId: '52998224725', tag })).body.people.length;
    expect([await byCpf('Plantão'), await byCpf('Testemunha frequente')]).toEqual([1, 0]);

    // Sem o campo, nada muda; com a lista vazia, sai.
    expect(await people.update(lead, officer.id, { fullName: 'Ana Etiquetada' })).toMatchObject({ tags: ['Plantão', 'Testemunha frequente'] });
    expect(await people.update(lead, officer.id, { tags: [] })).toMatchObject({ professions: ['Policial militar'], tags: [] });
    expect((await call<LawPersonLabels>('server', 'GET', '/people/labels')).body).toEqual({ professions: ['Policial militar'], tags: ['Plantão'] });
    expect((await call<LawPersonLabels>('server', 'GET', '/people/labels', undefined, sessionFor('lead-synthetic', 'other-unit'))).body).toEqual({ professions: [], tags: [] });
  });

  it('refuses a profession on a company, a blank name and more than the limit', async () => {
    const send = (payload: Record<string, unknown>) => call('lead', 'POST', '/people', payload);
    expect((await send({ nature: 'legal', fullName: 'Empresa Com Profissão', professions: ['Médico(a)'] })).status).toBe(422);
    expect((await send({ fullName: 'Etiqueta Vazia', tags: [' '] })).status).toBe(400);
    expect((await send({ fullName: 'Etiqueta Com Barra', tags: ['a | b'] })).status).toBe(400);
    expect((await send({ fullName: 'Etiqueta Longa', tags: ['x'.repeat(61)] })).status).toBe(400);
    expect((await send({ fullName: 'Muitas Etiquetas', tags: Array.from({ length: 11 }, (_, index) => `e${index}`) })).status).toBe(400);
    const company = await people.create(lead, { nature: 'legal', fullName: 'Empresa Editada Sintética' });
    expect((await call('lead', 'PATCH', `/people/${company.id}`, { professions: ['Médico(a)'] })).status).toBe(422);
  });

  it('hides the labels of a restricted person from who does not read the level: record, list, filter, suggestion and file', async () => {
    const hidden = await people.create(lead, { fullName: 'Sigilosa Etiquetada', confidentialityLevel: 3, professions: ['Perito(a)'], tags: ['Protegida'] }, 'lead');
    expect(await people.detail(lead, hidden.id, 'server')).toMatchObject({ restricted: true, professions: [], tags: [] });
    expect(await names('server', { tag: 'Protegida' })).toEqual([]);
    expect(await names('lead', { tag: 'Protegida' })).toEqual(['Sigilosa Etiquetada']);
    const row = (await call<LawPeopleListPage>('server', 'GET', '/people?q=Sigilosa')).body.people[0]!;
    expect([row.professions, row.tags]).toEqual([[], []]);
    expect(JSON.stringify((await call<LawPersonLabels>('server', 'GET', '/people/labels')).body)).not.toContain('Protegida');
    expect((await call<LawPersonLabels>('lead', 'GET', '/people/labels')).body.tags).toContain('Protegida');
  });

  it('goes out and comes back in the spreadsheet', async () => {
    const file = await call<LawPeopleExport>('lead', 'POST', '/people/export', { documents: false, tag: 'Plantão' });
    expect(file.body).toMatchObject({ exported: 2, withheld: 0 });
    expect(file.body.content).toContain('"Policial militar";"Plantão"');
    const content = 'Nome;Profissão;Etiquetas\nCarla Importada;Médico(a);plantao | Perícia\nEmpresa;;\n';
    expect((await call<LawPeopleImportPreview>('lead', 'POST', '/people/import/preview', { content })).body).toMatchObject({ ignoredColumns: [] });
    expect((await call('lead', 'POST', '/people/import', { content, confirmedLines: [] })).status).toBe(200);
    const [carla] = await people.list(lead, { query: 'Carla Importada' });
    expect(await people.detail(lead, carla!.id)).toMatchObject({ professions: ['Médico(a)'], tags: ['Perícia', 'Plantão'] });
  });

  it('joins the labels in the merge and gives them back on undo', async () => {
    const stays = await people.create(lead, { fullName: 'Unificada Etiquetada', birthDate: '1980-02-03', tags: ['Plantão'] });
    const leaves = await people.create(lead, { fullName: 'Unificada Etiquetada', birthDate: '1980-02-03', professions: ['Médico(a)'], tags: ['Plantão', 'Perícia'], confirmDuplicateName: true });
    const merges = new PersonMergeService(pool, SECRET);
    const merge = await merges.merge(lead, stays.id, { absorbedId: leaves.id, reason: 'Mesma pessoa nos autos fictícios' });
    expect(merge.moved).toMatchObject({ labels: 2 });
    expect(await people.detail(lead, stays.id)).toMatchObject({ professions: ['Médico(a)'], tags: ['Perícia', 'Plantão'] });
    await merges.undo(lead, merge.id);
    expect(await people.detail(lead, stays.id)).toMatchObject({ professions: [], tags: ['Plantão'] });
    expect(await people.detail(lead, leaves.id)).toMatchObject({ professions: ['Médico(a)'], tags: ['Perícia', 'Plantão'] });
    const [links] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM law_person_label_links WHERE person_id = ?', [leaves.id]);
    expect(Number(links[0]!.total)).toBe(3);
  });
});
