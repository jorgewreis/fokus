import type { LawSession } from '@fokus/auth';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { CLOCK_CORRECTIONS, correctClockOnce } from '../src/clock-correction.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Clock correction integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const NEAR = 60_000;
const near = (value: unknown, expected: number) => expect(Math.abs(new Date(value as string).getTime() - expected)).toBeLessThan(NEAR);

integration('horários do banco em UTC (REI-940)', { timeout: 60_000 }, () => {
  let pool: Pool;
  /** Como a API gravava antes: o driver em UTC e a sessão no fuso do servidor. */
  let before: Pool;
  const config = () => ({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
    database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
  beforeAll(() => {
    pool = createLawDatabase(config());
    before = createPool({ ...config(), allowPublicKeyRetrieval: true, charset: 'utf8mb4', timezone: 'Z' });
  });
  afterAll(async () => { await pool?.end(); await before?.end(); });

  it('o banco de teste fica no fuso da produção e o relógio dele é lido na hora certa', async () => {
    const [zone] = await pool.query<RowDataPacket[]>('SELECT @@GLOBAL.time_zone AS server, @@SESSION.time_zone AS session, CURRENT_TIMESTAMP(3) AS now');
    expect(zone[0]).toMatchObject({ server: '-03:00', session: '+00:00' });
    near(zone[0]!.now, Date.now());
    const [old] = await before.query<RowDataPacket[]>('SELECT CURRENT_TIMESTAMP(3) AS now');
    near(old[0]!.now, Date.now() - 3 * 3600_000);
  });

  it('conhece só colunas que existem', async () => {
    for (const item of CLOCK_CORRECTIONS) await pool.query(`SELECT ${[...item.key, item.column].join(', ')} FROM ${item.table} LIMIT 1`);
  });

  it('corrige o que estava trocado, preserva o que estava certo, guarda o original e roda uma vez só', async () => {
    const now = Date.now();
    const until = new Date(now + 48 * 3600_000);
    const process = (await new ProcessService(before).createOrReuse(lead, 'lead', { cnj: cnjFor('9009400'), defendantName: 'Réu sintético 940',
      confidentialityLevel: 0, legalPriorities: [] })).process;
    const key = [process.id];
    await before.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, consulted_at, requested_by_issuer, requested_by_subject)
      VALUES (?, ?, ?, 'datajud', 'done', ?, ?, ?)`, [lead.tenant.organizationId, lead.tenant.unitId, process.id, new Date(now), lead.issuer, lead.subject]);
    await before.execute(`INSERT INTO law_process_inclusions (inclusion_id, organization_id, unit_id, process_id, included_issuer, included_subject,
      granted_by_issuer, granted_by_subject, valid_until) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?)`,
    [lead.tenant.organizationId, lead.tenant.unitId, process.id, lead.issuer, lead.subject, lead.issuer, lead.subject, until]);
    // Duas confirmações: uma pela API, com auditoria, e outra pelo banco.
    const task = 'SELECT assignment_confirmed_at AS at, deadline_started_at AS started FROM law_work_items WHERE unit_id = ? AND work_item_id = ?';
    const byApi = ['synthetic-unit', 'work-synthetic'];
    const byDatabase = ['other-unit', 'work-synthetic'];
    await before.execute('UPDATE law_work_items SET assignment_confirmed_at = ?, deadline_started_at = ? WHERE unit_id = ? AND work_item_id = ?', [new Date(now), new Date(now), ...byApi]);
    await before.execute(`INSERT INTO law_audit_events (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      SELECT UUID(), organization_id, unit_id, ?, ?, 'work.assignment.confirmed', 'work_item', work_item_id, '{}' FROM law_work_items WHERE unit_id = ? AND work_item_id = ?`,
    [lead.issuer, lead.subject, ...byApi]);
    await before.execute('UPDATE law_work_items SET assignment_confirmed_at = CURRENT_TIMESTAMP(3) WHERE unit_id = ? AND work_item_id = ?', byDatabase);
    const [touched] = await pool.query<RowDataPacket[]>('SELECT unit_id AS unit, updated_at AS at FROM law_work_items ORDER BY unit_id');
    const read = async (sql: string, args: string[]) => (await pool.execute<RowDataPacket[]>(sql, args))[0][0]!;

    // Antes: a consulta feita agora aparece três horas no futuro para a conexão nova.
    near((await read('SELECT consulted_at AS at FROM law_court_consultations WHERE process_id = ?', key)).at, now + 3 * 3600_000);
    const result = await correctClockOnce(pool);
    expect(result).toMatchObject({ applied: true, offsetMinutes: -180 });
    const [columns] = await pool.query<RowDataPacket[]>('SELECT source_table AS source, source_column AS name FROM law_clock_corrections ORDER BY 1, 2');
    expect(columns.map((row) => `${row.source}.${row.name}`)).toEqual(['law_court_consultations.consulted_at', 'law_process_inclusions.valid_until',
      'law_work_items.assignment_confirmed_at', 'law_work_items.deadline_started_at']);
    expect(result.corrected).toBe(4);

    const consultation = await read('SELECT consulted_at AS at, requested_at AS requested FROM law_court_consultations WHERE process_id = ?', key);
    near(consultation.at, now);
    near(consultation.requested, now);
    const inclusion = await read('SELECT valid_from AS start, valid_until AS end FROM law_process_inclusions WHERE process_id = ?', key);
    near(inclusion.start, now);
    near(inclusion.end, until.getTime());
    near((await read('SELECT created_at AS at FROM law_processes WHERE process_id = ?', key)).at, now);
    near((await read(task, byApi)).at, now);
    near((await read(task, byApi)).started, now);
    near((await read(task, byDatabase)).at, now);
    // Corrigir não conta como alteração da tarefa.
    expect((await pool.query<RowDataPacket[]>('SELECT unit_id AS unit, updated_at AS at FROM law_work_items ORDER BY unit_id'))[0]).toEqual(touched);

    const [kept] = await pool.query<RowDataPacket[]>(`SELECT row_key AS rowKey, old_value AS old, new_value AS fixed FROM law_clock_corrections
      WHERE source_table = 'law_court_consultations' AND source_column = 'consulted_at'`);
    const saved = kept.find((row) => (row.rowKey as string[]).includes(process.id))!;
    near(saved.old, now + 3 * 3600_000);
    near(saved.fixed, now);

    expect(await correctClockOnce(pool)).toEqual({ applied: false, offsetMinutes: -180, corrected: 0 });
    near((await read('SELECT consulted_at AS at FROM law_court_consultations WHERE process_id = ?', key)).at, now);
  });

  it('grava a substituição e a inclusão com o prazo escolhido na tela', async () => {
    const service = new AuthorizationService(pool, 'c'.repeat(64));
    const from = new Date(Math.floor(Date.now() / 1000) * 1000 + 3600_000);
    const until = new Date(from.getTime() + 24 * 3600_000);
    const [people] = await pool.query<RowDataPacket[]>(`SELECT subject FROM law_user_unit_role_profiles WHERE organization_id = 'synthetic-org'
      AND unit_id = 'synthetic-unit' AND role_code = 'server' AND issuer = ? AND subject <> ? LIMIT 1`, [lead.issuer, lead.subject]);
    await service.assignSubstitute(lead, lead.subject, people[0]!.subject as string, from.toISOString(), until.toISOString());
    expect((await service.listSubstitutes(lead)).find((item) => item.leadSubject === lead.subject))
      .toMatchObject({ validFrom: from.toISOString(), validUntil: until.toISOString(), state: 'scheduled' });
  });
});
