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
  const origin = syntheticCnj('9810108'); const successor = syntheticCnj('9810109');
  const ids: Record<string, string> = {};
  const day = (count: number) => addCivilDays(today, -count);
  const consulted = (cnj: string, entries: Array<[number, number]>) => pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, requested_by_issuer, requested_by_subject, result_entries, consulted_at)
    VALUES (?, ?, ?, 'datajud', 'done', ?, ?, ?, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE result_entries = VALUES(result_entries)`, [...scope, ids[cnj]!, lead.issuer, lead.subject, JSON.stringify(entries.map(([code, back]) => ({ code, date: day(back), title: `Andamento ${code}` })))]);
  const jail = async (cnj: string, startedBack: number, mistake = false) => {
    const person = randomUUID();
    await pool.execute("INSERT INTO law_people (organization_id, unit_id, person_id, person_nature, full_name, created_by_issuer, created_by_subject) VALUES (?, ?, ?, 'natural', 'Pessoa Sintética', ?, ?)", [...scope, person, lead.issuer, lead.subject]);
    await pool.execute(`INSERT INTO law_person_custodies (organization_id, unit_id, custody_id, person_id, process_id, custody_type, started_on, review_base_on, ended_on, end_reason, created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, 'preventive', ?, ?, ?, ?, ?, ?)`, [...scope, randomUUID(), person, ids[cnj]!, day(startedBack), day(startedBack), mistake ? today : null, mistake ? 'mistake' : null, lead.issuer, lead.subject]);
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
    for (const [cnj, level] of [[arrested, 0], [released, 0], [inquiry, 0], [action, 0], [secret, 2], [civil, 0], [archived, 0], [origin, 0], [successor, 0]] as const) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: level })).process.id;
    await pool.execute('UPDATE law_processes SET class_code = 7 WHERE process_id = ?', [ids[civil]!]);
    await pool.execute("UPDATE law_processes SET manual_situation = 'Arquivado Definitivamente' WHERE process_id = ?", [ids[archived]!]);
    for (const cnj of [arrested, inquiry, civil, archived]) await consulted(cnj, [[353, 40]]);
    await consulted(secret, [[353, 50]]);
    await consulted(released, [[353, 90], [128, 10]]);
    await jail(released, 90);
    // A prisão do inquérito foi levada à ação penal: o inquérito não a cobra de volta.
    await pool.execute("INSERT INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, 'succession', ?, ?)", [...scope, randomUUID(), ids[inquiry]!, ids[action]!, lead.issuer, lead.subject]);
    await jail(action, 40);
    // O registro feito por engano não responde ao andamento.
    await jail(arrested, 40, true);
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

  it('o resultado guardado vale com a consulta na fila ou com falha', async () => {
    for (const status of ['pending', 'failed']) {
      await pool.execute("UPDATE law_court_consultations SET status = ? WHERE process_id = ?", [status, ids[arrested]!]);
      expect(await listed('arrest')).toEqual([secret, arrested]);
      expect((await lists.summary(lead, 'lead')).custodySignals).toEqual({ arrest: 2, release: 1 });
      expect((await readCustodySignals(pool, tenant, ids[arrested]!)).size).toBe(1);
    }
    await pool.execute("UPDATE law_court_consultations SET status = 'done' WHERE process_id = ?", [ids[arrested]!]);
  });

  it('avisa uma vez, sem contar o sigiloso, e de novo com todo caso novo, mesmo de andamento mais antigo', async () => {
    const notifier = new CustodySignalNotifier(pool, new AuthorizationService(pool, 'synthetic-cpf-secret-with-32-characters'));
    const zone = await unitTimeZones(pool).zoneOf(tenant);
    const at = (count: number) => new Date(Date.now() + count * 86_400_000);
    const titles = async () => (await pool.execute<Array<RowDataPacket & { title: string; link: string }>>("SELECT title, link FROM law_system_notices WHERE notice_type = 'custody_signal' AND organization_id = ? AND unit_id = ? AND recipient_subject = ? ORDER BY created_at, title", [...scope, lead.subject]))[0];
    await notifier.runInZone(zone, at(0));
    await notifier.runInZone(zone, at(1));
    expect((await titles()).map((row) => [row.title, row.link])).toEqual([
      ['O DataJud indica prisão em 1 processo sem réu preso na ficha. Confira.', '/processos/acervo?prisao=arrest'],
      ['O DataJud indica soltura em 1 processo com réu ainda preso na ficha. Confira.', '/processos/acervo?prisao=release'],
    ]);
    // Inquérito com prisão mais antiga que as já avisadas: é caso novo.
    await consulted(origin, [[353, 300]]);
    await notifier.runInZone(zone, at(2));
    expect((await titles()).map((row) => row.title)).toContain('O DataJud indica prisão em 2 processos sem réu preso na ficha. Confira.');
    // No mesmo dia não sai outro; no seguinte, sai.
    await consulted(arrested, [[353, 40], [15032, 5]]);
    await notifier.runInZone(zone, at(2));
    expect(await titles()).toHaveLength(3);
    await notifier.runInZone(zone, at(3));
    await notifier.runInZone(zone, at(4));
    expect(await titles()).toHaveLength(4);
  });

  it('a prisão do inquérito arquivado é cobrada na ação penal, e a registrada na origem não é cobrada de novo', async () => {
    await pool.execute("INSERT INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, 'succession', ?, ?)", [...scope, randomUUID(), ids[origin]!, ids[successor]!, lead.issuer, lead.subject]);
    expect(await listed('arrest')).toEqual([successor, secret, arrested]);
    await pool.execute("UPDATE law_processes SET manual_situation = 'Arquivado Definitivamente' WHERE process_id = ?", [ids[origin]!]);
    expect(await listed('arrest')).toEqual([successor, secret, arrested]);
    expect((await readCustodySignals(pool, tenant, ids[successor]!)).get(ids[successor]!)).toMatchObject({ kind: 'arrest', inherited: true });
    const secrecy = (cnj: string, level: number) => pool.execute('UPDATE law_processes SET confidentiality_level = ? WHERE process_id = ?', [level, ids[cnj]!]);
    // O andamento não desce para processo que mais gente lê: a origem, mesmo arquivada, responde por ele.
    for (const level of [1, 3]) { await secrecy(origin, level); expect(await listed('arrest')).toEqual([origin, secret, arrested]); }
    await secrecy(origin, 0);
    // Fase seguinte sigilosa fica fora do aviso diário: a origem ativa continua a responder.
    await pool.execute('UPDATE law_processes SET manual_situation = NULL WHERE process_id = ?', [ids[origin]!]);
    await secrecy(successor, 3);
    expect(await listed('arrest')).toEqual([origin, secret, arrested]);
    expect([...(await readCustodySignals(pool, tenant, null)).keys()]).toContain(ids[origin]!);
    await secrecy(successor, 0);
    await pool.execute("UPDATE law_processes SET manual_situation = 'Arquivado Definitivamente' WHERE process_id = ?", [ids[origin]!]);
    await jail(origin, 300);
    expect(await listed('arrest')).toEqual([secret, arrested]);
    // A soltura se confere onde a prisão está, ainda que arquivado.
    await consulted(origin, [[353, 300], [128, 3]]);
    expect(await listed('release')).toEqual([released, origin]);
    // E também quando ela foi lançada na fase seguinte.
    await consulted(origin, [[353, 300]]);
    expect(await listed('release')).toEqual([released]);
    await consulted(successor, [[128, 3]]);
    expect(await listed('release')).toEqual([released, origin]);
    await consulted(origin, []); await consulted(successor, []);
  });

  it('quem saiu no desmembramento conta como réu: a soltura pode ser dele', async () => {
    const [main, split] = [syntheticCnj('9810110'), syntheticCnj('9810111')];
    const processes = new ProcessService(pool);
    for (const cnj of [main, split]) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: 0 })).process.id;
    for (const cnj of [main, split]) {
      const person = randomUUID();
      await pool.execute("INSERT INTO law_people (organization_id, unit_id, person_id, person_nature, full_name, created_by_issuer, created_by_subject) VALUES (?, ?, ?, 'natural', 'Pessoa Sintética', ?, ?)", [...scope, person, lead.issuer, lead.subject]);
      await pool.execute("INSERT INTO law_process_people (organization_id, unit_id, process_id, person_id, role_code, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, 'defendant', ?, ?)", [...scope, ids[cnj]!, person, lead.issuer, lead.subject]);
    }
    await consulted(main, [[353, 20], [128, 10]]);
    expect(await listed('arrest')).not.toContain(main);
    await pool.execute("INSERT INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, reason, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, 'severance', 'fugitive', ?, ?)", [...scope, randomUUID(), ids[main]!, ids[split]!, lead.issuer, lead.subject]);
    expect(await listed('arrest')).toContain(main);
    // Na fase seguinte, com um só réu, os da origem também contam.
    const next = syntheticCnj('9810112');
    ids[next] = (await processes.createOrReuse(lead, 'lead', { cnj: next, confidentialityLevel: 0 })).process.id;
    await pool.execute("INSERT INTO law_process_links (organization_id, unit_id, link_id, source_process_id, target_process_id, kind, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, 'succession', ?, ?)", [...scope, randomUUID(), ids[main]!, ids[next]!, lead.issuer, lead.subject]);
    expect(await listed('arrest')).toContain(next);
    await consulted(main, []);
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
