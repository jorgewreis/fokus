import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionMovementService, OriginMovementInvalidError } from '../src/expedition-movements.js';
import { ExpeditionService } from '../src/expeditions.js';
import { MovementProcessNotFoundError } from '../src/movement-links.js';
import { ProcessService } from '../src/processes.js';
import { SectorService } from '../src/sectors.js';
import { SectorMoveService } from '../src/sector-moves.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Expedition movements integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'expedition-movements-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('expedição ligada à movimentação do DataJud', { timeout: 30_000 }, () => {
  let pool: Pool; let expeditions: ExpeditionService; let movements: ExpeditionMovementService; let templateId: string;
  const cnj = syntheticCnj('9700191'); const other = syntheticCnj('9700192');
  const key = '332:2026-12-10T12:00:00.000Z';
  const list = async (number = cnj) => movements.forProcess(lead, 'lead', number);
  const create = (origin: string, movement?: { key: string; courtId?: string }, number = cnj) => expeditions.createFromTemplate(lead, 'lead', space,
    { processCnj: number, origin, priority: 'medium', templateId, ...(movement ? { originMovement: movement } : {}) });

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    expeditions = new ExpeditionService(pool); movements = new ExpeditionMovementService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'expedition-movements', 'Expedition movements', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    templateId = (await expeditions.createTemplate(lead, space, { name: 'Cumprir decisão', tasks: [{ title: 'Minutar', dueInDays: 2 }] })).id;
    const processes = new ProcessService(pool);
    const { process: own } = await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: 0 });
    await processes.createOrReuse(lead, 'lead', { cnj: other, confidentialityLevel: 0 });
    // A lista de atos é da unidade que tem setor; abrir os setores do espaço cria os de início.
    await new SectorService(pool).list(lead, space);
    const acts = await new SectorMoveService(pool).listActs(tenant);
    await new SectorMoveService(pool).saveActs(lead, acts.map((item) => ({ act: item.act, enabled: item.enabled, sectorId: item.sectorId, templateId: null, movements: item.act === 'Decisão' ? [332] : [] })));
    await pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, consulted_at, requested_by_issuer, requested_by_subject, result_entries)
      VALUES (?, ?, ?, 'datajud', 'done', CURRENT_TIMESTAMP(3), 'https://cloud.synthetic.test', 'lead-synthetic', ?) ON DUPLICATE KEY UPDATE status = 'done', consulted_at = VALUES(consulted_at), result_entries = VALUES(result_entries)`,
    [tenant.organizationId, tenant.unitId, own.id, JSON.stringify([
      { date: '2026-12-10', at: '2026-12-10T12:00:00.000Z', code: 332, title: 'Concessão de liberdade' },
      { date: '2026-12-01', at: '2026-12-01T12:00:00.000Z', code: 11010, title: 'Expedição de despacho' },
      { date: '2026-12-11', at: '2026-12-11T12:00:00.000Z', code: 581, title: 'Documento juntado' }])]);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('lista as do processo, e nenhuma quando o DataJud ainda não respondeu', async () => {
    const found = await list();
    expect(found.consultedAt).not.toBeNull();
    expect(found.movements).toEqual([
      { key, code: 332, at: '2026-12-10T12:00:00.000Z', title: 'Concessão de liberdade', act: 'Decisão', expeditions: 0 },
      { key: '11010:2026-12-01T12:00:00.000Z', code: 11010, at: '2026-12-01T12:00:00.000Z', title: 'Expedição de despacho', act: 'Despacho', expeditions: 0 }]);
    expect(await list(other)).toEqual({ consultedAt: null, movements: [] });
    await expect(list(syntheticCnj('9700193'))).rejects.toBeInstanceOf(MovementProcessNotFoundError);
    await expect(movements.forProcess({ ...lead, tenant: { ...tenant, unitId: 'outra-unidade' } }, 'lead', cnj)).rejects.toBeInstanceOf(MovementProcessNotFoundError);
  });

  it('liga a expedição à movimentação, com o id do tribunal, e conta as que ela já gerou', async () => {
    const created = await create('Decisão', { key, courtId: '482913' });
    expect(created.originMovement).toEqual({ key, code: 332, at: '2026-12-10T12:00:00.000Z', title: 'Concessão de liberdade', courtId: '482913' });
    const second = await create('Decisão', { key });
    expect(second.originMovement).toMatchObject({ key, courtId: null });
    expect((await list()).movements[0]!.expeditions).toBe(2);
    await expeditions.cancel(lead, 'lead', space, second.id, 'Repetida', true);
    expect((await list()).movements[0]!.expeditions).toBe(1);
    expect((await create('Decisão')).originMovement).toBeNull();
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events WHERE resource_id = ? AND action_code = 'work.expedition.created'`, [created.id]);
    expect(audit[0]!.data).toMatchObject({ movementKey: key });
  });

  it('recusa a que não está na consulta, a de outro ato e a de outro processo, sem criar nada', async () => {
    const total = async () => Number((await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM law_work_items WHERE space_id = ?', [space]))[0][0]!.total);
    const before = await total();
    await expect(create('Decisão', { key: '332:2026-12-09T12:00:00.000Z' })).rejects.toBeInstanceOf(OriginMovementInvalidError);
    await expect(create('Despacho', { key })).rejects.toBeInstanceOf(OriginMovementInvalidError);
    await expect(create('Decisão', { key }, other)).rejects.toBeInstanceOf(OriginMovementInvalidError);
    expect(await total()).toBe(before);
  });

  it('retira o vínculo quando a origem é trocada, e o mantém nas outras correções', async () => {
    const { id } = await create('Decisão', { key });
    const read = async () => (await expeditions.get(lead, 'lead', space, id))!.originMovement;
    await expeditions.updateExpedition(lead, 'lead', space, id, { priority: 'high' });
    expect(await read()).toMatchObject({ key });
    await expeditions.updateExpedition(lead, 'lead', space, id, { origin: 'Despacho' });
    expect(await read()).toBeNull();
  });
});
