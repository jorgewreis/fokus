import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { lawChargeCreateSchema, lawChargeReviewSchema, lawChargeSuspensionCreateSchema, lawChargeUpdateSchema, lawChargeSuspensionInputSchema, lawPenalProvisionListSchema, lawProcessChargesSchema, type LawChargeCreate,
  type LawChargeInput, type LawChargeReview, type LawChargeSuspensionCreate, type LawChargeUpdate, type LawChargeSuspensionInput, type LawPenalProvisionList, type LawProcessCharges } from '@fokus/contracts';
import { readAlertLimits } from './alert-limits.js';
import { recordAudit } from './audit-log.js';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { CHARGE_COLUMNS, chargeView, loadCharges, type ChargeContext } from './charge-records.js';
import { lockPerson } from './custodies.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { findProvision, PENAL_LAWS, searchProvisions, viewProvision, type FindProvision } from './penal-catalog.js';
import { unitCatalog } from './penal-overrides.js';
import { lawContext } from './permission-gate.js';
import { idlesOf } from './processes.js';
import { likeContains } from './sql-like.js';
import { unitToday } from './unit-calendar.js';
import { acceptsNewCharge } from './unit-competences.js';

/** Imputações do réu, com a denúncia, a sentença e a prescrição (Jorge, 28/12/2026). */
export class ChargeDefendantNotFoundError extends Error {}
export class ChargeNotFoundError extends Error {}
export class ChargeSuspensionNotFoundError extends Error {}
/** Dado que não fecha com outro. `fields` diz à tela onde levar a pessoa. */
export class ChargeDataError extends Error { constructor(readonly fields: readonly string[]) { super('invalid_charge'); } }
export class ChargeReviewIncompleteError extends Error {}
/** Outra pessoa gravou depois que a tela foi lida: gravar por cima apagaria o que ela registrou. */
export class ChargeChangedError extends Error {}
/** A unidade não usa competência com prescrição, e o processo ainda não tem imputação. */
export class ChargeCompetenceError extends Error {}

const clean = (value: string | null) => value?.trim().replace(/\s+/g, ' ') || null;

/** Dado normalizado e coerente, ou o erro com os campos a rever. As datas seguem a ordem do processo. */
export function checkedCharge(input: LawChargeInput, today: string, find: FindProvision = findProvision): LawChargeInput {
  const provision = find(input.provisionCode);
  // Com dispositivo do catálogo, nome e artigo vêm dele, e não do que ficou digitado antes.
  const charge: LawChargeInput = { ...input, crime: provision ? null : clean(input.crime), device: provision ? null : clean(input.device) };
  const wrong = new Set<string>();
  const need = (field: keyof LawChargeInput, valid: boolean) => { if (!valid) wrong.add(field); };
  if (input.provisionCode !== null) need('provisionCode', provision !== null);
  else { need('crime', charge.crime !== null); need('device', charge.device !== null); }
  for (const field of ['factOn', 'termOn', 'receivedOn', 'pronouncedOn', 'pronouncementConfirmedOn', 'sentenceOn', 'sentencePublishedOn', 'appealDecisionOn', 'finalForProsecutionOn', 'finalOn'] as const) {
    need(field, charge[field] === null || charge[field]! <= today);
  }
  // Cada data vem no mesmo dia ou depois das que a antecedem no processo.
  const after = (field: keyof LawChargeInput, ...earlier: Array<keyof LawChargeInput>) => {
    const value = charge[field] as string | null;
    need(field, value === null || earlier.every((other) => charge[other] === null || (charge[other] as string) <= value));
  };
  after('termOn', 'factOn'); after('receivedOn', 'factOn'); after('pronouncedOn', 'factOn', 'receivedOn'); after('pronouncementConfirmedOn', 'receivedOn', 'pronouncedOn');
  after('sentenceOn', 'factOn', 'receivedOn', 'pronouncedOn'); after('sentencePublishedOn', 'receivedOn', 'sentenceOn'); after('finalForProsecutionOn', 'sentenceOn'); after('appealDecisionOn', 'sentenceOn', 'sentencePublishedOn'); after('finalOn', 'sentenceOn', 'appealDecisionOn', 'finalForProsecutionOn');
  after('expectedSentenceOn', 'factOn', 'receivedOn');
  need('termReason', (charge.termOn === null) === (charge.termReason === null));
  need('sentenceOn', charge.sentenceKind === null || charge.sentenceOn !== null);
  need('sentenceKind', charge.sentenceKind !== null || (charge.sentenceOn === null && charge.sentencePublishedOn === null && charge.appealDecisionOn === null && charge.finalOn === null));
  // Pena, regime, multa e trânsito só para a acusação existem apenas na condenação, da sentença ou do acórdão.
  const convicted = charge.sentenceKind === 'conviction' || charge.appealDecisionOn !== null;
  for (const field of ['appliedDays', 'regime', 'fineDays', 'finalForProsecutionOn'] as const) need(field, charge[field] === null || convicted);
  need('fineOnly', !charge.fineOnly || (convicted && charge.appliedDays === null));
  const { fineNumerator, fineDenominator } = charge;
  need('fineNumerator', (fineNumerator === null) === (fineDenominator === null) && (fineNumerator === null || charge.fineDays !== null)
    && (fineNumerator === null || fineDenominator === null || (fineNumerator * 30 >= fineDenominator && fineNumerator <= 5 * fineDenominator)));
  if (wrong.size > 0) throw new ChargeDataError([...wrong]);
  return charge;
}

