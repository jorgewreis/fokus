import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import { lawShortName, type LawDocumentNumberList, type LawDocumentNumberPreview, type LawTaskDocument } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { calendarDayOf } from './unit-calendar.js';
import { unitTimeZones } from './unit-time-zone.js';

/**
 * Numeração por setor (Jorge, 23/12/2026). O servidor numera pelo setor dele, que é um só; a chefia, a magistrada e a administração escolhem.
 * O número sai na mesma transação da conclusão: se ela falhar, a contagem não anda. Depois de emitido, nunca é reaproveitado.
 */
type Database = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
export class NumberSectorRequiredError extends Error {}
export class NumberSectorMissingError extends Error {}
export class NumberSectorNotFoundError extends Error {}
export class DocumentTypeNotFoundError extends Error {}
export class DocumentTypeInvalidError extends Error {}
export class DocumentTypeNameTakenError extends Error {}
/** A contagem já começou: o ponto de partida não muda mais. */
export class NumberingStartedError extends Error {}

const choosesSector = (role: LawRole): boolean => role !== 'server';
type Sector = { id: string; name: string };

async function activeSectors(db: Database, scope: readonly string[]): Promise<Sector[]> {
  const [rows] = await db.execute<Array<RowDataPacket & Sector>>(`SELECT sector_id AS id, name FROM law_sectors
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' ORDER BY name`, [...scope]);
  return rows.map(({ id, name }) => ({ id, name }));
}

/** Setor ativo em que a pessoa atua, como responsável, suplente ou na fila. */
async function sectorOf(db: Database, scope: readonly string[], subject: string): Promise<Sector | null> {
  const [rows] = await db.execute<Array<RowDataPacket & Sector>>(`SELECT s.sector_id AS id, s.name FROM law_sectors AS s
    WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND s.status = 'active' AND (s.responsible_subject = ? OR s.deputy_subject = ?
      OR EXISTS (SELECT 1 FROM law_sector_queue AS q WHERE q.organization_id = s.organization_id AND q.unit_id = s.unit_id AND q.space_id = s.space_id
        AND q.sector_id = s.sector_id AND q.subject = ?)) ORDER BY s.name LIMIT 1`, [...scope, subject, subject, subject]);
  return rows[0] ? { id: rows[0].id, name: rows[0].name } : null;
}

/** O tipo que a tarefa numera, pela versão do modelo de tarefa que ela segue, e o número que ela já tem. */
async function numberingOf(db: Database, scope: readonly string[], taskId: string) {
  const [rows] = await db.execute<Array<RowDataPacket & { typeId: string; typeName: string; expeditionId: string | null; assignee: string | null; sectorId: string | null; number: number | null; year: number | null }>>(`SELECT
      t.type_id AS typeId, t.name AS typeName, wi.parent_item_id AS expeditionId, wi.assignee_subject AS assignee, v.performer_sector_id AS sectorId, n.number, n.year
    FROM law_work_items AS wi
    JOIN law_task_model_tracking AS tr ON tr.organization_id = wi.organization_id AND tr.unit_id = wi.unit_id AND tr.space_id = wi.space_id AND tr.task_id = wi.work_item_id
    JOIN law_task_model_versions AS v ON v.organization_id = tr.organization_id AND v.unit_id = tr.unit_id AND v.space_id = tr.space_id AND v.model_id = tr.model_id
      AND v.version_number = tr.model_version_number
    JOIN law_document_types AS t ON t.organization_id = v.organization_id AND t.unit_id = v.unit_id AND t.space_id = v.space_id AND t.type_id = v.number_type_id
    LEFT JOIN law_document_numbers AS n ON n.organization_id = wi.organization_id AND n.unit_id = wi.unit_id AND n.space_id = wi.space_id AND n.task_id = wi.work_item_id
    WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? LIMIT 1`, [...scope, taskId]);
  return rows[0] ?? null;
}

