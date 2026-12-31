import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changeAlertLimits, DEFAULT_ALERT_LIMITS, readAlertLimits } from '../src/alert-limits.js';
import { createLawDatabase } from '../src/database.js';
import { AuthorizationService } from '../src/authorization.js';
import { ExpeditionService } from '../src/expeditions.js';
import { IdleNotifier } from '../src/idle-notices.js';
import { JudicialActDateError, loadMovementTree, recordJudicialAct } from '../src/idle-processes.js';
import { ProcessListService, ProcessService } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays, unitTimeZones } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Idle process integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };

integration('processos parados e prazos dos alertas', { timeout: 60_000 }, () => {
  let pool: Pool; let lists: ProcessListService; let today: string;
  const old = syntheticCnj('9800101'); const near = syntheticCnj('9800102'); const secret = syntheticCnj('9800103'); const paused = syntheticCnj('9800104');
  const ids: Record<string, string> = {};
  const consulted = (cnj: string, entries: object[]) => pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, requested_by_issuer, requested_by_subject, result_entries, consulted_at)
    VALUES (?, ?, ?, 'datajud', 'done', ?, ?, ?, CURRENT_TIMESTAMP(3))`, [tenant.organizationId, tenant.unitId, ids[cnj]!, lead.issuer, lead.subject, JSON.stringify(entries)]);
  const listed = async (idle: 'attention' | 'near' | 'over' | 'paused' | 'unknown', session = lead, role: 'lead' | 'server' = 'lead') =>
    (await lists.list(session, role, { limit: 50, idle })).processes.map((item) => item.cnj).filter((cnj) => cnj in ids);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    lists = new ProcessListService(pool);
    today = await unitToday(pool, tenant);
    const processes = new ProcessService(pool);
    for (const [cnj, level] of [[old, 0], [near, 0], [secret, 5], [paused, 0]] as const) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: level })).process.id;
    for (const [code, name, parent] of [[3, 'Decisão', 1], [11009, 'Despacho', 1], [11010, 'Mero expediente', 11009], [25, 'Suspensão ou Sobrestamento', 3], [12098, 'Réu citado por edital', 25], [85, 'Petição', 48]] as const) {
      await pool.execute("INSERT INTO law_cnj_table_items (kind, code, name, parent_code, active) VALUES ('movement', ?, ?, ?, TRUE) ON DUPLICATE KEY UPDATE parent_code = VALUES(parent_code)", [code, name, parent]);
    }
    await consulted(old, [{ date: addCivilDays(today, -3), code: 85, title: 'Petição' }, { date: addCivilDays(today, -130), code: 11010, title: 'Mero expediente' }]);
    await consulted(near, [{ date: addCivilDays(today, -95), code: 3, title: 'Decisão' }]);
    await consulted(paused, [{ date: addCivilDays(today, -200), code: 12098, title: 'Réu citado por edital' }]);
  });
  afterAll(async () => pool?.end());

  it('lê a árvore de movimentos e separa cada processo na sua faixa, do mais antigo ao mais recente', async () => {
    expect((await loadMovementTree(pool)).judge.has(11010)).toBe(true);
    expect(await listed('attention')).toEqual([old, near]);
    expect(await listed('near')).toEqual([near]);
    expect(await listed('over')).toEqual([old]);
    expect(await listed('paused')).toEqual([paused]);
  });

  it('o processo sigiloso, sem consulta externa, conta do ato registrado, e só para quem o alcança', async () => {
    expect(await listed('unknown')).toContain(secret);
    await recordJudicialAct(pool, lead, ids[secret]!, { on: addCivilDays(today, -105), kind: 'decision' });
    expect(await listed('over')).toEqual([old, secret]);
    expect(await listed('over', server, 'server')).toEqual([old]);
    const [byLead, byServer] = [await lists.summary(lead, 'lead'), await lists.summary(server, 'server')];
    expect(byLead.idle!.over - byServer.idle!.over).toBe(1);
  });

  it('corrige e apaga o ato, recusa data futura e guarda o valor anterior na auditoria', async () => {
    await expect(recordJudicialAct(pool, lead, ids[old]!, { on: addCivilDays(today, 1), kind: 'order' })).rejects.toBeInstanceOf(JudicialActDateError);
    await recordJudicialAct(pool, lead, ids[old]!, { on: today, kind: 'order' });
    expect(await listed('over')).not.toContain(old);
    await recordJudicialAct(pool, lead, ids[old]!, null);
    await recordJudicialAct(pool, lead, ids[old]!, null);
    expect(await listed('over')).toContain(old);
    const [events] = await pool.execute<Array<RowDataPacket & { data: { changes: Record<string, unknown> } }>>(`SELECT event_data AS data FROM law_audit_events
      WHERE action_code = 'process.judicial_act.changed' AND resource_id = ? ORDER BY occurred_at, event_id`, [ids[old]!]);
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.data.changes)).toContainEqual({ actedOn: { from: today, to: null }, kind: { from: 'order', to: null } });
  });

  it('a mudança dos prazos vale na hora, e o valor padrão não fica gravado', async () => {
    await changeAlertLimits(pool, lead, { ...DEFAULT_ALERT_LIMITS, idle_near: 91, idle_over: 94 });
    expect(await listed('near')).toEqual([]);
    expect(await listed('over')).toContain(near);
    await changeAlertLimits(pool, lead, DEFAULT_ALERT_LIMITS);
    expect(await readAlertLimits(pool, tenant)).toEqual(DEFAULT_ALERT_LIMITS);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_unit_alert_limits');
    expect(rows).toHaveLength(0);
  });

  it('o resumo separa os pausados pelo motivo e traz o último andamento de cada processo', async () => {
    expect((await lists.summary(lead, 'lead')).idlePauses).toMatchObject({ suspended: 1 });
    const item = (await lists.list(lead, 'lead', { limit: 50, idle: 'over' })).processes.find((process) => process.cnj === old)!;
    expect(item.idle).toMatchObject({ days: 130, movementOn: addCivilDays(today, -3), movementDays: 3 });
  });

  it('o parado diz se há expedição em espera, só a quem lê expedições, e o esquecido fica à parte', async () => {
    const space = 'idle-expeditions-space'; const expeditions = new ExpeditionService(pool);
    await pool.execute("INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, 'idle-expeditions', 'Idle expeditions', 'active')", [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    const { id: templateId } = await expeditions.createTemplate(lead, space, { name: 'Carta precatória', tasks: [{ title: 'Cobrar a devolução', dueInDays: 2 }] });
    const open = () => expeditions.createFromTemplate(lead, 'lead', space, { processCnj: old, origin: 'Despacho', priority: 'medium', templateId });
    const [first, second] = [await open(), await open()];
    const age = (id: string, count: number) => pool.execute('UPDATE law_work_items SET created_at = CURRENT_TIMESTAMP(3) - INTERVAL ? DAY WHERE space_id = ? AND work_item_id = ?', [count, space, id]);
    await age(first.id, 40); await age(second.id, 10);
    await pool.execute('UPDATE law_work_items SET due_at = CURRENT_TIMESTAMP(3) - INTERVAL 5 DAY WHERE space_id = ? AND parent_item_id = ?', [space, first.id]);
    const of = async (cnj: string, options: object = { readsExpeditions: true }) => (await lists.list(lead, 'lead', { limit: 50, idle: 'attention', ...options })).processes.find((item) => item.cnj === cnj)!.idle!;
    expect((await of(old)).expedition).toMatchObject({ days: 40, since: addCivilDays(today, -40), overdue: true, others: 1 });
    expect((await of(near)).expedition).toBeNull();
    expect(await of(old, {})).not.toHaveProperty('expedition');
    const forgotten = async () => (await lists.list(lead, 'lead', { limit: 50, idle: 'forgotten', readsExpeditions: true })).processes.map((item) => item.cnj);
    expect(await forgotten()).toContain(near);
    expect(await forgotten()).not.toContain(old);
    expect((await lists.summary(lead, 'lead', new Date(), {}, true)).idleExpeditions).toBe(1);
    expect(await lists.summary(lead, 'lead')).not.toHaveProperty('idleExpeditions');
    // Concluída a mais antiga, vale a outra; sem nenhuma aberta, o processo volta a ser esquecido.
    const close = (id: string) => pool.execute(`UPDATE law_work_items AS wi JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id AND s.workflow_id = wi.workflow_id AND s.code = 'completed'
      SET wi.state_id = s.state_id WHERE wi.space_id = ? AND wi.work_item_id = ?`, [space, id]);
    await close(first.id);
    expect((await of(old)).expedition).toMatchObject({ days: 10, overdue: false, others: 0 });
    await close(second.id);
    expect(await forgotten()).toContain(old);
  });

  it('avisa quem define os prazos quando o processo passa do limite, e manda o resumo uma vez por semana', async () => {
    // `old` passou de 120 há dez dias e `secret`, de 100 há cinco: fora da janela. Só o que acabou de passar gera aviso próprio.
    const crossed = syntheticCnj('9800105');
    ids[crossed] = (await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: crossed, confidentialityLevel: 0 })).process.id;
    await consulted(crossed, [{ date: addCivilDays(today, -102), code: 3, title: 'Decisão' }]);
    await recordJudicialAct(pool, lead, ids[secret]!, { on: addCivilDays(today, -121), kind: 'decision' });
    const notifier = new IdleNotifier(pool, new AuthorizationService(pool, 'sem-cpf-neste-teste')); const zone = await unitTimeZones(pool).zoneOf(tenant);
    expect(await notifier.runInZone(zone)).toBeGreaterThanOrEqual(3);
    expect(await notifier.runInZone(zone)).toBe(0);
    const [rows] = await pool.execute<Array<RowDataPacket & { title: string; processId: string | null; subject: string; link: string }>>("SELECT title, process_id AS processId, recipient_subject AS subject, link FROM law_system_notices WHERE notice_type = 'idle_process'");
    expect(rows.map((row) => row.subject)).not.toContain('server-synthetic');
    expect(new Set(rows.map((row) => row.processId))).toEqual(new Set([ids[crossed], ids[secret], null]));
    const mine = rows.filter((row) => row.subject === 'lead-synthetic');
    expect(mine.find((row) => row.processId === ids[crossed])).toMatchObject({ title: 'Um processo passou de 100 dias sem despacho, decisão ou sentença. Não há expedição em espera.', link: `/processos/${crossed}` });
    expect(mine.find((row) => row.processId === ids[secret])!.title).toBe('Um processo passou de 120 dias sem despacho, decisão ou sentença. Não há expedição em espera.');
    const summary = mine.find((row) => row.processId === null)!;
    expect(summary.title).toMatch(/^Processos sem ato do juiz: \d+ há mais de 60 dias, 1 perto de 100, \d+ há mais de 100 e 2 há mais de 120\. Nenhum tem expedição em espera\.$/);
    expect(summary.link).toBe('/processos/acervo?parado=attention');
    // Na semana seguinte, o resumo sai de novo; o aviso do processo, não.
    expect(await notifier.runInZone(zone, new Date(Date.now() + 7 * 86_400_000))).toBeGreaterThanOrEqual(1);
  });
});