type Change = { action: string; data: Record<string, unknown>; before?: Record<string, unknown>; after?: Record<string, unknown> };
const shownSuspension = ({ startedOn, endedOn, reason }: LawChargeSuspensionInput) => ({ startedOn, endedOn, cause: reason });
const COLUMNS = CHARGE_COLUMNS.map(([, column]) => column).join(', ');
const ASSIGNMENTS = CHARGE_COLUMNS.map(([, column]) => `${column} = ?`).join(', ');
const values = (charge: LawChargeInput) => CHARGE_COLUMNS.map(([field]) => charge[field] as string | number | boolean | null);

export class ChargeService {
  constructor(private readonly pool: Pool) {}

  private async context(session: LawSession, processId: string): Promise<ChargeContext> {
    const [today, limits, idles, { find }] = await Promise.all([unitToday(this.pool, session.tenant), readAlertLimits(this.pool, session.tenant), idlesOf(this.pool, session.tenant, [processId]),
      unitCatalog(this.pool, session.tenant)]);
    return { today, limits, idle: idles.get(processId) ?? null, find };
  }

  /** Todos os réus vinculados, com ou sem imputação, e os que já saíram mas ainda têm registro no processo. */
  async read(session: LawSession, processId: string): Promise<LawProcessCharges> {
    const [context, { charges, suspensions }, [people]] = await Promise.all([
      this.context(session, processId), loadCharges(this.pool, session.tenant, processId),
      this.pool.execute<Array<RowDataPacket & { personId: string; fullName: string; hasBirthDate: number }>>(`SELECT p.person_id AS personId, p.full_name AS fullName,
          (p.birth_date IS NOT NULL OR p.person_nature = 'legal') AS hasBirthDate
        FROM law_process_people AS l JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
        WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.role_code = 'defendant' ORDER BY p.full_name, p.person_id`,
      [session.tenant.organizationId, session.tenant.unitId, processId]),
    ]);
    const defendants = new Map(people.map((row) => [row.personId, { fullName: row.fullName, hasBirthDate: Number(row.hasBirthDate) === 1 }]));
    for (const record of charges) if (!defendants.has(record.personId)) defendants.set(record.personId, { fullName: record.fullName, hasBirthDate: record.birthDate !== null || record.legalPerson });
    return { defendants: [...defendants].map(([personId, person]) => ({
      personId, ...person, charges: charges.filter((record) => record.personId === personId).map((record) => chargeView(record, suspensions, context).view),
      suspensions: suspensions.filter((item) => item.personId === personId).map(({ id, startedOn, endedOn, reason }) => ({ id, startedOn, endedOn, reason })),
    })) };
  }

  async create(session: LawSession, processId: string, { personId, charge: input }: LawChargeCreate): Promise<void> {
    await this.change(session, processId, async (connection, today) => {
      if (!await acceptsNewCharge(connection, session.tenant, processId)) throw new ChargeCompetenceError();
      await this.defendant(connection, session, processId, personId);
      const { find } = await unitCatalog(connection, session.tenant);
      const charge = checkedCharge(input, today, find);
      const id = randomUUID();
      await connection.execute(`INSERT INTO law_process_charges (organization_id, unit_id, charge_id, process_id, person_id, created_by_issuer, created_by_subject, ${COLUMNS})
        VALUES (?, ?, ?, ?, ?, ?, ?, ${CHARGE_COLUMNS.map(() => '?').join(', ')})`,
      [session.tenant.organizationId, session.tenant.unitId, id, processId, personId, session.issuer, session.subject, ...values(charge)]);
      return { action: 'process.charge.created', data: { chargeId: id, personId }, before: {}, after: this.shown(charge, find) };
    });
  }

