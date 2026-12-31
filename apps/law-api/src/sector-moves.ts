import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { lawShortName, type LawProcessSectorMove, type LawSectorMoveAct, type LawSectorMoveActInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { hasLawPermission } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { recordAudit } from './audit-log.js';

/**
 * Movimentação do processo entre os setores da unidade (REI-683 e REI-932).
 * Sem registro, o processo está no setor inicial da unidade. Cada ato da lista tem um setor de destino: quando um modelo ou uma
 * consulta nova ao DataJud o traz, o processo vai para lá, venha de onde vier. O nome do setor não conta: a regra guarda o id.
 */
export type SectorMoveOrigin = 'manual' | 'model' | 'datajud';
export interface UnitScope { organizationId: string; unitId: string }
type SectorRef = { id: string; name: string };
/** Os setores entre os quais o processo circula: os ativos do espaço do setor inicial, com ele em primeiro lugar. */
export interface ProcessSectors { spaceId: string; entry: SectorRef; sectors: SectorRef[] }
export interface ProcessSectorState { id: string; name: string; since: string | null; origin: SectorMoveOrigin | null; act: string | null }

export class MoveSectorNotFoundError extends Error {}
export class MoveActsInvalidError extends Error {}
export class MoveActTemplateNotFoundError extends Error {}
export class MoveActMovementRepeatedError extends Error {}

/** Compara sem acento, caixa nem espaços repetidos. */
export const plain = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * "Concluso" é a situação de quem já está no gabinete; o ato é a conclusão (Jorge, 23/12/2026). Não entra na lista de atos, e o
 * que vem depois dele no título é a finalidade: "Conclusos para despacho" não é um despacho.
 */
const STATE = /(?<![a-z0-9])conclus[oa]s?(?![a-z0-9])/;
const isState = (act: string): boolean => plain(act).search(STATE) === 0;
export class MoveActIsStateError extends Error {}

/** Ato para reconhecer num andamento, com os códigos do CNJ que valem por ele. `moves`: tem setor de destino. */
type KnownAct = { act: string; codes: readonly number[]; moves: boolean };
export const knownActs = (acts: readonly LawSectorMoveAct[]): KnownAct[] => acts.filter((item) => item.enabled)
  .map((item) => ({ act: item.act, codes: item.movements.map((movement) => movement.code), moves: item.sectorId !== null }));

/** Andamento que pode citar um ato: só o título ou, quando a fonte informa, também o código do movimento do CNJ. */
export type Citation = string | { title: string; code: number };

/**
 * O código do CNJ ligado ao ato decide antes do título. Título do andamento que cita um ato: "Expedição de despacho" e "Despacho" valem o mesmo. Vale o primeiro título que cita algum
 * (a consulta traz o mais novo antes) e, nele, o ato que aparece primeiro: "Conclusão para despacho" é conclusão.
 */
export function matchingAct(citations: readonly Citation[], acts: ReadonlyArray<string | KnownAct>): string | null {
  const known = acts.map((item) => (typeof item === 'string' ? { act: item, codes: [] as readonly number[], moves: true } : item));
  const wanted = known.filter(({ moves }) => moves).map(({ act }) => [act, plain(act)] as const).filter(([, key]) => key.length > 0);
  for (const citation of citations) {
    const { title, code } = typeof citation === 'string' ? { title: citation, code: null } : citation;
    const byCode = code ? known.find((item) => item.codes.includes(code)) : undefined;
    if (byCode?.moves) return byCode.act;
    // O código já disse qual é o ato, e ele não move: o título não pode apontar outro.
    if (byCode) continue;
    const normalized = ` ${plain(title).split(STATE)[0]}`;
    const hits = wanted.map(([act, key]) => ({ act, at: normalized.search(new RegExp(`[^a-z0-9]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)), size: key.length }))
      .filter((hit) => hit.at >= 0).sort((one, other) => one.at - other.at || other.size - one.size);
    if (hits[0]) return hits[0].act;
  }
  return null;
}

type SectorListRow = RowDataPacket & { spaceId: string; id: string; name: string; entry: number };

/**
 * Setor inicial da unidade. O escolhido fica gravado; sem escolha (unidade nova), vale o Cartório do primeiro espaço que tem
 * Cartório e Gabinete, os setores com que todo espaço começa, ou o primeiro setor que houver.
 */
function pickSectors(rows: readonly SectorListRow[]): ProcessSectors | null {
  const inSpace = (spaceId: string) => rows.filter((row) => row.spaceId === spaceId);
  const named = (own: readonly SectorListRow[], name: string) => own.find((row) => plain(row.name) === name);
  const chosen = rows.find((row) => row.entry)
    ?? rows.find((row) => plain(row.name) === 'cartorio' && named(inSpace(row.spaceId), 'gabinete')) ?? rows.find((row) => plain(row.name) === 'cartorio') ?? rows[0];
  if (!chosen) return null;
  const sectors = inSpace(chosen.spaceId).sort((one, other) => Number(other.id === chosen.id) - Number(one.id === chosen.id)).map(({ id, name }) => ({ id, name }));
  return { spaceId: chosen.spaceId, entry: sectors[0]!, sectors };
}

export async function processSectors(database: Pick<Pool, 'execute'>, scope: UnitScope): Promise<ProcessSectors | null> {
  const [rows] = await database.execute<SectorListRow[]>(`SELECT s.space_id AS spaceId, s.sector_id AS id, s.name, e.sector_id IS NOT NULL AS entry
    FROM law_sectors AS s JOIN law_work_spaces AS w ON w.organization_id = s.organization_id AND w.unit_id = s.unit_id AND w.space_id = s.space_id AND w.status = 'active'
    LEFT JOIN law_process_entry_sectors AS e ON e.organization_id = s.organization_id AND e.unit_id = s.unit_id AND e.space_id = s.space_id AND e.sector_id = s.sector_id
    WHERE s.organization_id = ? AND s.unit_id = ? AND s.status = 'active' ORDER BY s.space_id, s.name`, [scope.organizationId, scope.unitId]);
  return pickSectors(rows);
}

/** Grava o setor inicial de quem ainda não tem um, antes de criar, renomear ou arquivar setor: depois, o nome já não diria qual era. */
export async function keepEntrySector(database: Pick<Pool, 'execute'>, scope: UnitScope): Promise<ProcessSectors | null> {
  const found = await processSectors(database, scope);
  if (found) await database.execute('INSERT IGNORE INTO law_process_entry_sectors (organization_id, unit_id, space_id, sector_id) VALUES (?, ?, ?, ?)',
    [scope.organizationId, scope.unitId, found.spaceId, found.entry.id]);
  return found;
}

/** Limite da lista. A migração 090 soma as origens de cada espaço (até 100) aos atos (até 40), e a tela grava a lista inteira. */
const MAX_ACTS = 500;
const MAX_MOVEMENTS = 50;

/** Atos com que a unidade nova começa, e o setor de cada um pelo nome com que todo espaço nasce. Sem setor, o ato não move o processo. */
const DEFAULT_ACTS: ReadonlyArray<readonly [act: string, sector: string | null]> = [
  ['Despacho', 'cartorio'], ['Sentença', 'cartorio'], ['Decisão interlocutória', 'cartorio'], ['Termo de audiência', 'cartorio'],
  ['Conclusão', 'gabinete'], ['Decisão', 'cartorio'], ['Audiência', null], ['Petição', null], ['Ofício', null], ['Interno da unidade', null],
];

const iso = (value: Date | string): string => (value instanceof Date ? value : new Date(value)).toISOString();

export class SectorMoveService {
  constructor(private readonly pool: Pool) {}

  /** Unidade criada depois da migração começa com os atos padrão; só semeia quando não há nenhum (a lista nunca fica vazia). */
  private async seedActs(scope: UnitScope, found: ProcessSectors): Promise<void> {
    const unit = [scope.organizationId, scope.unitId];
    const [own] = await this.pool.execute<RowDataPacket[]>('SELECT 1 FROM law_sector_move_acts WHERE organization_id = ? AND unit_id = ? LIMIT 1', unit);
    if (own.length) return;
    for (const [index, [act, sector]] of DEFAULT_ACTS.entries()) {
      const target = found.sectors.find((item) => plain(item.name) === sector);
      if (target) await this.pool.execute('INSERT IGNORE INTO law_sector_move_act_targets (organization_id, unit_id, act, space_id, sector_id) VALUES (?, ?, ?, ?, ?)', [...unit, act, found.spaceId, target.id]);
      await this.pool.execute('INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position) VALUES (?, ?, ?, ?)', [...unit, act, index + 1]);
    }
    // Origem que a unidade já tinha gravado, antes de as origens virarem atos (migração 090).
    await this.pool.execute(`INSERT IGNORE INTO law_sector_move_acts (organization_id, unit_id, act, position) SELECT organization_id, unit_id, label, 100 + MIN(position)
      FROM law_expedition_options WHERE organization_id = ? AND unit_id = ? AND kind = 'origin' GROUP BY organization_id, unit_id, label`, unit);
  }

  /** O destino arquivado, ou de outro espaço que não o do setor inicial, sai como nulo: o ato não move nada até a chefia escolher outro. */
  async listActs(scope: UnitScope): Promise<LawSectorMoveAct[]> {
    const found = await keepEntrySector(this.pool, scope);
    if (!found) return DEFAULT_ACTS.map(([act]) => ({ act, enabled: true, sectorId: null, sectorArchived: false, templateId: null, movements: [], uses: 0 }));
    await this.seedActs(scope, found);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { act: string; enabled: number; sectorId: string | null }>>(`SELECT a.act, a.enabled, t.sector_id AS sectorId
      FROM law_sector_move_acts AS a LEFT JOIN law_sector_move_act_targets AS t ON t.organization_id = a.organization_id AND t.unit_id = a.unit_id AND t.act = a.act
      WHERE a.organization_id = ? AND a.unit_id = ? ORDER BY a.position`, [scope.organizationId, scope.unitId]);
    const unit = [scope.organizationId, scope.unitId];
    const [templates] = await this.pool.execute<Array<RowDataPacket & { act: string; templateId: string }>>(`SELECT a.act, a.template_id AS templateId
      FROM law_act_templates AS a JOIN law_expedition_templates AS t ON t.organization_id = a.organization_id AND t.unit_id = a.unit_id AND t.space_id = a.space_id
        AND t.template_id = a.template_id AND t.status = 'active' WHERE a.organization_id = ? AND a.unit_id = ?`, unit);
    const [movements] = await this.pool.execute<Array<RowDataPacket & { act: string; code: number; name: string | null }>>(`SELECT m.act, m.movement_code AS code, c.name
      FROM law_act_cnj_movements AS m LEFT JOIN law_cnj_table_items AS c ON c.kind = 'movement' AND c.code = m.movement_code
      WHERE m.organization_id = ? AND m.unit_id = ? ORDER BY m.movement_code`, unit);
    const [uses] = await this.pool.execute<Array<RowDataPacket & { act: string; total: number | string }>>(`SELECT origin AS act, COUNT(*) AS total
      FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND parent_item_id IS NULL AND origin <> '' GROUP BY origin`, unit);
    const templateOf = new Map(templates.map((row) => [plain(row.act), row.templateId]));
    const usesOf = new Map(uses.map((row) => [plain(row.act), Number(row.total)]));
    const active = new Set(found.sectors.map((sector) => sector.id));
    // A migração 088 chegou a cadastrar "Conclusos"; a linha é desconsiderada e sai na próxima gravação da lista.
    return rows.filter((row) => !isState(row.act)).map((row) => {
      const key = plain(row.act);
      return { act: row.act, enabled: Boolean(row.enabled), sectorId: row.sectorId && active.has(row.sectorId) ? row.sectorId : null,
        sectorArchived: Boolean(row.sectorId && !active.has(row.sectorId)), templateId: templateOf.get(key) ?? null,
        movements: movements.filter((item) => plain(item.act) === key).map(({ code, name }) => ({ code, name })), uses: usesOf.get(key) ?? 0 };
    });
  }

  /** Grava a lista inteira. O que o pedido não traz de um ato (destino, modelo, movimentos) fica como estava. */
  async saveActs(session: LawSession, acts: readonly LawSectorMoveActInput[]): Promise<LawSectorMoveAct[]> {
    const names = acts.map((item) => plain(item.act));
    if (acts.length < 1 || acts.length > MAX_ACTS || acts.some((item) => typeof item.act !== 'string' || item.act.trim() !== item.act || !item.act || item.act.length > 120)
      || new Set(names).size !== names.length) throw new MoveActsInvalidError();
    if (acts.some((item) => isState(item.act))) throw new MoveActIsStateError();
    const before = new Map((await this.listActs(session.tenant)).map((item) => [plain(item.act), item]));
    const templates = acts.map((item) => (item.templateId === undefined ? before.get(plain(item.act))?.templateId ?? null : item.templateId));
    const movements = acts.map((item) => [...new Set(item.movements ?? before.get(plain(item.act))?.movements.map((movement) => movement.code) ?? [])]);
    const codes = movements.flat();
    if (movements.some((own) => own.length > MAX_MOVEMENTS)) throw new MoveActsInvalidError();
    if (new Set(codes).size !== codes.length) throw new MoveActMovementRepeatedError();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const found = await processSectors(connection, session.tenant);
      const targets = acts.map((item) => (item.sectorId === undefined ? before.get(plain(item.act))?.sectorId ?? null : item.sectorId));
      if (targets.some((id) => id !== null && !found?.sectors.some((sector) => sector.id === id))) throw new MoveSectorNotFoundError();
      const scope = [session.tenant.organizationId, session.tenant.unitId];
      const [known] = await connection.execute<Array<RowDataPacket & { id: string; spaceId: string }>>(`SELECT template_id AS id, space_id AS spaceId
        FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND status = 'active'`, scope);
      const spaceOf = new Map(known.map((row) => [row.id, row.spaceId]));
      if (templates.some((id) => id !== null && !spaceOf.has(id))) throw new MoveActTemplateNotFoundError();
      await connection.execute('DELETE FROM law_act_templates WHERE organization_id = ? AND unit_id = ?', scope);
      await connection.execute('DELETE FROM law_act_cnj_movements WHERE organization_id = ? AND unit_id = ?', scope);
      await connection.execute('DELETE FROM law_sector_move_acts WHERE organization_id = ? AND unit_id = ?', scope);
      await connection.execute('DELETE FROM law_sector_move_act_targets WHERE organization_id = ? AND unit_id = ?', scope);
      for (const [index, item] of acts.entries()) {
        await connection.execute('INSERT INTO law_sector_move_acts (organization_id, unit_id, act, position, enabled) VALUES (?, ?, ?, ?, ?)',
          [...scope, item.act, index + 1, item.enabled ? 1 : 0]);
        if (targets[index]) await connection.execute('INSERT INTO law_sector_move_act_targets (organization_id, unit_id, act, space_id, sector_id) VALUES (?, ?, ?, ?, ?)',
          [...scope, item.act, found!.spaceId, targets[index]!]);
        const templateId = templates[index];
        if (templateId) await connection.execute('INSERT INTO law_act_templates (organization_id, unit_id, act, space_id, template_id) VALUES (?, ?, ?, ?, ?)',
          [...scope, item.act, spaceOf.get(templateId)!, templateId]);
        for (const code of movements[index]!) await connection.execute('INSERT INTO law_act_cnj_movements (organization_id, unit_id, act, movement_code) VALUES (?, ?, ?, ?)',
          [...scope, item.act, code]);
      }
      await this.audit(connection, session, 'work.sector_move_acts.updated', 'acts', { total: acts.length, enabled: acts.filter((item) => item.enabled).length,
        targets: acts.map((item, index) => ({ act: item.act, enabled: item.enabled, sectorId: targets[index], templateId: templates[index], movements: movements[index] })) });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.listActs(session.tenant);
  }

  /** Setores ativos entre os quais o processo circula. Sem nenhum, a movimentação não existe. */
  async resolve(scope: UnitScope): Promise<ProcessSectors | null> { return processSectors(this.pool, scope); }

  /** Troca o setor inicial. Vale também para os processos que nunca foram movidos: eles passam a constar no novo. */
  async setEntry(session: LawSession, sectorId: string): Promise<ProcessSectors> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const found = await keepEntrySector(connection, session.tenant);
      if (!found?.sectors.some((sector) => sector.id === sectorId)) throw new MoveSectorNotFoundError();
      if (found.entry.id !== sectorId) {
        await connection.execute('UPDATE law_process_entry_sectors SET sector_id = ? WHERE organization_id = ? AND unit_id = ?', [sectorId, session.tenant.organizationId, session.tenant.unitId]);
        await this.audit(connection, session, 'work.sector_entry.updated', sectorId, { from: found.entry.id, to: sectorId }, 'sector_entry');
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return (await this.resolve(session.tenant))!;
  }

  async current(scope: UnitScope, processId: string): Promise<ProcessSectorState | null> {
    const resolved = await this.resolve(scope);
    if (!resolved) return null;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; name: string; since: Date; origin: SectorMoveOrigin; act: string | null }>>(`SELECT p.sector_id AS id, s.name,
      p.moved_at AS since, p.origin, p.act FROM law_process_sectors AS p JOIN law_sectors AS s ON s.organization_id = p.organization_id AND s.unit_id = p.unit_id
      AND s.space_id = p.space_id AND s.sector_id = p.sector_id WHERE p.organization_id = ? AND p.unit_id = ? AND p.process_id = ? LIMIT 1`,
    [scope.organizationId, scope.unitId, processId]);
    const row = rows[0];
    if (!row) return { id: resolved.entry.id, name: resolved.entry.name, since: null, origin: null, act: null };
    return { id: row.id, name: row.name, since: iso(row.since), origin: row.origin, act: row.act };
  }

  /** Setor atual de vários processos de uma vez, para a lista. */
  async currentFor(scope: UnitScope, processIds: readonly string[]): Promise<Map<string, ProcessSectorState>> {
    const result = new Map<string, ProcessSectorState>();
    const resolved = await this.resolve(scope);
    if (!resolved || processIds.length === 0) return result;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; id: string; name: string; since: Date; origin: SectorMoveOrigin; act: string | null }>>(`SELECT p.process_id AS processId,
      p.sector_id AS id, s.name, p.moved_at AS since, p.origin, p.act FROM law_process_sectors AS p JOIN law_sectors AS s ON s.organization_id = p.organization_id
      AND s.unit_id = p.unit_id AND s.space_id = p.space_id AND s.sector_id = p.sector_id WHERE p.organization_id = ? AND p.unit_id = ?
      AND p.process_id IN (${processIds.map(() => '?').join(', ')})`, [scope.organizationId, scope.unitId, ...processIds]);
    const known = new Map(rows.map((row) => [row.processId, row]));
    for (const processId of processIds) {
      const row = known.get(processId);
      result.set(processId, row
        ? { id: row.id, name: row.name, since: iso(row.since), origin: row.origin, act: row.act }
        : { id: resolved.entry.id, name: resolved.entry.name, since: null, origin: null, act: null });
    }
    return result;
  }

  /** Quantos processos estão no setor; quem nunca foi movido conta no setor inicial. */
  async countIn(scope: UnitScope, sectorId: string): Promise<number> {
    const [own] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_process_sectors
      WHERE organization_id = ? AND unit_id = ? AND sector_id = ?`, [scope.organizationId, scope.unitId, sectorId]);
    let total = Number(own[0]?.total ?? 0);
    const resolved = await this.resolve(scope);
    if (resolved?.entry.id === sectorId) {
      const [free] = await this.pool.execute<Array<RowDataPacket & { total: number | string }>>(`SELECT COUNT(*) AS total FROM law_processes AS p
        WHERE p.organization_id = ? AND p.unit_id = ? AND NOT EXISTS (SELECT 1 FROM law_process_sectors AS ps WHERE ps.organization_id = p.organization_id
          AND ps.unit_id = p.unit_id AND ps.process_id = p.process_id)`, [scope.organizationId, scope.unitId]);
      total += Number(free[0]?.total ?? 0);
    }
    return total;
  }

  async history(scope: UnitScope, processId: string): Promise<LawProcessSectorMove[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; fromName: string | null; toName: string; origin: SectorMoveOrigin; act: string | null; by: string | null; at: Date }>>(`SELECT m.event_id AS id,
      f.name AS fromName, t.name AS toName, m.origin, m.act, a.display_name AS \`by\`, m.moved_at AS at FROM law_process_sector_moves AS m
      JOIN law_sectors AS t ON t.organization_id = m.organization_id AND t.unit_id = m.unit_id AND t.space_id = m.space_id AND t.sector_id = m.to_sector_id
      LEFT JOIN law_sectors AS f ON f.organization_id = m.organization_id AND f.unit_id = m.unit_id AND f.space_id = m.space_id AND f.sector_id = m.from_sector_id
      LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = m.organization_id AND a.unit_id = m.unit_id AND a.issuer = m.moved_by_issuer AND a.subject = m.moved_by_subject
      WHERE m.organization_id = ? AND m.unit_id = ? AND m.process_id = ? ORDER BY m.moved_at DESC, m.event_id LIMIT 50`,
    [scope.organizationId, scope.unitId, processId]);
    return rows.map((row) => ({ id: row.id, fromSector: row.fromName, toSector: row.toName, origin: row.origin, act: row.act, movedBy: row.by && lawShortName(row.by), movedAt: iso(row.at) }));
  }

  /** Movimentação manual para qualquer setor ativo. Mesmo setor não faz nada. */
  async move(session: LawSession, processId: string, sectorId: string): Promise<ProcessSectorState> {
    const scope = session.tenant;
    const resolved = await this.resolve(scope);
    if (!resolved) throw new MoveSectorNotFoundError();
    const [targets] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      AND sector_id = ? AND status = 'active' LIMIT 1`, [scope.organizationId, scope.unitId, resolved.spaceId, sectorId]);
    if (!targets.length) throw new MoveSectorNotFoundError();
    await this.record(scope, resolved.spaceId, processId, sectorId, 'manual', null, { issuer: session.issuer, subject: session.subject });
    return (await this.current(scope, processId))!;
  }

  /**
   * Andamentos novos de uma consulta ao DataJud (o mais novo primeiro), ou a origem/ato de uma expedição criada por modelo: se citam
   * um ato habilitado, o processo vai para o setor desse ato. Quem já está lá fica onde está.
   */
  async applyActs(scope: UnitScope, processId: string, titles: readonly Citation[], origin: 'datajud' | 'model',
    idempotencyKey: string | null = null): Promise<boolean> {
    if (titles.length === 0) return false;
    // Uma nova tentativa da mesma movimentação (REI-829) reconhece a que já foi gravada e não move de novo.
    if (idempotencyKey && await this.movedWith(scope, idempotencyKey)) return true;
    const acts = await this.listActs(scope);
    const act = matchingAct(titles, knownActs(acts));
    const target = acts.find((item) => item.act === act)?.sectorId;
    if (!act || !target) return false;
    const resolved = await this.resolve(scope);
    if (!resolved) return false;
    const current = await this.current(scope, processId);
    if (!current || current.id === target) return false;
    await this.record(scope, resolved.spaceId, processId, target, origin, act, null, idempotencyKey);
    return true;
  }

  private async movedWith(scope: UnitScope, idempotencyKey: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_sector_moves
      WHERE organization_id = ? AND unit_id = ? AND idempotency_key = ? LIMIT 1`, [scope.organizationId, scope.unitId, idempotencyKey]);
    return rows.length > 0;
  }

  private async record(scope: UnitScope, spaceId: string, processId: string, toSectorId: string, origin: SectorMoveOrigin, act: string | null,
    actor: { issuer: string; subject: string } | null, idempotencyKey: string | null = null): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<Array<RowDataPacket & { sectorId: string }>>(`SELECT sector_id AS sectorId FROM law_process_sectors
        WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE`, [scope.organizationId, scope.unitId, processId]);
      let fromId: string | null = rows[0]?.sectorId ?? null;
      if (!fromId) {
        const resolved = await this.resolve(scope);
        fromId = resolved?.entry.id ?? null;
      }
      if (fromId === toSectorId) { await connection.rollback(); return; }
      await connection.execute(`INSERT INTO law_process_sectors (organization_id, unit_id, process_id, space_id, sector_id, moved_at, origin, act)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?, ?) ON DUPLICATE KEY UPDATE space_id = VALUES(space_id), sector_id = VALUES(sector_id),
        moved_at = VALUES(moved_at), origin = VALUES(origin), act = VALUES(act)`, [scope.organizationId, scope.unitId, processId, spaceId, toSectorId, origin, act]);
      await connection.execute(`INSERT INTO law_process_sector_moves (event_id, organization_id, unit_id, process_id, space_id, from_sector_id, to_sector_id,
        origin, act, idempotency_key, moved_by_issuer, moved_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), scope.organizationId,
        scope.unitId, processId, spaceId, fromId, toSectorId, origin, act, idempotencyKey, actor?.issuer ?? null, actor?.subject ?? null]);
      // Movimentação automática não tem usuário: o histórico do processo já a registra. A manual também vai à auditoria.
      if (actor) await recordAudit(connection, { organizationId: scope.organizationId, unitId: scope.unitId, issuer: actor.issuer, subject: actor.subject }, { action: 'process.sector.moved', resourceType: 'process', resourceId: processId, data: { to: toSectorId, origin, act } });
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      // Outra execução gravou a mesma movimentação ao mesmo tempo: ela já está feita.
      if (idempotencyKey && (error as { code?: string }).code === 'ER_DUP_ENTRY') return;
      throw error;
    } finally { connection.release(); }
  }

  private async audit(connection: { execute: Pool['execute'] }, session: LawSession, action: string, resourceId: string, eventData: Record<string, unknown>, resourceType = 'sector_move_acts'): Promise<void> {
    await recordAudit(connection, session, { action, resourceType, resourceId, data: eventData });
  }
}

const cnjParams = {
  type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } },
} as const;

/** Erros do serviço de movimentação; o módulo os declara uma vez e o handler central responde. */
export const sectorMoveErrors: readonly DomainErrorMapping[] = [
  [MoveActsInvalidError, 422, 'invalid_acts'],
  [MoveActIsStateError, 422, 'act_is_state'],
  [MoveActMovementRepeatedError, 422, 'movement_repeated'],
  [MoveActTemplateNotFoundError, 404, 'expedition_template_not_found'],
  [MoveSectorNotFoundError, 404, 'sector_not_found'],
];

/** Rotas dos atos (configuração) e da movimentação do processo. `findProcess` aplica a visibilidade do processo ao papel. */
export function registerSectorMoveRoutes(app: FastifyInstance, pool: Pool,
  findProcess: (session: LawSession, role: Parameters<typeof hasLawPermission>[0]['role'], cnj: string) => Promise<{ id: string } | null>,
  isValidCnj: (value: string) => boolean, service = new SectorMoveService(pool)): void {
  registerDomainErrors(app, sectorMoveErrors);

  app.get('/process-sectors', { config: { permission: 'process.read' } }, async (request) => {
    const resolved = await service.resolve(lawContext(request).session.tenant);
    return { sectors: resolved?.sectors ?? [], entrySectorId: resolved?.entry.id ?? null };
  });
  app.put<{ Body: { sectorId: string } }>('/process-sectors/entry', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['sectorId'], properties: { sectorId: { type: 'string', minLength: 1, maxLength: 64 } } } },
    config: { permission: 'process.catalog.manage' },
  }, async (request) => {
    const saved = await service.setEntry(lawContext(request).session, request.body.sectorId);
    return { sectors: saved.sectors, entrySectorId: saved.entry.id };
  });
  // Quem lê processos ou trabalho vê os atos: uma permissão ou a outra, decidida aqui.
  app.get('/sector-move-acts', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!(hasLawPermission(authorization, 'process.read') || hasLawPermission(authorization, 'work.read'))) return reply.code(403).send({ error: 'permission_denied' });
    const acts = await service.listActs(session.tenant);
    const resolved = await service.resolve(session.tenant);
    return { acts, sectors: resolved?.sectors ?? [], entrySectorId: resolved?.entry.id ?? null };
  });
  app.put<{ Body: { acts: LawSectorMoveActInput[] } }>('/sector-move-acts', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['acts'], properties: { acts: { type: 'array', minItems: 1, maxItems: MAX_ACTS, items: {
      type: 'object', additionalProperties: false, required: ['act', 'enabled'], properties: { act: { type: 'string', minLength: 1, maxLength: 120 }, enabled: { type: 'boolean' },
      sectorId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 64 }, { type: 'null' }] },
      templateId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
      movements: { type: 'array', maxItems: MAX_MOVEMENTS, items: { type: 'integer', minimum: 1, maximum: 9_999_999 } } },
    } } } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => ({ acts: await service.saveActs(lawContext(request).session, request.body.acts) }));
  app.get<{ Params: { cnj: string } }>('/processes/:cnj/sector-moves', { schema: { params: cnjParams }, config: { permission: 'process.read' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await findProcess(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return { moves: await service.history(session.tenant, process.id) };
  });
  app.post<{ Params: { cnj: string }; Body: { sectorId: string } }>('/processes/:cnj/sector', {
    schema: { params: cnjParams, body: { type: 'object', additionalProperties: false, required: ['sectorId'], properties: { sectorId: { type: 'string', minLength: 1, maxLength: 64 } } } },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await findProcess(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return service.move(session, process.id, request.body.sectorId);
  });
}