/** Das tarefas dadas, as que ao serem concluídas geram número e ainda não têm um, com o nome do tipo de documento. */
export async function pendingNumbers(db: Database, session: LawSession, taskIds: readonly string[]): Promise<Map<string, string>> {
  if (!taskIds.length) return new Map();
  const [rows] = await db.execute<Array<RowDataPacket & { taskId: string; type: string }>>(`SELECT tr.task_id AS taskId, t.name AS type FROM law_task_model_tracking AS tr
    JOIN law_task_model_versions AS v ON v.organization_id = tr.organization_id AND v.unit_id = tr.unit_id AND v.space_id = tr.space_id AND v.model_id = tr.model_id
      AND v.version_number = tr.model_version_number
    JOIN law_document_types AS t ON t.organization_id = v.organization_id AND t.unit_id = v.unit_id AND t.space_id = v.space_id AND t.type_id = v.number_type_id
    WHERE tr.organization_id = ? AND tr.unit_id = ? AND tr.task_id IN (${taskIds.map(() => '?').join(', ')}) AND NOT EXISTS (SELECT 1 FROM law_document_numbers AS n
      WHERE n.organization_id = tr.organization_id AND n.unit_id = tr.unit_id AND n.space_id = tr.space_id AND n.task_id = tr.task_id)`,
  [session.tenant.organizationId, session.tenant.unitId, ...taskIds]);
  return new Map(rows.map((row) => [row.taskId, row.type]));
}

type Issued = Omit<LawTaskDocument, 'own'>;
/** O id do item é único por espaço, não na unidade: a chave leva os dois. */
export const itemKey = (spaceId: string, id: string): string => `${spaceId}/${id}`;
/** O número que cada tarefa dada gerou. */
export async function issuedNumbers(db: Database, session: LawSession, tasks: readonly { spaceId: string; id: string }[]): Promise<Map<string, Issued>> {
  if (!tasks.length) return new Map();
  const [rows] = await db.execute<Array<RowDataPacket & { spaceId: string; taskId: string; type: string; number: number; year: number; status: string }>>(`SELECT n.space_id AS spaceId, n.task_id AS taskId,
      t.name AS type, n.number, n.year, n.status
    FROM law_document_numbers AS n JOIN law_document_types AS t ON t.organization_id = n.organization_id AND t.unit_id = n.unit_id AND t.space_id = n.space_id AND t.type_id = n.type_id
    WHERE n.organization_id = ? AND n.unit_id = ? AND (n.space_id, n.task_id) IN (${tasks.map(() => '(?, ?)').join(', ')})`,
  [session.tenant.organizationId, session.tenant.unitId, ...tasks.flatMap(({ spaceId, id }) => [spaceId, id])]);
  return new Map(rows.map((row) => [itemKey(row.spaceId, row.taskId), { type: row.type, number: `${row.number}/${row.year}`, cancelled: row.status === 'cancelled' }]));
}

/** O documento numerado de cada expedição dada: o último número emitido nela, ou o informado no cadastro. */
export async function expeditionDocuments(db: Database, session: LawSession, expeditions: readonly { spaceId: string; id: string }[]): Promise<Map<string, Issued>> {
  if (!expeditions.length) return new Map();
  const [rows] = await db.execute<Array<RowDataPacket & { spaceId: string; expeditionId: string; type: string; number: string; cancelled: number }>>(`SELECT doc.space_id AS spaceId, doc.expedition_id AS expeditionId,
      doc.document_type AS type, doc.document_number AS number, EXISTS (SELECT 1 FROM law_document_numbers AS n WHERE n.organization_id = doc.organization_id AND n.unit_id = doc.unit_id
        AND n.space_id = doc.space_id AND n.expedition_id = doc.expedition_id AND n.status = 'cancelled') AS cancelled
    FROM law_expedition_documents AS doc WHERE doc.organization_id = ? AND doc.unit_id = ? AND doc.document_number IS NOT NULL
      AND (doc.space_id, doc.expedition_id) IN (${expeditions.map(() => '(?, ?)').join(', ')})`, [session.tenant.organizationId, session.tenant.unitId, ...expeditions.flatMap(({ spaceId, id }) => [spaceId, id])]);
  return new Map(rows.map((row) => [itemKey(row.spaceId, row.expeditionId), { type: row.type, number: row.number, cancelled: Boolean(Number(row.cancelled)) }]));
}

