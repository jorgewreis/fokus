import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { createLawDatabase } from '../src/database.js';
import { ProcessDailyRecorder, ProcessDailySeriesService } from '../src/process-daily-series.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Process daily series integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;

const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const [unitA, unitB] = ['rei895-unit-a', 'rei895-unit-b'];
const [active, archived] = ['rei895-active', 'rei895-archived'];
// 00:30 de 15/12 em Salvador; 23:30 de 14/12 em Manaus.
const NOW = new Date('2026-12-15T03:30:00.000Z');
const NEXT_DAY = new Date('2026-12-16T03:30:00.000Z');
const session = (unitId: string): LawSession => ({
  issuer, subject: 'server-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: org, unitId },
});

integration('daily process series in isolated MySQL (REI-895)', { timeout: 60_000 }, () => {
  let pool: Pool;
  let open: string;
  let sequence = 8950000;

  async function processIn(unitId: string, level: number, situation: string | null, entries?: Array<{ date: string; title: string }>, status = 'done'): Promise<string> {
    const id = randomUUID();
    await pool.execute(`INSERT INTO law_processes (organization_id, unit_id, process_id, cnj_digits, defendant_name, confidentiality_level,
      manual_situation, created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, 'Réu sintético', ?, ?, ?, 'server-synthetic')`,
    [org, unitId, id, `${sequence++}0020268050001`, level, situation, issuer]);
    if (entries) {
      await pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, requested_by_issuer,
        requested_by_subject, result_entries) VALUES (?, ?, ?, 'datajud', ?, ?, 'server-synthetic', ?)`,
      [org, unitId, id, status, issuer, JSON.stringify(entries)]);
    }
    return id;
  }

  async function task(spaceId: string, processId: string, dueAt: string, state = 'open'): Promise<void> {
    await pool.execute(`INSERT INTO law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id,
      title, confidentiality_level, process_id, due_at) VALUES (?, ?, ?, ?, 'task', 'wf', ?, 'Tarefa', 0, ?, ?)`,
    [org, unitA, spaceId, randomUUID(), state, processId, new Date(dueAt)]);
  }

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    for (const [unitId, zone] of [[unitA, 'America/Bahia'], [unitB, 'America/Manaus']] as const) {
      await pool.execute(`INSERT INTO law_units (organization_id, unit_id, display_name, status, time_zone) VALUES (?, ?, ?, 'active', ?)`, [org, unitId, unitId, zone]);
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status, display_name)
        VALUES (?, 'server-synthetic', ?, ?, 'active', 'Servidor')`, [issuer, org, unitId]);
    }
    for (const [spaceId, status] of [[active, 'active'], [archived, 'archived']] as const) {
      await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, ?, ?, ?)`, [org, unitA, spaceId, spaceId, spaceId, status]);
      await pool.execute(`INSERT INTO law_workflows (organization_id, unit_id, space_id, workflow_id, code, name, status) VALUES (?, ?, ?, 'wf', 'default', 'Fluxo', 'active')`, [org, unitA, spaceId]);
      await pool.execute(`INSERT INTO law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
        VALUES (?, ?, ?, 'wf', 'open', 'open', 'Aberta', 'open', 1, FALSE), (?, ?, ?, 'wf', 'done', 'done', 'Concluída', 'completed', 2, TRUE)`, [org, unitA, spaceId, org, unitA, spaceId]);
      await pool.execute(`INSERT INTO law_work_item_types (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name, status)
        VALUES (?, ?, ?, 'task', 'wf', 'task', 'Tarefa', 'active')`, [org, unitA, spaceId]);
    }
    open = await processIn(unitA, 0, null, [{ date: '2026-12-13', title: 'Conclusão' }, { date: '2026-12-14', title: 'Despacho' }, { date: '2026-12-15', title: 'Hoje' }]);
    // De volta à fila de renovação, com o último resultado guardado: continua arquivado e com os andamentos contados.
    await processIn(unitA, 0, null, [{ date: '2026-12-14', title: 'Baixa Definitiva' }], 'pending');
    await processIn(unitA, 1, 'Suspenso');
    const secret = await processIn(unitA, 3, 'Em andamento');
    await processIn(unitB, 0, 'Em andamento');
    await task(active, open, '2026-12-15T02:59:59Z');
    await task(active, open, '2026-12-15T03:00:00Z');
    await task(active, open, '2026-12-21T02:59:59Z');
    await task(active, open, '2026-12-21T03:00:00Z');
    await task(active, open, '2026-12-16T12:00:00Z', 'done');
    await task(archived, open, '2026-12-16T12:00:00Z');
    await task(active, secret, '2026-12-16T12:00:00Z');
  }, 60_000);
  afterAll(async () => pool?.end());

  const read = (unitId: string, role: 'server' | 'lead' | 'administrator', days: number, now = NOW, tasks = true) =>
    new ProcessDailySeriesService(pool, () => now).series(session(unitId), role, days, tasks);

  it('records each unit in its own day and sums only the levels of the role', async () => {
    expect((await read(unitA, 'server', 2)).days.map((day) => day.activeProcesses)).toEqual([null, null]);
    const recorder = new ProcessDailyRecorder(pool);
    // Ao subir o servidor só os andamentos são gravados.
    await recorder.refreshMovements(NOW);
    expect((await read(unitA, 'server', 2)).days).toMatchObject([{ movements: 2 }, { activeProcesses: null, movements: null }]);
    await recorder.runInZone('America/Bahia', NOW);
    await recorder.runInZone('America/Manaus', NOW);
    const server = await read(unitA, 'server', 3);
    expect(server).toMatchObject({ timeZone: 'America/Bahia', from: '2026-12-13', to: '2026-12-15' });
    expect(server.days).toEqual([
      { day: '2026-12-13', activeProcesses: null, dueSoonTasks: null, movements: 1 },
      { day: '2026-12-14', activeProcesses: null, dueSoonTasks: null, movements: 2 },
      { day: '2026-12-15', activeProcesses: 2, dueSoonTasks: 2, movements: null },
    ]);
    expect((await read(unitA, 'lead', 1)).days[0]).toMatchObject({ activeProcesses: 3, dueSoonTasks: 3 });
    expect((await read(unitA, 'administrator', 1)).days[0]).toMatchObject({ activeProcesses: 1, dueSoonTasks: 2 });
    expect((await read(unitA, 'server', 1, NOW, false)).days[0]).toMatchObject({ activeProcesses: 2, dueSoonTasks: null });
    // Manaus ainda está em 14/12 e nunca consultou o DataJud: andamentos em lacuna, prazos em zero.
    expect((await read(unitB, 'server', 2)).days).toEqual([
      { day: '2026-12-13', activeProcesses: null, dueSoonTasks: null, movements: null },
      { day: '2026-12-14', activeProcesses: 1, dueSoonTasks: 0, movements: null },
    ]);
    const whole = await read(unitA, 'server', 91);
    expect(whole.days.slice(0, 90).every((day) => day.movements !== null)).toBe(true);
    expect(whole.days[0]).toMatchObject({ day: '2026-09-16', movements: 0 });
  });

  it('keeps the counts of the day, adds the next one and corrects late movements', async () => {
    const recorder = new ProcessDailyRecorder(pool);
    await processIn(unitA, 0, 'Em andamento');
    await pool.execute(`UPDATE law_court_consultations SET result_entries = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ?`,
      [JSON.stringify([{ date: '2026-12-13', title: 'Conclusão' }, { date: '2026-12-13', title: 'Atrasado' }, { date: '2026-12-15', title: 'Ontem' }]), org, unitA, open]);
    await recorder.runInZone('America/Bahia', NOW);
    expect((await read(unitA, 'server', 1)).days[0]!.activeProcesses).toBe(2);
    await recorder.runInZone('America/Bahia', NEXT_DAY);
    expect((await read(unitA, 'server', 4, NEXT_DAY)).days).toEqual([
      { day: '2026-12-13', activeProcesses: null, dueSoonTasks: null, movements: 2 },
      { day: '2026-12-14', activeProcesses: null, dueSoonTasks: null, movements: 1 },
      { day: '2026-12-15', activeProcesses: 2, dueSoonTasks: 2, movements: 1 },
      { day: '2026-12-16', activeProcesses: 3, dueSoonTasks: 2, movements: null },
    ]);
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_process_daily_counts WHERE organization_id = ? AND unit_id = ?`, [org, unitA]);
    expect(Number(rows[0]!.total)).toBe(12);
  });
});
