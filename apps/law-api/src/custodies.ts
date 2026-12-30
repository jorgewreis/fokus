import { processMatter } from './process-class.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { ControlReviewChangedError } from './control-lists.js';
import { lawCustodyEndSchema, lawCustodyInputSchema, lawCustodyUpdateSchema, lawPersonCustodiesSchema, type LawCustody, type LawCustodyEnd, type LawCustodyEndReason,
  type LawCustodyInput, type LawCustodyType, type LawCustodyUpdate, type LawLegalPriorityCode, type LawPersonCustodies } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { recordAudit } from './audit-log.js';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { formatCnjNumber } from './processes.js';
import { recountProcessDeadlines, unitToday } from './unit-calendar.js';

/**
 * Situação prisional do réu (Jorge, 26/12/2026). São dois níveis: o status "réu preso" é da pessoa e existe enquanto houver ao menos uma
 * prisão ativa; em cada processo ela está presa ou solta. A prioridade do processo resulta dos dois: presa por ele marca "Réu preso";
 * solta nele e presa por outro marca "Preso em outro processo". As duas são postas, bloqueadas e retiradas pelo sistema.
 */
export class CustodyLinkNotFoundError extends Error {}
export class CustodyNotFoundError extends Error {}
/** Prisão nova só em processo criminal. A já registrada continua podendo ser encerrada. */
export class CustodyCivilProcessError extends Error {}
export class CustodyAlreadyActiveError extends Error {}
export class CustodyDateError extends Error {}
export class CustodyExternalDataError extends Error {}
/** Só pessoa física pode estar presa. */
export class CustodyPersonNatureError extends Error {}

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
export type CustodyTenant = { organizationId: string; unitId: string };
export const CUSTODY_PRIORITIES = ['detained_defendant', 'detained_elsewhere'] as const satisfies readonly LawLegalPriorityCode[];

/**
 * Prioridades que a situação dos réus impõe ao processo. `lock` lê a versão mais recente e a segura até o fim da transação,
 * para que duas mudanças simultâneas não deixem a marca errada.
 */
export async function custodyPriorities(db: Queryable, tenant: CustodyTenant, processId: string, lock = false): Promise<LawLegalPriorityCode[]> {
  const [rows] = await db.execute<Array<RowDataPacket & { personId: string; here: number }>>(`
    SELECT l.person_id AS personId, COALESCE(c.process_id = l.process_id, 0) AS here
    FROM law_process_people AS l
    JOIN law_person_custodies AS c ON c.organization_id = l.organization_id AND c.unit_id = l.unit_id AND c.person_id = l.person_id AND c.ended_on IS NULL
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.role_code = 'defendant'${lock ? ' FOR SHARE' : ''}`,
  [tenant.organizationId, tenant.unitId, processId]);
  const here = new Set(rows.filter((row) => Number(row.here) === 1).map((row) => row.personId));
  const elsewhere = rows.some((row) => !here.has(row.personId));
  return [...(here.size > 0 ? ['detained_defendant' as const] : []), ...(elsewhere ? ['detained_elsewhere' as const] : [])];
}

/** Põe e tira as duas marcas conforme a situação atual. A marca posta à mão só passa a ser do sistema quando a prisão a confirma. */
export async function reconcileCustodyPriorities(connection: PoolConnection, session: LawSession, processIds: readonly string[]): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  // Sempre na mesma ordem, para duas mudanças de réus diferentes não se travarem.
  for (const processId of [...new Set(processIds)].sort()) {
    const key = [organizationId, unitId, processId];
    await connection.execute('SELECT process_id FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ? FOR UPDATE', key);
    // A prioridade de réu preso é do processo criminal: no cível, o réu que está preso em outro processo não a marca.
    const due = await processMatter(connection, session.tenant, processId) === 'civil' ? [] : await custodyPriorities(connection, session.tenant, processId, true);
    for (const code of CUSTODY_PRIORITIES) {
      const applies = due.includes(code);
      const [result] = await connection.execute(applies
        ? `INSERT INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code, from_custody) VALUES (?, ?, ?, ?, TRUE)
            ON DUPLICATE KEY UPDATE from_custody = TRUE`
        : `DELETE FROM law_process_legal_priorities WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND priority_code = ? AND from_custody = TRUE`,
      [...key, code]);
      if ((result as { affectedRows: number }).affectedRows === 1) {
        await recordAudit(connection, session, { action: applies ? 'process.priority_applied' : 'process.priority_removed', resourceType: 'process', resourceId: processId, data: { code } });
      }
    }
  }
}

