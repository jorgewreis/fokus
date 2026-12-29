import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CourtConsultationService, type CourtSource } from '../src/court-consultations.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessService } from '../src/processes.js';
import { SectorMoveService, type UnitScope, type Citation } from '../src/sector-moves.js';
import { SectorService } from '../src/sectors.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Court consultation movement integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const space = 'court-movement-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

/** Falha nas primeiras `failures` chamadas com um erro transitório do MySQL, depois move de verdade. */
class FlakyMoves extends SectorMoveService {
  calls = 0;
  constructor(pool: Pool, private readonly failures: number) { super(pool); }
  override async applyActs(scope: UnitScope, processId: string, titles: readonly Citation[], origin: 'datajud' | 'model', key: string | null = null): Promise<boolean> {
    this.calls += 1;
    if (this.calls <= this.failures) throw Object.assign(new Error('Deadlock found when trying to get lock'), { code: 'ER_LOCK_DEADLOCK' });
    return super.applyActs(scope, processId, titles, origin, key);
  }
}

integration('DataJud consultation and the sector move it derives (REI-829)', { timeout: 60_000 }, () => {
  let pool: Pool;
  let moves: SectorMoveService;
  let gabinete: string;
  const start = Date.now() + 1000;
  const at = (seconds: number) => new Date(start + seconds * 1000);

  const consultation = async (processId: string) => (await pool.execute<RowDataPacket[]>(`SELECT status, movement_status AS movementStatus,
      movement_attempts AS movementAttempts, movement_error AS movementError, movement_key AS movementKey
    FROM law_court_consultations WHERE process_id = ? AND source = 'datajud'`, [processId]))[0][0]!;
  const datajudMoves = async (processId: string) => (await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_process_sector_moves
    WHERE process_id = ? AND origin = 'datajud'`, [processId]))[0][0]!.total as number;
  const audits = async (processId: string, action: string) => (await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
    WHERE resource_id = ? AND action_code = ? ORDER BY occurred_at, event_id`, [processId, action]))[0]
    .map((row) => (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) as Record<string, unknown>);
  const inGabinete = async (sequence: string) => {
    const created = await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: cnjFor(sequence), defendantName: 'Réu sintético da movimentação',
      confidentialityLevel: 0, legalPriorities: [] });
    await moves.move(lead, created.process.id, gabinete);
    return { cnj: cnjFor(sequence), id: created.process.id };
  };

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    moves = new SectorMoveService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'court-movement', 'Movimentação DataJud', 'active')`, ['synthetic-org', 'synthetic-unit', space]);
    gabinete = (await new SectorService(pool).list(lead, space)).find((sector) => sector.name === 'Gabinete')!.id;
  }, 60_000);
  afterAll(async () => pool?.end());

  it('keeps a failed move pending and applies it exactly once after the transient error', async () => {
    const process = await inGabinete('9008290');
    let answer = [{ date: '2026-12-01', title: 'Juntada de petição' }];
    const source: CourtSource = { code: 'datajud', consult: async () => answer };
    const flaky = new FlakyMoves(pool, 1);
    const service = new CourtConsultationService(pool, [source], { timeoutMs: 500, maxAttempts: 3, retryBaseMs: 1000 }, flaky);

    // A primeira consulta é só linha de base: nada a mover.
    await service.request(lead, 'lead', process.cnj);
    expect(await service.runDue(10, at(0))).toBe(1);
    expect(await consultation(process.id)).toMatchObject({ status: 'done', movementStatus: 'none' });

    // Um andamento novo cita um ato, mas a movimentação falha: a consulta conclui e a movimentação fica pendente, com a causa.
    answer = [...answer, { date: '2026-12-10', title: 'Expedição de despacho' }];
    await service.request(lead, 'lead', process.cnj);
    expect(await service.runDue(10, at(10))).toBe(1);
    expect(await consultation(process.id)).toMatchObject({ status: 'done', movementStatus: 'pending', movementAttempts: 1, movementError: 'ER_LOCK_DEADLOCK' });
    expect(await moves.current(lead.tenant, process.id)).toMatchObject({ name: 'Gabinete' });

    // Antes do prazo da nova tentativa, nada acontece. Depois, o processo vai ao Cartório.
    await service.runDue(10, at(10.5));
    expect(flaky.calls).toBe(1);
    await service.runDue(10, at(20));
    expect(await consultation(process.id)).toMatchObject({ status: 'done', movementStatus: 'applied', movementError: null });
    expect(await moves.current(lead.tenant, process.id)).toMatchObject({ name: 'Cartório', origin: 'datajud', act: 'Despacho' });

    // A mesma resposta de novo não move outra vez, e a fila não reaplica o que já foi aplicado.
    await service.request(lead, 'lead', process.cnj);
    await service.runDue(10, at(40));
    await service.runDue(10, at(80));
    expect(await datajudMoves(process.id)).toBe(1);
    expect(await audits(process.id, 'process.consultation.completed')).toEqual([
      { source: 'datajud', entries: 1, news: true, movement: 'none' },
      { source: 'datajud', entries: 2, news: true, movement: 'pending' },
      { source: 'datajud', entries: 2, news: false, movement: 'none' },
    ]);
    expect(await audits(process.id, 'process.consultation.movement')).toEqual([{ source: 'datajud', outcome: 'applied', attempts: 1, failure: null }]);
  });

  it('guarda, além do limite, o último ato do juiz que os andamentos mais recentes empurrariam para fora (revisão do PR 869)', async () => {
    const process = await inGabinete('9008695');
    const day = (index: number) => new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10);
    const answer = [{ date: day(0), title: 'Decisão interlocutória' }, ...Array.from({ length: 209 }, (_, index) => ({ date: day(10 + index), title: `Juntada de petição ${index}` }))];
    const service = new CourtConsultationService(pool, [{ code: 'datajud', consult: async () => answer }], { timeoutMs: 500, maxAttempts: 3, retryBaseMs: 1000 }, moves);
    const stored = async () => { const raw = (await pool.execute<RowDataPacket[]>(`SELECT result_entries AS entries FROM law_court_consultations
      WHERE process_id = ? AND source = 'datajud'`, [process.id]))[0][0]!.entries as unknown; return (typeof raw === 'string' ? JSON.parse(raw) : raw) as Array<{ title: string }>; };

    await service.request(lead, 'lead', process.cnj);
    expect(await service.runDue(10, at(100))).toBe(1);
    expect(await stored()).toHaveLength(201);
    expect((await stored())[0]!.title).toBe('Decisão interlocutória');

    // A mesma resposta de novo não vira novidade nem movimentação: as duas continuam medidas nos 200 mais recentes.
    await service.request(lead, 'lead', process.cnj);
    await service.runDue(10, at(140));
    expect(await audits(process.id, 'process.consultation.completed')).toEqual([
      { source: 'datajud', entries: 200, news: true, movement: 'none' },
      { source: 'datajud', entries: 200, news: false, movement: 'none' },
    ]);
  });

  it('never moves twice with the same idempotency key, even when the process went back to the Gabinete', async () => {
    const process = await inGabinete('9008291');
    const key = 'b'.repeat(64);
    expect(await moves.applyActs(lead.tenant, process.id, ['Sentença'], 'datajud', key)).toBe(true);
    await moves.move(lead, process.id, gabinete);
    expect(await moves.applyActs(lead.tenant, process.id, ['Sentença'], 'datajud', key)).toBe(true);
    expect(await moves.current(lead.tenant, process.id)).toMatchObject({ name: 'Gabinete', origin: 'manual' });
    expect(await datajudMoves(process.id)).toBe(1);
  });

  it('gives up after the last attempt and audits the failure, keeping the consultation result', async () => {
    const process = await inGabinete('9008292');
    let answer = [{ date: '2026-12-01', title: 'Juntada de petição' }];
    const source: CourtSource = { code: 'datajud', consult: async () => answer };
    const service = new CourtConsultationService(pool, [source], { timeoutMs: 500, maxAttempts: 2, retryBaseMs: 1000 }, new FlakyMoves(pool, 10));
    await service.request(lead, 'lead', process.cnj);
    await service.runDue(10, at(0));
    answer = [...answer, { date: '2026-12-11', title: 'Termo de audiência' }];
    await service.request(lead, 'lead', process.cnj);
    await service.runDue(10, at(10));
    await service.runDue(10, at(30));
    expect(await consultation(process.id)).toMatchObject({ status: 'done', movementStatus: 'failed', movementAttempts: 2, movementError: 'ER_LOCK_DEADLOCK' });
    expect(await moves.current(lead.tenant, process.id)).toMatchObject({ name: 'Gabinete' });
    expect(await audits(process.id, 'process.consultation.movement')).toEqual([{ source: 'datajud', outcome: 'failed', attempts: 2, failure: 'ER_LOCK_DEADLOCK' }]);
  });
});
