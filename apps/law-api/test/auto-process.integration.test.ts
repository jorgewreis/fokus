import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Auto-register integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const space = 'auto-process-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('expedition and task register an unknown process by its number (REI-685)', { timeout: 30_000 }, () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'auto-process', 'Auto', 'active')`, ['synthetic-org', 'synthetic-unit', space]);
    await new ExpeditionService(pool).initializeCatalog(lead, space);
  }, 60_000);
  afterAll(async () => pool?.end());

  const registered = async (cnj: string) => (await pool.execute<Array<{ total: number } & import('mysql2/promise').RowDataPacket>>(
    'SELECT COUNT(*) AS total FROM law_processes WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?', ['synthetic-org', 'synthetic-unit', cnj.replace(/\D/g, '')]))[0][0]!.total;

  it('creates the process with only the number when an expedition is registered', async () => {
    const cnj = cnjFor('9000685');
    expect(await registered(cnj)).toBe(0);
    await new ExpeditionService(pool).create(lead, 'lead', space, {
      processCnj: cnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Intimação',
      tasks: [{ title: 'Intimar', assigneeSubject: 'server-synthetic', dueAt: '2099-01-10T12:00:00.000Z' }],
    });
    expect(Number(await registered(cnj))).toBe(1);
    const found = await new ProcessService(pool).findByCnj(lead, 'lead', cnj);
    expect(found).toMatchObject({ confidentialityLevel: 0, defendantName: null });
  });

  it('creates the process when a standalone task is registered, and reuses it afterwards', async () => {
    const cnj = cnjFor('9000686');
    const input = { processCnj: cnj, title: 'Certificar', assigneeSubject: 'server-synthetic', dueAt: '2099-01-10T12:00:00.000Z', priority: 'medium' as const };
    const service = new ExpeditionService(pool);
    await service.createStandaloneTask(lead, 'lead', space, input as never);
    await service.createStandaloneTask(lead, 'lead', space, input as never);
    expect(Number(await registered(cnj))).toBe(1);
  });
});