/** Processos em que a pessoa é ré: os que mudam quando ela é presa ou solta. */
export async function defendantProcesses(connection: Pool | PoolConnection, tenant: CustodyTenant, personId: string): Promise<string[]> {
  const [rows] = await connection.execute<Array<RowDataPacket & { processId: string }>>(`SELECT process_id AS processId FROM law_process_people
    WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND role_code = 'defendant' FOR SHARE`, [tenant.organizationId, tenant.unitId, personId]);
  return rows.map((row) => row.processId);
}

/** Das pessoas dadas, as que têm o status "réu preso". */
export async function detainedPeople(db: Queryable, tenant: CustodyTenant, personIds: readonly string[]): Promise<Set<string>> {
  if (personIds.length === 0) return new Set();
  const [rows] = await db.execute<Array<RowDataPacket & { personId: string }>>(`SELECT DISTINCT person_id AS personId FROM law_person_custodies
    WHERE organization_id = ? AND unit_id = ? AND ended_on IS NULL AND person_id IN (${personIds.map(() => '?').join(', ')})`,
  [tenant.organizationId, tenant.unitId, ...personIds]);
  return new Set(rows.map((row) => row.personId));
}

/** Há prisão ativa da pessoa por este processo: o vínculo e o papel de réu não podem sair antes de ela ser encerrada. */
export async function detainedByProcess(connection: PoolConnection, tenant: CustodyTenant, processId: string, personId: string): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_person_custodies
    WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND process_id = ? AND ended_on IS NULL LIMIT 1 FOR SHARE`,
  [tenant.organizationId, tenant.unitId, personId, processId]);
  return rows.length > 0;
}

/** Trava a pessoa até o fim da transação: prisão, vínculo e papel dela mudam um de cada vez. */
export async function lockPerson(connection: PoolConnection, tenant: CustodyTenant, personId: string): Promise<void> {
  await connection.execute('SELECT person_id FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ? FOR UPDATE',
    [tenant.organizationId, tenant.unitId, personId]);
}

type CustodyRow = RowDataPacket & {
  id: string; processId: string | null; cnjDigits: string | null; readable: number | null; type: LawCustodyType; startedOn: string; reviewBaseOn: string;
  facility: string | null; externalProcess: string | null; externalCourt: string | null; checkedOn: string | null; endedOn: string | null; endReason: LawCustodyEndReason | null;
};
const day = (column: string) => `DATE_FORMAT(c.${column}, '%Y-%m-%d')`;
const clean = (value: string | null | undefined) => value?.trim().replace(/\s+/g, ' ') || null;

export class CustodyService {
  constructor(private readonly pool: Pool) {}

  /** As prisões do réu que o perfil pode ver. A de um processo que ele não abre aparece só como existente. */
  async read(session: LawSession, role: LawRole, processId: string, personId: string): Promise<LawPersonCustodies> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const [links] = await this.pool.execute<Array<RowDataPacket & { fullName: string }>>(`SELECT p.full_name AS fullName FROM law_process_people AS l
      JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.person_id = ? AND l.role_code = 'defendant'`, [...scope, processId, personId]);
    if (!links[0]) throw new CustodyLinkNotFoundError();
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<CustodyRow[]>(`SELECT c.custody_id AS id, c.process_id AS processId, p.cnj_digits AS cnjDigits, ${visibility.sql} AS readable,
        c.custody_type AS type, ${day('started_on')} AS startedOn, ${day('review_base_on')} AS reviewBaseOn, c.facility, c.external_process AS externalProcess,
        c.external_court AS externalCourt, ${day('checked_on')} AS checkedOn, ${day('ended_on')} AS endedOn, c.end_reason AS endReason
      FROM law_person_custodies AS c
      LEFT JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND c.person_id = ? ORDER BY c.ended_on IS NOT NULL, c.started_on DESC, c.custody_id`,
    [...visibility.values, ...scope, personId]);
    const shown = rows.filter((row) => row.processId === null || row.processId === processId || Number(row.readable) === 1);
    return {
      personId, fullName: links[0].fullName, detained: rows.some((row) => !row.endedOn),
      situation: rows.some((row) => !row.endedOn && row.processId === processId) ? 'detained' : 'released',
      custodies: shown.map((row): LawCustody => ({
        id: row.id, origin: row.processId === null ? 'external' : row.processId === processId ? 'process' : 'other_process',
        cnj: row.cnjDigits ? formatCnjNumber(row.cnjDigits) : null, type: row.type, startedOn: row.startedOn, reviewBaseOn: row.reviewBaseOn, facility: row.facility,
        externalProcess: row.externalProcess, externalCourt: row.externalCourt, checkedOn: row.checkedOn, endedOn: row.endedOn, endReason: row.endReason,
      })),
      restrictedActive: rows.some((row) => !row.endedOn && !shown.includes(row)),
    };
  }

  async create(session: LawSession, processId: string, personId: string, input: LawCustodyInput): Promise<void> {
    const external = input.origin === 'external';
    const court = clean(input.externalCourt);
    if (external ? !court : Boolean(court || clean(input.externalProcess))) throw new CustodyExternalDataError();
    const reviewBaseOn = input.reviewBaseOn ?? input.startedOn;
    await this.change(session, processId, personId, async (connection, today) => {
      if (await processMatter(connection, session.tenant, processId) === 'civil') throw new CustodyCivilProcessError();
      this.assertDates(today, input.startedOn, reviewBaseOn);
      const id = randomUUID();
      try {
        await connection.execute(`INSERT INTO law_person_custodies (organization_id, unit_id, custody_id, person_id, process_id, external_process, external_court,
            custody_type, facility, started_on, review_base_on, checked_on, created_by_issuer, created_by_subject)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [session.tenant.organizationId, session.tenant.unitId, id, personId, external ? null : processId, external ? clean(input.externalProcess) : null, court,
          input.type, clean(input.facility), input.startedOn, reviewBaseOn, external ? today : null, session.issuer, session.subject]);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new CustodyAlreadyActiveError();
        throw error;
      }
      return { action: 'process.custody.created', data: { custodyId: id, personId, origin: input.origin, type: input.type } };
    });
  }

  /** Corrige os dados de uma prisão ativa. A de outro processo da unidade só se altera por ele. */
  async update(session: LawSession, processId: string, personId: string, custodyId: string, input: LawCustodyUpdate): Promise<void> {
    await this.change(session, processId, personId, async (connection, today) => {
      const row = await this.active(connection, session, processId, personId, custodyId);
      const external = row.processId === null;
      if (!external && (input.externalCourt !== undefined || input.externalProcess !== undefined || input.checkedOn !== undefined)) throw new CustodyExternalDataError();
      const startedOn = input.startedOn ?? row.startedOn;
      const reviewBaseOn = input.reviewBaseOn ?? (row.reviewBaseOn < startedOn || row.reviewBaseOn === row.startedOn ? startedOn : row.reviewBaseOn);
      this.assertDates(today, startedOn, reviewBaseOn);
      const checkedOn = input.checkedOn ?? row.checkedOn;
      if (checkedOn && checkedOn > today) throw new CustodyDateError();
      const next = {
        type: input.type ?? row.type, startedOn, reviewBaseOn, facility: input.facility === undefined ? row.facility : clean(input.facility),
        externalProcess: input.externalProcess === undefined ? row.externalProcess : clean(input.externalProcess), externalCourt: clean(input.externalCourt) ?? row.externalCourt, checkedOn,
      };
      await connection.execute(`UPDATE law_person_custodies SET custody_type = ?, started_on = ?, review_base_on = ?, facility = ?, external_process = ?, external_court = ?, checked_on = ?
        WHERE organization_id = ? AND unit_id = ? AND custody_id = ?`,
      [next.type, next.startedOn, next.reviewBaseOn, next.facility, next.externalProcess, next.externalCourt, next.checkedOn, session.tenant.organizationId, session.tenant.unitId, custodyId]);
      const changed = (Object.keys(next) as Array<keyof typeof next>).filter((field) => next[field] !== row[field]);
      return { action: 'process.custody.updated', data: { custodyId, personId, changed } };
    });
  }

  async end(session: LawSession, processId: string, personId: string, custodyId: string, input: LawCustodyEnd): Promise<void> {
    await this.change(session, processId, personId, async (connection, today) => {
      const row = await this.active(connection, session, processId, personId, custodyId);
      if (input.endedOn < row.startedOn || input.endedOn > today) throw new CustodyDateError();
      await connection.execute('UPDATE law_person_custodies SET ended_on = ?, end_reason = ? WHERE organization_id = ? AND unit_id = ? AND custody_id = ?',
        [input.endedOn, input.reason, session.tenant.organizationId, session.tenant.unitId, custodyId]);
      return { action: 'process.custody.ended', data: { custodyId, personId, reason: input.reason } };
    });
  }

  private assertDates(today: string, startedOn: string, reviewBaseOn: string): void {
    if (startedOn > today || reviewBaseOn > today || reviewBaseOn < startedOn) throw new CustodyDateError();
  }

  private async active(connection: PoolConnection, session: LawSession, processId: string, personId: string, custodyId: string): Promise<CustodyRow> {
    const [rows] = await connection.execute<CustodyRow[]>(`SELECT c.custody_id AS id, c.process_id AS processId, c.custody_type AS type, ${day('started_on')} AS startedOn,
        ${day('review_base_on')} AS reviewBaseOn, c.facility, c.external_process AS externalProcess, c.external_court AS externalCourt, ${day('checked_on')} AS checkedOn
      FROM law_person_custodies AS c WHERE c.organization_id = ? AND c.unit_id = ? AND c.custody_id = ? AND c.person_id = ? AND c.ended_on IS NULL FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, custodyId, personId]);
    if (!rows[0] || (rows[0].processId !== null && rows[0].processId !== processId)) throw new CustodyNotFoundError();
    return rows[0];
  }

  /** Decisão da revisão periódica, na transação da tarefa que a cumpre: mantida, conta de novo a partir dela; senão, a prisão termina. */
  async decide(connection: PoolConnection, session: LawSession, processId: string, personId: string, custodyId: string, today: string, decision: LawCustodyEnd | { reviewBaseOn: string }, reviewedBaseOn: string): Promise<void> {
    await this.apply(connection, session, processId, personId, async () => {
      const row = await this.active(connection, session, processId, personId, custodyId);
      if (row.reviewBaseOn !== reviewedBaseOn) throw new ControlReviewChangedError();
      const scope = [session.tenant.organizationId, session.tenant.unitId, custodyId];
      if ('reason' in decision) {
        if (decision.endedOn < row.startedOn || decision.endedOn > today) throw new CustodyDateError();
        await connection.execute('UPDATE law_person_custodies SET ended_on = ?, end_reason = ? WHERE organization_id = ? AND unit_id = ? AND custody_id = ?', [decision.endedOn, decision.reason, ...scope]);
        return { action: 'process.custody.ended', data: { custodyId, personId, reason: decision.reason } };
      }
      if (decision.reviewBaseOn <= row.reviewBaseOn || decision.reviewBaseOn > today) throw new CustodyDateError();
      await connection.execute('UPDATE law_person_custodies SET review_base_on = ? WHERE organization_id = ? AND unit_id = ? AND custody_id = ?', [decision.reviewBaseOn, ...scope]);
      return { action: 'process.custody.updated', data: { custodyId, personId, changed: ['reviewBaseOn'] } };
    });
  }

  /** Pessoa travada, vínculo de réu conferido, a mudança, as prioridades de todos os processos dela e a auditoria, juntos. */
  private async apply(connection: PoolConnection, session: LawSession, processId: string, personId: string, work: () => Promise<{ action: string; data: Record<string, unknown> }>): Promise<void> {
    await lockPerson(connection, session.tenant, personId);
    const [links] = await connection.execute<Array<RowDataPacket & { nature: string }>>(`SELECT p.person_nature AS nature FROM law_process_people AS l
      JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.person_id = ? AND l.role_code = 'defendant' FOR SHARE`, [session.tenant.organizationId, session.tenant.unitId, processId, personId]);
    if (!links[0]) throw new CustodyLinkNotFoundError();
    if (links[0].nature !== 'natural') throw new CustodyPersonNatureError();
    const event = await work();
    await reconcileCustodyPriorities(connection, session, await defendantProcesses(connection, session.tenant, personId));
    await recordAudit(connection, session, { action: event.action, resourceType: 'process', resourceId: processId, data: event.data });
  }

  private async change(session: LawSession, processId: string, personId: string,
    work: (connection: PoolConnection, today: string) => Promise<{ action: string; data: Record<string, unknown> }>): Promise<void> {
    const today = await unitToday(this.pool, session.tenant);
    await retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        await this.apply(connection, session, processId, personId, () => work(connection, today));
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    });
    // A prisão faz o prazo correr no recesso; a soltura volta a suspendê-lo (CPP, art. 798-A, I).
    await recountProcessDeadlines(this.pool, session.tenant, await defendantProcesses(this.pool, session.tenant, personId).catch(() => []));
  }
}

export const custodyErrors: readonly DomainErrorMapping[] = [
  [CustodyLinkNotFoundError, 404, 'defendant_not_found'],
  [CustodyNotFoundError, 404, 'custody_not_found'],
  [CustodyCivilProcessError, 422, 'custody_not_offered'],
  [CustodyAlreadyActiveError, 409, 'custody_already_active'],
  [CustodyDateError, 422, 'invalid_custody_date'],
  [CustodyExternalDataError, 422, 'invalid_custody_origin'],
  [CustodyPersonNatureError, 422, 'custody_requires_natural_person'],
];

type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;
const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
const params = { type: 'object', additionalProperties: false, required: ['cnj', 'personId'], properties: { cnj: text(25), personId: text(64) } } as const;
const custodyParams = { ...params, required: ['cnj', 'personId', 'custodyId'], properties: { ...params.properties, custodyId: text(64) } } as const;
type Params = { cnj: string; personId: string };

export function registerCustodyRoutes(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean, service = new CustodyService(pool)): void {
  registerDomainErrors(app, custodyErrors);
  const base = '/processes/:cnj/people/:personId/custodies';
  const write = { permission: ['process.create', 'person.read'] } as const;
  const response = { 200: lawPersonCustodiesSchema };
  const run = async (request: Parameters<typeof lawContext>[0], input: Params, work: (session: LawSession, processId: string) => Promise<void>) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(input.cnj)) return { status: 422, body: { error: 'invalid_cnj' } };
    const process = await find(session, authorization.role, input.cnj);
    if (!process) return { status: 404, body: { error: 'process_not_found' } };
    await work(session, process.id);
    return { status: 200, body: await service.read(session, authorization.role, process.id, input.personId) };
  };

  app.get<{ Params: Params }>(base, { schema: { params, response }, config: { permission: ['process.read', 'person.read'] } }, async (request, reply) => {
    const { status, body } = await run(request, request.params, async () => undefined);
    return reply.code(status).send(body);
  });
  app.post<{ Params: Params; Body: LawCustodyInput }>(base, { schema: { params, body: lawCustodyInputSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params, (session, id) => service.create(session, id, request.params.personId, request.body));
    return reply.code(status).send(body);
  });
  app.patch<{ Params: Params & { custodyId: string }; Body: LawCustodyUpdate }>(`${base}/:custodyId`, { schema: { params: custodyParams, body: lawCustodyUpdateSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params, (session, id) => service.update(session, id, request.params.personId, request.params.custodyId, request.body));
    return reply.code(status).send(body);
  });
  app.post<{ Params: Params & { custodyId: string }; Body: LawCustodyEnd }>(`${base}/:custodyId/end`, { schema: { params: custodyParams, body: lawCustodyEndSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params, (session, id) => service.end(session, id, request.params.personId, request.params.custodyId, request.body));
    return reply.code(status).send(body);
  });
}