  async update(session: LawSession, processId: string, chargeId: string, { version, charge: input }: LawChargeUpdate): Promise<void> {
    await this.change(session, processId, async (connection, today) => {
      const record = await this.locked(connection, session, processId, chargeId);
      if (record.version !== version) throw new ChargeChangedError();
      const { find } = await unitCatalog(connection, session.tenant);
      const charge = checkedCharge(input, today, find);
      await connection.execute(`UPDATE law_process_charges SET ${ASSIGNMENTS} WHERE organization_id = ? AND unit_id = ? AND charge_id = ?`,
        [...values(charge), session.tenant.organizationId, session.tenant.unitId, chargeId]);
      return { action: 'process.charge.updated', data: { chargeId, personId: record.personId }, before: this.shown(record.charge, find), after: this.shown(charge, find) };
    });
  }

  /** Conferência humana da conta como ela está agora. Qualquer mudança que a altere pede outra. */
  async review(session: LawSession, processId: string, chargeId: string, seen: string): Promise<void> {
    const { limits, find } = await this.context(session, processId);
    await this.change(session, processId, async (connection, today) => {
      const record = await this.locked(connection, session, processId, chargeId);
      const { suspensions } = await loadCharges(connection, session.tenant, processId);
      const { view, fingerprint } = chargeView(record, suspensions, { today, limits, find });
      if (fingerprint !== seen) throw new ChargeChangedError();
      if (view.prescription.state === 'incomplete') throw new ChargeReviewIncompleteError();
      await connection.execute(`UPDATE law_process_charges SET reviewed_on = ?, reviewed_fingerprint = ?, reviewed_by_issuer = ?, reviewed_by_subject = ?
        WHERE organization_id = ? AND unit_id = ? AND charge_id = ?`, [today, fingerprint, session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, chargeId]);
      return { action: 'process.charge.reviewed', data: { chargeId, personId: record.personId, limitOn: view.prescription.limitOn } };
    });
  }

