import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CourtConsultationService, type CourtSource } from '../src/court-consultations.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Court refresh integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('periodic consultation refresh and batch retry (REI-843)', { timeout: 60_000 }, () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
  }, 60_000);
  afterAll(async () => pool?.end());

  const statusOf = async (processId: string) => (await pool.execute<RowDataPacket[]>(`SELECT status FROM law_court_consultations
    WHERE process_id = ? AND source = 'datajud'`, [processId]))[0][0]?.status as string | undefined;

  it('preenche classe e assuntos que faltam com a resposta do DataJud, sem trocar o que a unidade gravou nem tocar processo sigiloso', async () => {
    const description = { class: { code: 283, name: 'Ação Penal sintética' }, subjects: [{ code: 3417, name: 'Assunto sintético' }, { code: 9999, name: null }] };
    let calls = 0;
    let beforeAnswer: () => Promise<unknown> = async () => undefined;
    const source: CourtSource = { code: 'datajud', consult: async () => { throw new Error('a rotina deve usar read'); },
      read: async () => { calls += 1; await beforeAnswer(); return { entries: [{ date: '2026-12-01', title: 'Juntada' }], description }; } };
    const service = new CourtConsultationService(pool, [source], { maxAttempts: 1, retryBaseMs: 1 });
    const processes = new ProcessService(pool);
    const base = { defendantName: 'Réu sintético 694', confidentialityLevel: 0 as const, legalPriorities: [] };
    const consult = async (cnj: string) => { await service.request(lead, 'lead', cnj); await service.runDue(20, new Date(Date.now() + 1000)); };
    const updates = async (id: string) => (await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE action_code = 'process.updated' AND resource_id = ?`, [id]))[0];

    const empty = (await processes.createOrReuse(lead, 'lead', { ...base, cnj: cnjFor('9006940') })).process;
    await consult(empty.cnj);
    expect(await processes.findByCnj(lead, 'lead', empty.cnj)).toMatchObject({ className: 'Ação Penal sintética', classCode: 283,
      subjects: ['Assunto sintético', 'Código 9999'], subjectCodes: [3417, 9999] });
    expect(calls).toBe(1);
    expect(await updates(empty.id)).toHaveLength(1);
    // Uma nova consulta com a mesma resposta não grava de novo.
    await consult(empty.cnj);
    expect(await updates(empty.id)).toHaveLength(1);

    const filled = (await processes.createOrReuse(lead, 'lead', { ...base, cnj: cnjFor('9006941'), className: 'Classe da unidade', subjects: ['Assunto da unidade'] })).process;
    await consult(filled.cnj);
    expect(await processes.findByCnj(lead, 'lead', filled.cnj)).toMatchObject({ className: 'Classe da unidade', subjects: ['Assunto da unidade'] });

    const secret = (await processes.createOrReuse(lead, 'lead', { ...base, cnj: cnjFor('9006942') })).process;
    beforeAnswer = () => pool.execute('UPDATE law_processes SET confidentiality_level = 1 WHERE process_id = ?', [secret.id]);
    await consult(secret.cnj);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT class_name AS className FROM law_processes WHERE process_id = ?', [secret.id]);
    expect(rows[0]?.className).toBeNull();
  });

  it('requeues only active, non-restricted processes past the policy, and retries the failed ones in batch with audit', async () => {
    let failing = false;
    const source: CourtSource = { code: 'datajud', consult: async () => { if (failing) throw new Error('timeout'); return [{ date: '2026-12-01', title: 'Juntada' }]; } };
    const service = new CourtConsultationService(pool, [source], { maxAttempts: 1, retryBaseMs: 1 });
    const processes = new ProcessService(pool);
    const create = async (sequence: string) => (await processes.createOrReuse(lead, 'lead', { cnj: cnjFor(sequence), defendantName: 'Réu sintético 843',
      confidentialityLevel: 0, legalPriorities: [] })).process;
    const active = await create('9008430');
    const archived = await create('9008431');
    const restricted = await create('9008432');
    const recent = await create('9008433');
    for (const process of [active, archived, restricted, recent]) await service.request(lead, 'lead', process.cnj);
    await service.runDue(20, new Date(Date.now() + 1000));
    // Duas consultas antigas, uma recente; uma arquivada e uma que ficou sigilosa depois de consultada.
    await pool.execute(`UPDATE law_court_consultations SET consulted_at = NOW(3) - INTERVAL 2 DAY WHERE process_id IN (?, ?, ?)`,
      [active.id, archived.id, restricted.id]);
    await pool.execute(`UPDATE law_processes SET manual_situation = 'Arquivado definitivamente' WHERE process_id = ?`, [archived.id]);
    await pool.execute(`UPDATE law_processes SET confidentiality_level = 2 WHERE process_id = ?`, [restricted.id]);

    expect(await service.scheduleRefresh(new Date(), 24 * 60 * 60 * 1000)).toBeGreaterThanOrEqual(1);
    expect(await statusOf(active.id)).toBe('pending');
    expect(await statusOf(archived.id)).toBe('done');
    expect(await statusOf(restricted.id)).toBe('done');
    expect(await statusOf(recent.id)).toBe('done');

    // A nova consulta falha até esgotar; o reprocessamento em lote a devolve à fila e fica na auditoria.
    failing = true;
    await service.runDue(20, new Date(Date.now() + 2000));
    expect(await statusOf(active.id)).toBe('failed');
    const queue = await service.queueStatus(lead);
    expect(queue.failed.map((entry) => entry.cnj)).toContain(active.cnj);
    expect(queue.restrictedProcesses).toBeGreaterThanOrEqual(1);
    expect(await service.retryFailed(lead)).toBeGreaterThanOrEqual(1);
    expect(await statusOf(active.id)).toBe('pending');
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE action_code = 'integration.consultations.retried' AND resource_id = 'synthetic-unit' ORDER BY occurred_at DESC LIMIT 1`);
    expect(audit[0]).toBeTruthy();
  });
});