/** Emite o número da tarefa que está sendo concluída, quando o modelo dela pede. Tarefa reaberta e concluída de novo fica com o mesmo. */
export async function issueNumber(connection: PoolConnection, pool: Pool, session: LawSession, role: LawRole, spaceId: string, taskId: string, sectorId?: string): Promise<void> {
  const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
  const target = await numberingOf(connection, scope, taskId);
  if (!target || target.number !== null) return;
  const sectors = await activeSectors(connection, scope);
  let sector: Sector | null | undefined;
  if (choosesSector(role)) {
    sector = sectorId ? sectors.find((item) => item.id === sectorId) : sectors.length === 1 ? sectors[0] : undefined;
    if (!sector) throw sectorId ? new NumberSectorNotFoundError() : new NumberSectorRequiredError();
  } else {
    sector = await sectorOf(connection, scope, session.subject);
    if (!sector) throw new NumberSectorMissingError();
  }
  const year = Number(calendarDayOf(new Date(), await unitTimeZones(pool).zoneOf(session.tenant, connection)).slice(0, 4));
  const key = [...scope, target.typeId, sector.id, year];
  // A linha da contagem fica travada até o fim da transação: duas conclusões ao mesmo tempo recebem números seguidos.
  await connection.execute(`INSERT INTO law_document_counters (organization_id, unit_id, space_id, type_id, sector_id, year, last_number)
    VALUES (?, ?, ?, ?, ?, ?, 1) ON DUPLICATE KEY UPDATE last_number = last_number + 1`, key);
  const [counters] = await connection.execute<Array<RowDataPacket & { number: number }>>(`SELECT last_number AS number FROM law_document_counters
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND type_id = ? AND sector_id = ? AND year = ? FOR UPDATE`, key);
  const number = Number(counters[0]!.number);
  await connection.execute(`INSERT INTO law_document_numbers (organization_id, unit_id, space_id, type_id, sector_id, year, number, task_id, expedition_id, issued_by_issuer, issued_by_subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...key, number, taskId, target.expeditionId, session.issuer, session.subject]);
  // O documento da expedição mostra o último número emitido nela.
  if (target.expeditionId) await connection.execute(`INSERT INTO law_expedition_documents (organization_id, unit_id, space_id, expedition_id, document_type, document_number, origin_sector)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE document_type = VALUES(document_type), document_number = VALUES(document_number), origin_sector = VALUES(origin_sector)`,
  [...scope, target.expeditionId, target.typeName, `${number}/${year}`, sector.name]);
  await recordAudit(connection, session, { action: 'work.document_number.issued', resourceType: 'work_item', resourceId: taskId,
    data: { type: target.typeName, number, year, sector: sector.name, expeditionId: target.expeditionId } });
}

/** A expedição cancelada mantém os números que gerou, marcados como cancelados. */
export async function cancelNumbers(connection: PoolConnection, session: LawSession, spaceId: string, expeditionId: string): Promise<void> {
  await connection.execute(`UPDATE law_document_numbers SET status = 'cancelled' WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, expeditionId]);
}

const validName = (name: string): boolean => name.length >= 1 && name.length <= 80 && name === name.trim().replace(/\s+/g, ' ');

export class DocumentNumberService {
  constructor(private readonly pool: Pool) {}