  async addSuspension(session: LawSession, processId: string, { personId, suspension }: LawChargeSuspensionCreate): Promise<void> {
    await this.change(session, processId, async (connection, today) => {
      await this.defendant(connection, session, processId, personId);
      this.assertSuspension(suspension, today);
      const id = randomUUID();
      await connection.execute(`INSERT INTO law_process_charge_suspensions (organization_id, unit_id, suspension_id, process_id, person_id, started_on, ended_on, reason, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, id, processId, personId, suspension.startedOn, suspension.endedOn, suspension.reason, session.issuer, session.subject]);
      return { action: 'process.charge_suspension.created', data: { suspensionId: id, personId }, before: {}, after: shownSuspension(suspension) };
    });
  }

  /** Corrige ou, com nulo, apaga. O valor anterior fica na auditoria. */
  async changeSuspension(session: LawSession, processId: string, suspensionId: string, next: LawChargeSuspensionInput | null): Promise<void> {
    await this.change(session, processId, async (connection, today) => {
      const found = (await loadCharges(connection, session.tenant, processId)).suspensions.find((item) => item.id === suspensionId);
      if (!found) throw new ChargeSuspensionNotFoundError();
      if (next) this.assertSuspension(next, today);
      const key = [session.tenant.organizationId, session.tenant.unitId, suspensionId];
      const [result] = next
        ? await connection.execute<ResultSetHeader>('UPDATE law_process_charge_suspensions SET started_on = ?, ended_on = ?, reason = ? WHERE organization_id = ? AND unit_id = ? AND suspension_id = ?', [next.startedOn, next.endedOn, next.reason, ...key])
        : await connection.execute<ResultSetHeader>('DELETE FROM law_process_charge_suspensions WHERE organization_id = ? AND unit_id = ? AND suspension_id = ?', key);
      if (result.affectedRows !== 1) throw new ChargeSuspensionNotFoundError();
      return { action: next ? 'process.charge_suspension.updated' : 'process.charge_suspension.deleted', data: { suspensionId, personId: found.personId }, before: shownSuspension(found), after: next ? shownSuspension(next) : {} };
    });
  }

  /** Suspensão com término previsto (acordo, sursis processual) pode acabar no futuro, mas não começar nele. */
  private assertSuspension(input: LawChargeSuspensionInput, today: string): void {
    const wrong = [...(input.startedOn > today ? ['startedOn'] : []), ...(input.endedOn !== null && input.endedOn < input.startedOn ? ['endedOn'] : [])];
    if (wrong.length > 0) throw new ChargeDataError(wrong);
  }

  /** Só o que tem valor: a inclusão não lista na auditoria trinta campos vazios. */
  private shown(charge: LawChargeInput, find: FindProvision): Record<string, unknown> {
    const provision = find(charge.provisionCode);
    // Código escolhido em lista não é texto livre: com outro nome, a redação da auditoria não o esconde como faz com os motivos digitados.
    const { termReason, closeReason, provisionCode: _code, ...rest } = charge;
    const shown = { ...rest, provision: provision ? `${provision.name} (${provision.device})` : null, termBasis: termReason, closure: closeReason };
    return Object.fromEntries(Object.entries(shown).filter(([, value]) => value !== null && value !== false));
  }

  /** A pessoa travada serializa a imputação, o vínculo e a unificação dela. */
  private async defendant(connection: PoolConnection, session: LawSession, processId: string, personId: string): Promise<void> {
    await lockPerson(connection, session.tenant, personId);
    const [links] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_people
      WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? AND role_code = 'defendant' FOR SHARE`, [session.tenant.organizationId, session.tenant.unitId, processId, personId]);
    if (!links[0]) throw new ChargeDefendantNotFoundError();
  }

  private async locked(connection: PoolConnection, session: LawSession, processId: string, chargeId: string) {
    const key = [session.tenant.organizationId, session.tenant.unitId, processId, chargeId];
    const [owner] = await connection.execute<Array<RowDataPacket & { personId: string }>>('SELECT person_id AS personId FROM law_process_charges WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND charge_id = ?', key);
    if (!owner[0]) throw new ChargeNotFoundError();
    await this.defendant(connection, session, processId, owner[0].personId);
    await connection.execute('SELECT charge_id FROM law_process_charges WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND charge_id = ? FOR UPDATE', key);
    const record = (await loadCharges(connection, session.tenant, processId)).charges.find((item) => item.id === chargeId);
    if (!record) throw new ChargeNotFoundError();
    return record;
  }

  private async change(session: LawSession, processId: string, work: (connection: PoolConnection, today: string) => Promise<Change>): Promise<void> {
    const today = await unitToday(this.pool, session.tenant);
    await retryingDeadlock(async () => {
      const connection = await this.pool.getConnection();
      try {
        // READ COMMITTED: a leitura depois da trava vê o que a gravação anterior confirmou, e não o retrato do começo da transação.
        await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await connection.beginTransaction();
        const { action, data, before, after } = await work(connection, today);
        await recordAudit(connection, session, { action, resourceType: 'process', resourceId: processId, data, ...(before && after ? { before, after } : {}) });
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally { connection.release(); }
    });
  }

  /** Busca no catálogo por texto ou por lei. Junto, o que a unidade já digitou à mão nos processos que o perfil pode ver. */
  async provisions(session: LawSession, role: LawRole, query: string, lawCode: string | undefined): Promise<LawPenalProvisionList> {
    const { list } = await unitCatalog(this.pool, session.tenant);
    const found = lawCode ? list.filter((item) => item.law === lawCode) : searchProvisions(query, list);
    const visibility = processVisibilitySql('p', session, role);
    const text = query.trim();
    const [custom] = lawCode || text.length < 3 ? [[]] : await this.pool.execute<Array<RowDataPacket & { crime: string; device: string; maxDays: number }>>(`SELECT c.crime, c.device, c.manual_max_days AS maxDays
      FROM law_process_charges AS c JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.organization_id = ? AND c.unit_id = ? AND c.provision_code IS NULL AND c.manual_max_days IS NOT NULL AND (c.crime LIKE ? OR c.device LIKE ?) AND ${visibility.sql}
      GROUP BY c.crime, c.device, c.manual_max_days ORDER BY COUNT(*) DESC, c.crime LIMIT 20`,
    [session.tenant.organizationId, session.tenant.unitId, likeContains(text), likeContains(text), ...visibility.values]);
    return {
      laws: Object.entries(PENAL_LAWS).map(([code, { name, reference }]) => ({ code, name, reference })), provisions: found.map(viewProvision),
      custom: custom.map((row) => ({ crime: row.crime, device: row.device, maxDays: Number(row.maxDays) })),
    };
  }
}

const chargeErrors: readonly DomainErrorMapping[] = [
  [ChargeDefendantNotFoundError, 404, 'defendant_not_found'], [ChargeNotFoundError, 404, 'charge_not_found'], [ChargeSuspensionNotFoundError, 404, 'suspension_not_found'],
  [ChargeChangedError, 409, 'charge_changed'], [ChargeReviewIncompleteError, 409, 'prescription_incomplete'], [ChargeCompetenceError, 409, 'competence_not_active'],
  [ChargeDataError, (error) => ({ statusCode: 422, body: { error: 'invalid_charge', fields: [...(error as ChargeDataError).fields] } })],
];

type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;
const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
const paramsOf = (...names: string[]) => ({ type: 'object', additionalProperties: false, required: ['cnj', ...names], properties: { cnj: text(25), ...Object.fromEntries(names.map((name) => [name, text(64)])) } });

export function registerChargeRoutes(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean, service = new ChargeService(pool)): void {
  registerDomainErrors(app, chargeErrors);
  const charges = '/processes/:cnj/charges'; const suspensions = '/processes/:cnj/charge-suspensions';
  const write = { permission: ['process.create', 'person.read'] } as const;
  const response = { 200: lawProcessChargesSchema };
  const run = async (request: FastifyRequest, cnj: string, work: (session: LawSession, processId: string) => Promise<void>) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(cnj)) return { status: 422, body: { error: 'invalid_cnj' } };
    const process = await find(session, authorization.role, cnj);
    if (!process) return { status: 404, body: { error: 'process_not_found' } };
    await work(session, process.id);
    return { status: 200, body: await service.read(session, process.id) };
  };

  app.get<{ Querystring: { q?: string; law?: string } }>('/penal-provisions', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { q: { type: 'string', maxLength: 100 }, law: { type: 'string', enum: Object.keys(PENAL_LAWS) } } }, response: { 200: lawPenalProvisionListSchema } },
    config: { permission: 'process.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.provisions(session, authorization.role, request.query.q ?? '', request.query.law);
  });
  app.get<{ Params: { cnj: string } }>(charges, { schema: { params: paramsOf(), response }, config: { permission: ['process.read', 'person.read'] } }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, async () => undefined);
    return reply.code(status).send(body);
  });
  app.post<{ Params: { cnj: string }; Body: LawChargeCreate }>(charges, { schema: { params: paramsOf(), body: lawChargeCreateSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.create(session, id, request.body));
    return reply.code(status).send(body);
  });
  app.put<{ Params: { cnj: string; chargeId: string }; Body: LawChargeUpdate }>(`${charges}/:chargeId`, { schema: { params: paramsOf('chargeId'), body: lawChargeUpdateSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.update(session, id, request.params.chargeId, request.body));
    return reply.code(status).send(body);
  });
  // Quem confere é definido no perfil (Jorge, 28/12/2026): por padrão a magistrada, e o perfil do gabinete que receber a permissão.
  app.post<{ Params: { cnj: string; chargeId: string }; Body: LawChargeReview }>(`${charges}/:chargeId/review`, { schema: { params: paramsOf('chargeId'), body: lawChargeReviewSchema, response }, config: { permission: ['process.read', 'person.read', 'process.prescription.review'] } }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.review(session, id, request.params.chargeId, request.body.fingerprint));
    return reply.code(status).send(body);
  });
  app.post<{ Params: { cnj: string }; Body: LawChargeSuspensionCreate }>(suspensions, { schema: { params: paramsOf(), body: lawChargeSuspensionCreateSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.addSuspension(session, id, request.body));
    return reply.code(status).send(body);
  });
  app.put<{ Params: { cnj: string; suspensionId: string }; Body: LawChargeSuspensionInput }>(`${suspensions}/:suspensionId`, { schema: { params: paramsOf('suspensionId'), body: lawChargeSuspensionInputSchema, response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.changeSuspension(session, id, request.params.suspensionId, request.body));
    return reply.code(status).send(body);
  });
  app.delete<{ Params: { cnj: string; suspensionId: string } }>(`${suspensions}/:suspensionId`, { schema: { params: paramsOf('suspensionId'), response }, config: write }, async (request, reply) => {
    const { status, body } = await run(request, request.params.cnj, (session, id) => service.changeSuspension(session, id, request.params.suspensionId, null));
    return reply.code(status).send(body);
  });
}
