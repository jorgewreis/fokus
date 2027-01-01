import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import Fastify from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { CustodySignalNotifier } from '../src/custody-signal-notices.js';
import { registerCustodySignalRoute } from '../src/custody-signals.js';
import { createLawDatabase } from '../src/database.js';
import { registerErrorBoundary } from '../src/observability.js';
import { registerPermissionGate } from '../src/permission-gate.js';
import { ProcessListService, ProcessService, readCustodySignals } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays, unitTimeZones } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Custody signal integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const scope = [tenant.organizationId, tenant.unitId];

integration('prisão sem registro', { timeout: 60_000 }, () => {
  let pool: Pool; let lists: ProcessListService; let today: string;
  const arrested = syntheticCnj('9810101'); const released = syntheticCnj('9810102'); const inquiry = syntheticCnj('9810103'); const action = syntheticCnj('9810104');
  const secret = syntheticCnj('9810105'); const civil = syntheticCnj('9810106'); const archived = syntheticCnj('9810107');
  const ids: Record<string, string> = {};
  const day = (count: number) => addCivilDays(today, -count);
  const consulted = (cnj: string, entries: Array<[number, number]>) => pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, requested_by_issuer, requested_by_subject, result_entries, consulted_at)
    VALUES (?, ?, ?, 'datajud', 'done', ?, ?, ?, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE result_entries = VALUES(result_entries)`, [...scope, ids[cnj]!, lead.issuer, lead.subject, JSON.stringify(entries.map(([code, back]) => ({ code, date: day(back), title: `Andamento ${code}` })))]);
  const jail = async (cnj: string, startedBack: number) => {
    const person = randomUUID();
    await pool.execute("INSERT INTO law_people (organization_id, unit_id, person_id, person_nature, full_name, created_by_issuer, created_by_subject) VALUES (?, ?, ?, 'natural', 'Pessoa Sintética', ?, ?)", [...scope, person, lead.issuer, lead.subject]);
    await pool.execute(`INSERT INTO law_person_custodies (organization_id, unit_id, custody_id, person_id, process_id, custody_type, started_on, review_base_on, created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, 'preventive', ?, ?, ?, ?)`, [...scope, randomUUID(), person, ids[cnj]!, day(startedBack), day(startedBack), lead.issuer, lead.subject]);
  };
  const listed = async (custody: 'arrest' | 'release', session = lead, role: 'lead' | 'server' = 'lead') =>
    (await lists.list(session, role, { limit: 50, custody })).processes.map((item) => item.cnj).filter((cnj) => cnj in ids);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    lists = new ProcessListService(pool);
    today = await unitToday(pool, tenant);
    const processes = new ProcessService(pool);
    await pool.execute("INSERT INTO law_cnj_table_items (kind, code, name, parent_code, active) VALUES ('class', 2, 'PROCESSO CÍVEL E DO TRABALHO', NULL, TRUE), ('class', 7, 'Procedimento Comum Cível', 2, TRUE) ON DUPLICATE KEY UPDATE parent_code = VALUES(parent_code)");
    for (const [cnj, level] of [[arrested, 0], [released, 0], [inquiry, 0], [action, 0], [secret, 2], [civil, 0], [archived, 0]] as const) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: level })).process.id;
    await pool.execute('UPDATE law_processes SET class_code = 7 WHERE process_id = ?', [ids[civil]!]);
    await pool.execute("UPDATE law_processes SET manual_situation = 'Arquivado Definitivamente' WHERE process_id = ?", [ids[archived]!]);
    for (const cnj of [arrested, inquiry, civil, archived]) await consulted(cnj, [[353, 40]]);
    await consulted(secret, [[353, 50]]);
    await consulted(released, [[353, 90], [128, 10]]);
    await jail(released, 90);
    // A prisão do inquérito foi levada à ação penal: o inquérito não a cobra de volta.
    await pool.execute("INSERT INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, 'succession', ?, ?)", [...scope, randomUUID(), ids[inquiry]!, ids[action]!, lead.issuer, lead.subject]);
    await jail(action, 40);
  });
  afterAll(async () => pool?.end());

  it('filtra por tipo, fora o cível, o arquivado, o que já tem a prisão no processo ligado e o sigiloso para quem não o alcança', async () => {
    expect(await listed('arrest')).toEqual([secret, arrested]);
    expect(await listed('arrest', server, 'server')).toEqual([arrested]);
    expect(await listed('release')).toEqual([released]);
  });

  it('o painel conta o mesmo que a lista, e a ficha traz o andamento', async () => {
    expect((await lists.summary(lead, 'lead')).custodySignals).toEqual({ arrest: 2, release: 1 });
    expect((await lists.list(lead, 'lead', { limit: 50, query: released })).processes[0]!.custodySignal).toMatchObject({ kind: 'release', on: day(10), act: 'prisão revogada', detained: 1 });
    expect((await lists.list(lead, 'lead', { limit: 50, query: civil })).processes[0]!.custodySignal).toBeNull();
  });

  it('avisa uma vez, sem contar o sigiloso, e de novo só com andamento mais novo', async () => {
    const notifier = new CustodySignalNotifier(pool, new AuthorizationService(pool, 'synthetic-cpf-secret-with-32-characters'));
    const zone = await unitTimeZones(pool).zoneOf(tenant);
    const titles = async () => (await pool.execute<Array<RowDataPacket & { title: string; link: string }>>("SELECT title, link FROM law_system_notices WHERE notice_type = 'custody_signal' AND organization_id = ? AND unit_id = ? AND recipient_subject = ? ORDER BY created_at, title", [...scope, lead.subject]))[0];
    await notifier.runInZone(zone);
    await notifier.runInZone(zone);
    expect((await titles()).map((row) => [row.title, row.link])).toEqual(expect.arrayContaining([
      ['O DataJud indica prisão em 1 processo sem réu preso na ficha. Confira.', '/processos/acervo?prisao=arrest'],
      ['O DataJud indica soltura em 1 processo com réu ainda preso na ficha. Confira.', '/processos/acervo?prisao=release'],
    ]));
    expect(await titles()).toHaveLength(2);
    await consulted(arrested, [[353, 40], [15032, 5]]);
    await notifier.runInZone(zone);
    expect(await titles()).toHaveLength(3);
  });

  it('a conferência grava quem conferiu, cala o aviso e recusa andamento que já mudou', async () => {
    const app = Fastify();
    let session = lead;
    registerErrorBoundary(app);
    app.decorate('authorizationService', new AuthorizationService(pool, 'synthetic-cpf-secret-with-32-characters'));
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = session; });
    registerPermissionGate(app);
    const processes = new ProcessService(pool);
    registerCustodySignalRoute(app, pool, { find: (session, role, cnj) => processes.findByCnj(session, role, cnj), isValidCnj: () => true, signal: async (session, id) => (await readCustodySignals(pool, session.tenant, id)).get(id) ?? null });
    const signal = (await readCustodySignals(pool, tenant, ids[arrested]!)).get(ids[arrested]!)!;
    const put = (payload: object) => app.inject({ method: 'PUT', url: `/processes/${arrested}/custody-signal/review`, payload });
    expect((await put({ kind: 'arrest', key: 'outro' })).json()).toEqual({ error: 'custody_signal_changed' });
    expect((await put({ kind: 'arrest' })).statusCode).toBe(400);
    session = { ...lead, subject: 'sem-lotacao' };
    expect((await put({ kind: signal.kind, key: signal.key })).statusCode).toBe(403);
    session = lead;
    expect((await put({ kind: signal.kind, key: signal.key })).statusCode).toBe(204);
    expect(await listed('arrest')).toEqual([secret]);
    const [events] = await pool.execute<Array<RowDataPacket & { subject: string }>>("SELECT actor_subject AS subject FROM law_audit_events WHERE action_code = 'process.custody_signal.reviewed' AND resource_id = ?", [ids[arrested]!]);
    expect(events).toEqual([{ subject: lead.subject }]);
    await consulted(arrested, [[353, 40], [15032, 5], [15032, 1]]);
    expect(await listed('arrest')).toEqual([secret, arrested]);
    await app.close();
  });
});