  /** Espaço criado depois da migração começa com o Ofício. */
  async types(session: LawSession, spaceId: string): Promise<Sector[]> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    await this.pool.execute(`INSERT IGNORE INTO law_document_types (organization_id, unit_id, space_id, type_id, name)
      SELECT s.organization_id, s.unit_id, s.space_id, ?, 'Ofício' FROM law_work_spaces AS s WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND s.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM law_document_types AS t WHERE t.organization_id = s.organization_id AND t.unit_id = s.unit_id AND t.space_id = s.space_id)`, [randomUUID(), ...scope]);
    const [rows] = await this.pool.execute<Array<RowDataPacket & Sector>>(`SELECT type_id AS id, name FROM law_document_types
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY created_at, name`, scope);
    return rows.map(({ id, name }) => ({ id, name }));
  }

  async list(session: LawSession, role: LawRole, spaceId: string, typeId: string | undefined, requestedYear: number | undefined): Promise<LawDocumentNumberList> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const types = await this.types(session, spaceId);
    const type = typeId ? types.find((item) => item.id === typeId) : types[0];
    if (!type) throw new DocumentTypeNotFoundError();
    const currentYear = Number(calendarDayOf(new Date(), await unitTimeZones(this.pool).zoneOf(session.tenant)).slice(0, 4));
    const year = requestedYear ?? currentYear;
    const [counters] = await this.pool.execute<Array<RowDataPacket & Sector & { status: string; last: number | null; issued: number }>>(`SELECT s.sector_id AS id, s.name, s.status, c.last_number AS last,
        EXISTS (SELECT 1 FROM law_document_numbers AS n WHERE n.organization_id = s.organization_id AND n.unit_id = s.unit_id AND n.space_id = s.space_id AND n.type_id = ?
          AND n.sector_id = s.sector_id AND n.year = ?) AS issued
      FROM law_sectors AS s LEFT JOIN law_document_counters AS c ON c.organization_id = s.organization_id AND c.unit_id = s.unit_id AND c.space_id = s.space_id AND c.sector_id = s.sector_id
        AND c.type_id = ? AND c.year = ?
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.space_id = ? AND (s.status = 'active' OR c.last_number IS NOT NULL) ORDER BY s.status, s.name`, [type.id, year, type.id, year, ...scope]);
    const [years] = await this.pool.execute<Array<RowDataPacket & { year: number }>>(`SELECT DISTINCT year FROM law_document_counters
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND type_id = ?`, [...scope, type.id]);
    // O processo que o perfil não pode ver não entrega nem o número: a numeração aparece, sem dizer de quem é.
    const visibility = processVisibilitySql('p', session, role);
    const [numbers] = await this.pool.execute<Array<RowDataPacket & { number: number; sector: string; cnj: string | null; expeditionId: string | null; issuedBy: string | null; issuedAt: Date; status: 'issued' | 'cancelled' }>>(`SELECT
        n.number, s.name AS sector, n.expedition_id AS expeditionId, a.display_name AS issuedBy, n.issued_at AS issuedAt, n.status, p.cnj_digits AS cnj
      FROM law_document_numbers AS n
      JOIN law_sectors AS s ON s.organization_id = n.organization_id AND s.unit_id = n.unit_id AND s.space_id = n.space_id AND s.sector_id = n.sector_id
      JOIN law_work_items AS wi ON wi.organization_id = n.organization_id AND wi.unit_id = n.unit_id AND wi.space_id = n.space_id AND wi.work_item_id = COALESCE(n.expedition_id, n.task_id)
      LEFT JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = wi.process_id AND ${visibility.sql}
      LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = n.organization_id AND a.unit_id = n.unit_id AND a.issuer = n.issued_by_issuer AND a.subject = n.issued_by_subject
      WHERE n.organization_id = ? AND n.unit_id = ? AND n.space_id = ? AND n.type_id = ? AND n.year = ? ORDER BY n.issued_at DESC, n.number DESC LIMIT 200`, [...visibility.values, ...scope, type.id, year]);
    return {
      types, typeId: type.id, year, years: [...new Set([currentYear, ...years.map((row) => Number(row.year))])].sort((one, other) => other - one),
      counters: counters.map((row) => ({ sectorId: row.id, sector: row.name, last: row.last === null ? 0 : Number(row.last), editable: !row.issued && row.status === 'active' && year === currentYear })),
      numbers: numbers.map((row) => ({ number: Number(row.number), sector: row.sector, cnj: row.cnj ? formatCnjNumber(row.cnj) : null, expeditionId: row.cnj ? row.expeditionId : null, issuedBy: row.issuedBy && lawShortName(row.issuedBy),
        issuedAt: new Date(row.issuedAt).toISOString(), status: row.status })),
    };
  }

  async createType(session: LawSession, spaceId: string, name: string): Promise<Sector> {
    if (!validName(name)) throw new DocumentTypeInvalidError();
    await this.types(session, spaceId);
    const id = randomUUID();
    try {
      await this.pool.execute('INSERT INTO law_document_types (organization_id, unit_id, space_id, type_id, name) VALUES (?, ?, ?, ?, ?)',
        [session.tenant.organizationId, session.tenant.unitId, spaceId, id, name]);
    } catch (error) {
      const { code } = error as { code?: string };
      if (code === 'ER_DUP_ENTRY') throw new DocumentTypeNameTakenError();
      if (code === 'ER_NO_REFERENCED_ROW_2') throw new DocumentTypeNotFoundError();
      throw error;
    }
    await recordAudit(this.pool, session, { action: 'work.document_type.created', resourceType: 'document_type', resourceId: id, data: { name } });
    return { id, name };
  }

  /** Último número já usado antes do sistema, enquanto o setor não emitiu nenhum no ano. */
  async start(session: LawSession, spaceId: string, typeId: string, sectorId: string, lastNumber: number): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const type = (await this.types(session, spaceId)).find((item) => item.id === typeId);
    if (!type) throw new DocumentTypeNotFoundError();
    const year = Number(calendarDayOf(new Date(), await unitTimeZones(this.pool).zoneOf(session.tenant)).slice(0, 4));
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const sector = (await activeSectors(connection, scope)).find((item) => item.id === sectorId);
      if (!sector) throw new NumberSectorNotFoundError();
      await connection.execute(`INSERT INTO law_document_counters (organization_id, unit_id, space_id, type_id, sector_id, year, last_number)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE last_number = last_number`, [...scope, typeId, sectorId, year, lastNumber]);
      // Com a contagem travada, nenhum número sai entre esta conferência e a gravação.
      const [issued] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_document_numbers WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND type_id = ?
        AND sector_id = ? AND year = ? LIMIT 1 FOR UPDATE`, [...scope, typeId, sectorId, year]);
      if (issued.length) throw new NumberingStartedError();
      await connection.execute(`UPDATE law_document_counters SET last_number = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND type_id = ? AND sector_id = ? AND year = ?`,
        [lastNumber, ...scope, typeId, sectorId, year]);
      await recordAudit(connection, session, { action: 'work.document_number.start_set', resourceType: 'document_type', resourceId: typeId, data: { type: type.name, sector: sector.name, year, lastNumber } });
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }

  /** O que a tela de concluir diz: o tipo e o setor, ou os setores para escolher, com a sugestão. Nulo: a tarefa não gera número. */
  async preview(session: LawSession, role: LawRole, spaceId: string, taskId: string): Promise<LawDocumentNumberPreview | null> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const target = await numberingOf(this.pool, scope, taskId);
    if (!target) return null;
    const visibility = processVisibilitySql('p', session, role);
    const [visible] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_items AS wi
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ? AND wi.work_item_id = ? AND ${visibility.sql} LIMIT 1`, [...scope, taskId, ...visibility.values]);
    if (!visible.length) return null;
    const base = { type: target.typeName, issued: target.number === null ? null : `${target.number}/${target.year}` };
    if (!choosesSector(role)) return { ...base, sector: await sectorOf(this.pool, scope, session.subject), choices: null };
    const choices = await activeSectors(this.pool, scope);
    const suggested = choices.find((sector) => sector.id === target.sectorId) ?? (target.assignee ? await sectorOf(this.pool, scope, target.assignee) : null);
    return { ...base, sector: suggested ?? choices[0] ?? null, choices };
  }
}

