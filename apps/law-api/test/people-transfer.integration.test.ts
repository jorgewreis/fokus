import type { LawSession } from '@fokus/auth';
import type { LawPeopleExport, LawPeopleImportPreview, LawPeopleImportResult, LawPersonDuplicatePairs } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, registerPeopleRoutes } from '../src/people.js';
import { PeopleTransferService } from '../src/people-transfer.js';
import { PersonMergeService } from '../src/person-merge.js';
import { buildRouteTestApp } from './helpers/route-app.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('People transfer integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const SECRET = 'synthetic-person-key-'.padEnd(48, 'x');
const CPF = '52998224725';
const OTHER_CPF = '11144477735';
const CNPJ = '11222333000181';
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId },
});

integration('contact search by CPF, import, export and duplicate review in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let people: PeopleService;
  const lead = sessionFor('lead-synthetic');
  const server = sessionFor('server-synthetic');
  const appFor = (session: LawSession, role: LawRole) => {
    const app = buildRouteTestApp({ session, authorization: resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false }) });
    registerPeopleRoutes(app, pool, SECRET);
    return app;
  };
  const post = async <T>(role: LawRole, url: string, payload: Record<string, unknown>, session = role === 'lead' ? lead : server) => {
    const response = await appFor(session, role).inject({ method: 'POST', url, payload });
    return { status: response.statusCode, body: (response.body ? response.json() : null) as T };
  };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    people = new PeopleService(pool, SECRET);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('imports what is ready, asks about a repeated name, leaves out who is registered and finds the person by CPF', async () => {
    await people.create(lead, { fullName: 'José Homônimo' });
    await people.create(lead, { fullName: 'Já Cadastrada', documents: [{ type: 'cpf', number: OTHER_CPF }] });
    const content = `Nome;CPF;CNPJ;Telefone\nImportada Sintética;529.982.247-25;;73 99999-0000\nJOSE HOMONIMO;;;\nOutra Grafia;${OTHER_CPF};;\nRepetida No Arquivo;${CPF};;\n`
      + `Errada Sintética;123;;\nEmpresa Importada Ltda;;${CNPJ};\nImportada sintetica;;;\n`;
    const preview = await post<LawPeopleImportPreview>('server', '/people/import/preview', { content });
    expect(preview.status).toBe(200);
    expect(preview.body.rows.map((row) => [row.line, row.status, ...row.problems])).toEqual([[2, 'ready'], [3, 'same_name'], [4, 'existing', 'tax_id_registered'],
      [5, 'existing', 'tax_id_repeated'], [6, 'invalid', 'cpf'], [7, 'ready'], [8, 'same_name']]);
    expect(preview.body.counts).toEqual({ ready: 2, same_name: 2, existing: 2, invalid: 1 });
    expect(JSON.stringify(preview.body)).not.toContain(CPF);
    expect((await people.list(lead, { query: 'Importada' })).length).toBe(0);

    const result = await post<LawPeopleImportResult>('server', '/people/import', { content, confirmedLines: [3, 4, 6] });
    expect(result.body.created).toBe(3);
    expect(result.body.left.map((row) => row.line)).toEqual([4, 5, 6, 8]);
    // Importar de novo o mesmo arquivo não duplica quem entrou com documento.
    const again = await post<LawPeopleImportPreview>('server', '/people/import/preview', { content });
    expect(again.body.counts.ready).toBe(0);

    const byCpf = await post<{ people: Array<{ fullName: string }> }>('server', '/people/search', { taxId: CPF });
    expect(byCpf.body.people.map((person) => person.fullName)).toEqual(['Importada Sintética']);
    expect(JSON.stringify(byCpf.body)).not.toContain(CPF);
    expect((await post<{ people: Array<{ fullName: string }> }>('server', '/people/search', { taxId: CNPJ, nature: 'legal' })).body.people.map((person) => person.fullName)).toEqual(['Empresa Importada Ltda']);
    const [company] = (await people.list(lead, { taxId: CNPJ }));
    expect((await post<{ people: unknown[] }>('server', '/people/search', { taxId: CNPJ, nature: 'legal', excludeSubtreeOf: company!.id })).body.people).toEqual([]);
    expect((await post<{ people: unknown[] }>('server', '/people/search', { taxId: CPF }, sessionFor('server-synthetic', 'other-unit'))).body.people).toEqual([]);
    expect((await post('server', '/people/search', { taxId: '5299822' })).status).toBe(400);
    const [audit] = await pool.execute<RowDataPacket[]>("SELECT event_data AS data FROM law_audit_events WHERE action_code = 'person.imported'");
    expect(audit.map((row) => row.data)).toEqual([{ created: 3, left: 4 }]);
  });

  it('exports in the columns of the import, with documents only when asked, and keeps the restricted people out', async () => {
    const restricted = await people.create(lead, { fullName: 'Sigilosa Exportada', confidentialityLevel: 3, documents: [{ type: 'cpf', number: '39053344705' }] }, 'lead');
    expect((await post('server', '/people/export', { documents: true })).status).toBe(403);
    const plain = await post<LawPeopleExport>('lead', '/people/export', { documents: false, query: 'Importada' });
    expect(plain.body).toMatchObject({ exported: 2, withheld: 0 });
    expect(plain.body.content).not.toContain(CPF);
    const full = await post<LawPeopleExport>('lead', '/people/export', { documents: true, query: 'Importada', nature: 'natural' });
    expect(full.body.content).toContain('"Física";"Importada Sintética";"";"52998224725";""');
    expect(full.body.content).toContain('"73999990000"');
    // Filtrada por CPF, a lista exporta só essa pessoa.
    expect((await post<LawPeopleExport>('lead', '/people/export', { documents: false, taxId: CPF })).body.exported).toBe(1);
    // O arquivo exportado volta inteiro: todos são reconhecidos pelo CPF.
    const back = await post<LawPeopleImportPreview>('lead', '/people/import/preview', { content: full.body.content });
    expect(back.body).toMatchObject({ counts: { ready: 0, same_name: 0, existing: 1, invalid: 0 }, ignoredColumns: [] });

    // Quem não lê o grau não confirma de quem é o CPF nem a recebe no arquivo.
    expect((await post<{ people: unknown[] }>('server', '/people/search', { taxId: '39053344705' })).body.people).toEqual([]);
    expect((await post<{ people: Array<{ id: string }> }>('lead', '/people/search', { taxId: '39053344705' })).body.people.map((person) => person.id)).toEqual([restricted.id]);
    // Quem revela documentos sem ler todos os graus recebe só os que lê, com a conta dos demais.
    const transfer = new PeopleTransferService(pool, SECRET);
    const partial = await transfer.export(server, 'server', { documents: false, query: 'Exportada' });
    expect(partial).toMatchObject({ exported: 0, withheld: 1 });
    expect(partial.content).not.toContain('Sigilosa');
    // Nem a conferência da planilha: o número só é recusado na importação, que fica na auditoria.
    const probe = { content: 'Nome;CPF\nSondagem Sintética;39053344705\n' };
    expect((await post<LawPeopleImportPreview>('server', '/people/import/preview', probe)).body.rows).toMatchObject([{ status: 'ready', problems: [] }]);
    expect((await post<LawPeopleImportPreview>('lead', '/people/import/preview', probe)).body.rows).toMatchObject([{ status: 'existing' }]);
    expect((await post<LawPeopleImportResult>('server', '/people/import', probe)).body).toMatchObject({ created: 0, left: [{ status: 'existing' }] });
    const [audit] = await pool.execute<RowDataPacket[]>("SELECT event_data AS data FROM law_audit_events WHERE action_code = 'person.exported' ORDER BY occurred_at");
    expect(audit.map((row) => row.data)).toEqual([{ exported: 2, documents: false, withheld: 0 }, { exported: 1, documents: true, withheld: 0 }, { exported: 1, documents: false, withheld: 0 }, { exported: 0, documents: false, withheld: 1 }]);
  });

  it('reviews the pairs of the unit: strongest first, dismissed ones aside, gone after the merge', async () => {
    const [a, b] = [await people.create(lead, { fullName: 'Par Forte Sintético', birthDate: '1980-02-03' }),
      await people.create(lead, { fullName: 'PAR FORTE SINTETICO', birthDate: '1980-02-03', confirmDuplicateName: true })];
    const c = await people.create(lead, { fullName: 'Par de Tal Sintético', birthDate: '1980-02-03' });
    const read = async (query = '') => (await appFor(lead, 'lead').inject({ method: 'GET', url: `/people/duplicates${query}` })).json<LawPersonDuplicatePairs>();
    const ids = (pairs: LawPersonDuplicatePairs) => pairs.pairs.map((pair) => pair.people.map((person) => person.id).sort().join());
    const key = (...pair: Array<{ id: string }>) => pair.map((person) => person.id).sort().join();
    const first = await read();
    expect(ids(first)[0]).toBe(key(a, b));
    expect([...first.pairs[0]!.reasons].sort()).toEqual(['name_birth_date', 'same_name']);
    expect(ids(first)).toEqual(expect.arrayContaining([key(a, c), key(b, c)]));
    expect(first.pairs[0]!.people[0]).toMatchObject({ birthDate: '1980-02-03', processes: 0, city: null });
    expect((await appFor(server, 'server').inject({ method: 'GET', url: '/people/duplicates' })).statusCode).toBe(403);

    expect((await post('lead', '/people/duplicates/dismiss', { personIds: [c.id, a.id] })).status).toBe(204);
    expect((await post('lead', '/people/duplicates/dismiss', { personIds: [a.id, c.id] })).status).toBe(204);
    expect(ids(await read())).not.toContain(key(a, c));
    expect((await new PersonMergeService(pool, SECRET).duplicates(lead, a.id, 'lead')).map((person) => person.id)).toEqual([b.id]);
    const aside = await read('?dismissed=true');
    expect([ids(aside), aside.dismissed]).toEqual([[key(a, c)], 1]);
    expect((await post('lead', '/people/duplicates/restore', { personIds: [a.id, c.id] })).status).toBe(204);
    expect(ids(await read())).toContain(key(a, c));
    const [audit] = await pool.execute<RowDataPacket[]>("SELECT action_code AS action FROM law_audit_events WHERE action_code LIKE 'person.duplicate.%' ORDER BY occurred_at");
    expect(audit.map((row) => row.action)).toEqual(['person.duplicate.dismissed', 'person.duplicate.restored']);
    expect((await post('lead', '/people/duplicates/dismiss', { personIds: [a.id, 'nobody'] })).status).toBe(404);

    await post('lead', '/people/duplicates/dismiss', { personIds: [b.id, c.id] });
    expect((await post('lead', `/people/${a.id}/merge`, { absorbedId: b.id, reason: 'Mesma pessoa nos autos fictícios' })).status).toBe(201);
    const after = await read();
    expect(ids(after)).not.toContain(key(a, b));
    expect(after.dismissed).toBe(0);
  });

  it('imports five hundred lines in one request', async () => {
    const content = `Nome;E-mail\n${Array.from({ length: 500 }, (_, index) => `Volume Sintético ${index};volume${index}@exemplo.test`).join('\n')}`;
    const started = Date.now();
    const result = await post<LawPeopleImportResult>('lead', '/people/import', { content });
    expect(result.body).toEqual({ created: 500, left: [] });
    expect(Date.now() - started).toBeLessThan(25_000);
  });
});
