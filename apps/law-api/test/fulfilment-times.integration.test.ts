import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnalyticsWorkspaceNotFoundError } from '../src/analytics.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { FulfilmentService } from '../src/fulfilment-times.js';
import { ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Fulfilment integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const space = 'fulfilment-space';
const now = new Date('2027-01-01T15:00:00Z');

integration('da decisão ao cumprimento, no banco', { timeout: 60_000 }, () => {
  let pool: Pool; let service: FulfilmentService;
  const open = syntheticCnj('9820101'); const secret = syntheticCnj('9820102');
  const scope = [tenant.organizationId, tenant.unitId, space];

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    service = new FulfilmentService(pool, () => now);
    await pool.execute("INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, 'fulfilment', 'Fulfilment', 'active')", scope);
    const expeditions = new ExpeditionService(pool); const processes = new ProcessService(pool);
    await expeditions.initializeCatalog(lead, space);
    const { id: templateId } = await expeditions.createTemplate(lead, space, { name: 'Alvará', tasks: [{ title: 'Expedir', dueInDays: 1 }] });
    await processes.createOrReuse(lead, 'lead', { cnj: open, confidentialityLevel: 0 });
    await processes.createOrReuse(lead, 'lead', { cnj: secret, confidentialityLevel: 0 });
    const [[state]] = await pool.execute<Array<RowDataPacket & { done: string }>>(`SELECT s.state_id AS done FROM law_workflow_states AS s JOIN law_work_item_types AS t ON t.organization_id = s.organization_id AND t.unit_id = s.unit_id AND t.space_id = s.space_id AND t.workflow_id = s.workflow_id
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND t.code = 'expedition' AND s.category = 'completed' LIMIT 1`, scope);
    const add = async (cnj: string, decidedAt: string | null, openedAt: string, doneAt: string | null, complied?: string, kind = 'complied') => {
      const { id } = await expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Decisão', priority: 'medium', templateId });
      await pool.execute(`UPDATE law_work_items SET created_at = ?, updated_at = ?${doneAt ? ', state_id = ?' : ''} WHERE space_id = ? AND work_item_id = ?`, [new Date(openedAt), new Date(doneAt ?? openedAt), ...(doneAt ? [state!.done] : []), space, id]);
      if (decidedAt) await pool.execute(`INSERT INTO law_expedition_movements (organization_id, unit_id, space_id, expedition_id, process_id, movement_key, movement_code, movement_at, movement_title)
        SELECT organization_id, unit_id, space_id, work_item_id, process_id, '3:x', 3, ?, 'Decisão' FROM law_work_items WHERE space_id = ? AND work_item_id = ?`, [decidedAt, space, id]);
      if (complied) {
        const recipientId = randomUUID();
        await pool.execute("INSERT INTO law_expedition_recipients (organization_id, unit_id, space_id, expedition_id, recipient_id, name) VALUES (?, ?, ?, ?, ?, 'Destinatário sintético')", [...scope, id, recipientId]);
        await pool.execute(`INSERT INTO law_expedition_compliance_events (organization_id, unit_id, space_id, event_id, expedition_id, recipient_id, kind, occurred_at, actor_issuer, actor_subject)
          VALUES (?, ?, ?, UUID(), ?, ?, ?, ?, ?, ?)`, [...scope, id, recipientId, kind, new Date(complied), lead.issuer, lead.subject]);
      }
    };
    // 01:30 UTC de 02/12 ainda é 01/12 na unidade.
    await add(open, '2026-12-02T01:30:00.000Z', '2026-12-03T12:00:00Z', '2026-12-11T12:00:00Z');
    await add(open, '2026-12-01', '2026-12-03T12:00:00Z', '2026-12-20T12:00:00Z', '2026-12-11T12:00:00Z');
    await add(open, '2026-12-01', '2026-12-03T12:00:00Z', '2026-12-11T12:00:00Z');
    await add(open, null, '2026-12-03T12:00:00Z', '2026-12-11T12:00:00Z');
    await add(open, '2026-12-01', '2026-12-03T12:00:00Z', null);
    await add(open, '2026-06-01', '2026-06-03T12:00:00Z', '2026-06-11T12:00:00Z');
    // Concluída sem cumprimento: fora da conta.
    await add(open, '2026-12-01', '2026-12-03T12:00:00Z', '2026-12-31T12:00:00Z', '2026-12-30T12:00:00Z', 'not_complied');
    await add(secret, '2026-12-01', '2026-12-01T12:00:00Z', '2026-12-31T12:00:00Z');
    // O grau sobe depois: o sorteio da tarefa não acha quem possa abrir o sigiloso.
    await pool.execute('UPDATE law_processes SET confidentiality_level = 5 WHERE cnj_digits = ?', [secret.replace(/\D/g, '')]);
  });
  afterAll(async () => pool?.end());

  it('mede da decisão ao cumprimento, com o dia da unidade, e só o período pedido', async () => {
    const report = await service.report(server, 'server', space, 90);
    expect(report).toMatchObject({ from: '2026-10-04', to: '2027-01-01', overall: { completed: 4, measured: 3, total: 10, opening: 2, execution: 8 }, waiting: { count: 1, median: null }, unfulfilled: 1 });
    expect(report.groups).toEqual([expect.objectContaining({ name: 'Alvará', completed: 4 })]);
    expect((await service.report(server, 'server', space, 365)).overall.completed).toBe(5);
  });

  it('o sigiloso só entra para quem o alcança', async () => {
    expect((await service.report(lead, 'lead', space, 90)).overall.completed).toBe(5);
  });

  it('espaço de outra unidade não existe', async () => {
    await expect(service.report({ ...lead, tenant: { ...tenant, unitId: 'outra' } }, 'lead', space, 90)).rejects.toBeInstanceOf(AnalyticsWorkspaceNotFoundError);
  });
});