const id64 = { type: 'string', minLength: 1, maxLength: 64 } as const;
const spaceParams = { type: 'object', additionalProperties: false, required: ['spaceId'], properties: { spaceId: id64 } } as const;

export const documentNumberErrors: readonly DomainErrorMapping[] = [
  [NumberSectorRequiredError, 409, 'number_sector_required'],
  [NumberSectorMissingError, 409, 'number_sector_missing'],
  [NumberSectorNotFoundError, 404, 'sector_not_found'],
  [DocumentTypeNotFoundError, 404, 'document_type_not_found'],
  [DocumentTypeInvalidError, 422, 'invalid_document_type'],
  [DocumentTypeNameTakenError, 409, 'document_type_name_taken'],
  [NumberingStartedError, 409, 'numbering_started'],
];

export function registerDocumentNumberRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new DocumentNumberService(pool);
  registerDomainErrors(app, documentNumberErrors);
  app.get<{ Params: { spaceId: string }; Querystring: { type?: string; year?: number } }>('/workspaces/:spaceId/document-numbers', {
    schema: { params: spaceParams, querystring: { type: 'object', additionalProperties: false, properties: { type: { type: 'string', format: 'uuid' }, year: { type: 'integer', minimum: 2000, maximum: 2200 } } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.list(session, authorization.role, request.params.spaceId, request.query.type, request.query.year);
  });
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/document-types', { schema: { params: spaceParams }, config: { permission: 'work.catalog.manage' } },
    async (request) => service.types(lawContext(request).session, request.params.spaceId));
  app.post<{ Params: { spaceId: string }; Body: { name: string } }>('/workspaces/:spaceId/document-types', {
    schema: { params: spaceParams, body: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 80 } } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => reply.code(201).send(await service.createType(lawContext(request).session, request.params.spaceId, request.body.name)));
  app.put<{ Params: { spaceId: string; typeId: string }; Body: { sectorId: string; lastNumber: number } }>('/workspaces/:spaceId/document-types/:typeId/start', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'typeId'], properties: { spaceId: id64, typeId: { type: 'string', format: 'uuid' } } },
      body: { type: 'object', additionalProperties: false, required: ['sectorId', 'lastNumber'], properties: { sectorId: id64, lastNumber: { type: 'integer', minimum: 0, maximum: 1_000_000 } } } },
    config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.start(lawContext(request).session, request.params.spaceId, request.params.typeId, request.body.sectorId, request.body.lastNumber);
    return reply.code(204).send();
  });
  app.get<{ Params: { spaceId: string; workItemId: string } }>('/workspaces/:spaceId/work-items/:workItemId/number', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId', 'workItemId'], properties: { spaceId: id64, workItemId: id64 } } }, config: { permission: 'work.update' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { numbering: await service.preview(session, authorization.role, request.params.spaceId, request.params.workItemId) };
  });
}
