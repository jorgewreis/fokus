import type { LawSession } from '@fokus/auth';
import type { LawPersonDetail } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, registerPeopleRoutes } from '../src/people.js';
import { PersonHasSubordinatesError, PersonOrganError } from '../src/organ-hierarchy.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { buildRouteTestApp } from './helpers/route-app.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Organ hierarchy integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const SECRET = 'synthetic-person-key-'.padEnd(48, 'x');
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId },
});
const cnjOf = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const refusal = (error: unknown) => (error instanceof PersonOrganError ? error.refusal : error);

integration('organ hierarchy in isolated MySQL (REI-799)', { timeout: 60_000 }, () => {
  let pool: Pool;
  let people: PeopleService;
  const lead = sessionFor('lead-synthetic');
  const server = sessionFor('server-synthetic');
  const otherUnit = sessionFor('lead-synthetic', 'other-unit');
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    people = new PeopleService(pool, SECRET);
  }, 60_000);
  afterAll(async () => pool?.end());

  const organ = (name: string, parentId?: string | null, session: LawSession = lead): Promise<LawPersonDetail> =>
    people.create(session, { nature: 'legal', fullName: name, ...(parentId === undefined ? {} : { parentId }) });
  /** Uma cadeia de `size` órgãos, do de nível mais alto ao último. */
  async function chain(prefix: string, size: number): Promise<LawPersonDetail[]> {
    const made: LawPersonDetail[] = [];
    for (let level = 1; level <= size; level += 1) made.push(await organ(`${prefix} nível ${level}`, made.at(-1)?.id));
    return made;
  }

  it('saves a valid parent and shows the same tree from any organ of the branch, with the caminho and the counts', async () => {
    const police = await organ('Polícia Civil 799', null);
    const department = await people.create(lead, { nature: 'legal', fullName: 'Departamento de Polícia Metropolitana Sintética 799', tradeName: 'DPM', parentId: police.id });
    const station = await people.create(lead, { nature: 'legal', fullName: 'Primeira Delegacia Territorial Sintética 799', tradeName: '1ª DT', parentId: department.id });
    await people.create(lead, { nature: 'legal', fullName: 'Segunda Delegacia Territorial Sintética 799', tradeName: '2ª DT', parentId: department.id });

    expect(station.parentId).toBe(department.id);
    expect(station.parent).toEqual({ id: department.id, label: 'Polícia Civil 799 › DPM' });
    expect(police.parent).toBeNull();

    const fromStation = await people.structure(lead, 'lead', true, station.id);
    const fromPolice = await people.structure(lead, 'lead', true, police.id);
    expect(fromStation.nodes).toEqual(fromPolice.nodes);
    expect(fromStation).toMatchObject({ currentId: station.id, rootId: police.id, truncated: false });
    expect(fromStation.nodes.map((node) => [node.level, node.tradeName ?? node.fullName, node.subordinates, node.processes])).toEqual([
      [1, 'Polícia Civil 799', 1, 0],
      [2, 'DPM', 2, 0],
      [3, '1ª DT', 0, 0],
      [3, '2ª DT', 0, 0],
    ]);
    expect(fromStation.nodes.map((node) => node.parentId)).toEqual([null, police.id, department.id, department.id]);
    // Sem permissão de ler processos, a contagem não aparece.
    expect((await people.structure(lead, 'lead', false, station.id)).nodes.every((node) => node.processes === null)).toBe(true);

    const [found] = (await people.list(lead, { query: '1ª DT' })).filter((person) => person.id === station.id);
    expect(found?.parentPath).toBe('Polícia Civil 799 › DPM');
  });

  it('abbreviates long names in the caminho of the lists and the detail', async () => {
    const top = await organ('Secretaria de Segurança Pública do Estado da Bahia Sintética');
    const child = await organ('Superintendência de Polícia Técnica', top.id);
    const grandchild = await organ('Laboratório Sintético', child.id);
    const [item] = (await people.list(lead, { query: 'Laboratório Sintético' })).filter((person) => person.id === grandchild.id);
    expect(item?.parentPath).toBe('Secretaria de Segurança Pública… › Superintendência de Polícia Téc…');
    expect((await people.detail(lead, grandchild.id)).parent?.label).toBe(item?.parentPath);
  });

  it('refuses a cycle, including below a subordinate, with a clear reason', async () => {
    const [top, middle, bottom] = await chain('Ciclo Sintético', 3) as [LawPersonDetail, LawPersonDetail, LawPersonDetail];
    expect(refusal(await people.update(lead, top.id, { parentId: top.id }).catch((error: unknown) => error))).toBe('cycle');
    expect(refusal(await people.update(lead, top.id, { parentId: middle.id }).catch((error: unknown) => error))).toBe('cycle');
    expect(refusal(await people.update(lead, top.id, { parentId: bottom.id }).catch((error: unknown) => error))).toBe('cycle');
    expect((await people.detail(lead, top.id)).parentId).toBeNull();
  });

  it('keeps the search of the parent field free of the organ and of its subordinates', async () => {
    const [top, middle, bottom] = await chain('Busca Sintética', 3) as [LawPersonDetail, LawPersonDetail, LawPersonDetail];
    const all = (await people.list(lead, { query: 'Busca Sintética', nature: 'legal' })).map((person) => person.id);
    expect(all).toEqual(expect.arrayContaining([top.id, middle.id, bottom.id]));
    const options = (await people.list(lead, { query: 'Busca Sintética', nature: 'legal', excludeSubtreeOf: middle.id })).map((person) => person.id);
    expect(options).toEqual([top.id]);
  });

  it('refuses a parent from another unit, a natural person as parent and a natural person with a parent', async () => {
    const foreign = await organ('Órgão de outra unidade 799', null, otherUnit);
    const natural = await people.create(lead, { fullName: 'Pessoa Física Sintética 799' });
    const company = await organ('Empresa sem pai 799');
    expect(refusal(await organ('Filho de outra unidade 799', foreign.id).catch((error: unknown) => error))).toBe('parent_not_found');
    expect(refusal(await people.update(lead, company.id, { parentId: foreign.id }).catch((error: unknown) => error))).toBe('parent_not_found');
    expect(refusal(await people.update(lead, company.id, { parentId: 'inexistente-799' }).catch((error: unknown) => error))).toBe('parent_not_found');
    expect(refusal(await organ('Filho de pessoa física 799', natural.id).catch((error: unknown) => error))).toBe('parent_not_legal');
    expect(refusal(await people.update(lead, company.id, { parentId: natural.id }).catch((error: unknown) => error))).toBe('parent_not_legal');
    expect(refusal(await people.create(lead, { fullName: 'Física com órgão superior 799', parentId: company.id }).catch((error: unknown) => error))).toBe('child_not_legal');
    expect(refusal(await people.update(lead, natural.id, { parentId: company.id }).catch((error: unknown) => error))).toBe('child_not_legal');
    await expect(people.structure(lead, 'lead', true, natural.id)).rejects.toMatchObject({ refusal: 'child_not_legal' });
    // O banco também recusa o vínculo entre unidades (chave composta), mesmo que a API fosse contornada.
    await expect(pool.execute('UPDATE law_people SET parent_person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?',
      [foreign.id, 'synthetic-org', 'synthetic-unit', company.id])).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
  });

  it('accepts exactly 6 levels and refuses a 7th, also when moving a whole branch', async () => {
    const six = await chain('Profundidade Sintética', 6);
    expect(six.at(-1)!.parent?.label.split(' › ')).toHaveLength(5);
    expect(refusal(await organ('Sétimo nível sintético', six.at(-1)!.id).catch((error: unknown) => error))).toBe('depth');
    const [rootOfThree, , bottomOfThree] = await chain('Ramo Sintético', 3) as [LawPersonDetail, LawPersonDetail, LawPersonDetail];
    // O ramo de 3 níveis, pendurado no 4º nível da cadeia de 6, ficaria com 7; no 3º, com 6.
    expect(refusal(await people.update(lead, rootOfThree.id, { parentId: six[3]!.id }).catch((error: unknown) => error))).toBe('depth');
    await people.update(lead, rootOfThree.id, { parentId: six[2]!.id });
    const moved = await people.structure(lead, 'lead', false, bottomOfThree.id);
    expect(moved.rootId).toBe(six[0]!.id);
    expect(Math.max(...moved.nodes.map((node) => node.level))).toBe(6);
  });

  it('blocks deleting an organ that has subordinates until each one is moved or detached', async () => {
    const parent = await organ('Pai com filhos 799');
    const first = await organ('Filho um 799', parent.id);
    const second = await organ('Filho dois 799', parent.id);
    await expect(people.remove(lead, parent.id)).rejects.toBeInstanceOf(PersonHasSubordinatesError);
    await people.update(lead, first.id, { parentId: null });
    await expect(people.remove(lead, parent.id)).rejects.toBeInstanceOf(PersonHasSubordinatesError);
    const elsewhere = await organ('Outro pai 799');
    await people.update(lead, second.id, { parentId: elsewhere.id });
    await people.remove(lead, parent.id);
    expect((await people.detail(lead, first.id)).parent).toBeNull();
    expect((await people.detail(lead, second.id)).parentId).toBe(elsewhere.id);
  });

  it('audits the change of parent with the ids and without personal data, and ignores an unchanged parent', async () => {
    const before = await organ('Órgão antigo 799');
    const after = await organ('Órgão novo 799');
    const unit = await organ('Unidade subordinada 799', before.id);
    await people.update(lead, unit.id, { parentId: before.id });
    await people.update(lead, unit.id, { parentId: after.id });
    const [events] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE resource_type = 'person' AND resource_id = ? AND action_code = 'person.updated' ORDER BY occurred_at, event_id`, [unit.id]);
    const parsed = events.map((event) => JSON.parse(JSON.stringify(event.data)));
    expect(parsed).toEqual([{ changed: ['parentId'] }, { changed: ['parentId'], parentChange: { from: before.id, to: after.id } }]);
  });

  it('counts the processes of each organ by what the profile may read', async () => {
    const processes = new ProcessService(pool);
    const links = new ProcessPeopleService(pool);
    const top = await organ('Órgão com processos 799');
    const sub = await organ('Subordinado com processos 799', top.id);
    const open = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000799'), defendantName: 'Réu aberto', confidentialityLevel: 0, legalPriorities: [] });
    const secret = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000798'), defendantName: 'Réu sigiloso', confidentialityLevel: 3, legalPriorities: [] });
    await links.link(lead, open.process.id, { personId: sub.id, role: 'victim', provisionalId: 'Identificação sintética' });
    await links.link(lead, secret.process.id, { personId: sub.id, role: 'defense_witness', provisionalId: 'Identificação sintética' });
    const asLead = await people.structure(lead, 'lead', true, top.id);
    const asServer = await people.structure(server, 'server', true, top.id);
    expect(asLead.nodes.find((node) => node.id === sub.id)?.processes).toBe(2);
    expect(asServer.nodes.find((node) => node.id === sub.id)?.processes).toBe(1);
    expect(asServer.nodes.find((node) => node.id === top.id)?.processes).toBe(0);
  });

  it('lets only one of two simultaneous edits close a cycle', async () => {
    const first = await organ('Concorrente A 799');
    const second = await organ('Concorrente B 799');
    const results = await Promise.allSettled([
      people.update(lead, first.id, { parentId: second.id }),
      people.update(lead, second.id, { parentId: first.id }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failure = results.find((result) => result.status === 'rejected');
    expect(failure?.status === 'rejected' && (refusal(failure.reason) === 'cycle' || (failure.reason as Error).constructor.name === 'PersonOrganConflictError')).toBe(true);
    const parents = [(await people.detail(lead, first.id)).parentId, (await people.detail(lead, second.id)).parentId];
    expect(parents.filter(Boolean)).toHaveLength(1);
  });

  it('answers on the routes with distinct codes and the permission of reading', async () => {
    const appFor = (session: LawSession, role: LawRole) => {
      const authorization = resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false });
      const app = buildRouteTestApp({ session, authorization });
      registerPeopleRoutes(app, pool, SECRET);
      return app;
    };
    const leadApp = appFor(lead, 'lead');
    try {
      const [top, bottom] = await chain('Rota Sintética', 2) as [LawPersonDetail, LawPersonDetail];
      const cycle = await leadApp.inject({ method: 'PATCH', url: `/people/${top.id}`, payload: { parentId: bottom.id } });
      expect(cycle.statusCode).toBe(422);
      expect(cycle.json()).toEqual({ error: 'organ_cycle' });
      const natural = await leadApp.inject({ method: 'POST', url: '/people', payload: { fullName: 'Física pela rota 799', parentId: top.id } });
      expect(natural.json()).toEqual({ error: 'organ_child_not_legal' });
      const notFound = await leadApp.inject({ method: 'PATCH', url: `/people/${top.id}`, payload: { parentId: 'nao-existe' } });
      expect(notFound.json()).toEqual({ error: 'organ_parent_not_found' });
      const blocked = await leadApp.inject({ method: 'DELETE', url: `/people/${top.id}` });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toEqual({ error: 'person_has_subordinates' });
      const structure = await leadApp.inject(`/people/${bottom.id}/structure`);
      expect(structure.statusCode).toBe(200);
      expect(structure.json()).toMatchObject({ currentId: bottom.id, rootId: top.id, nodes: [{ id: top.id, level: 1 }, { id: bottom.id, level: 2, parentId: top.id }] });
      const list = await leadApp.inject(`/people?q=${encodeURIComponent('Rota Sintética nível 2')}`);
      expect(list.json().people[0]).toMatchObject({ id: bottom.id, parentPath: 'Rota Sintética nível 1' });
      expect((await leadApp.inject('/people/nao-existe/structure')).statusCode).toBe(404);
    } finally {
      await leadApp.close();
    }
  });
});
