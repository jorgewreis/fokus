import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
  LAW_MATTER_ROLES,
  LAW_PROCESS_PERSON_ROLES,
  lawProcessPeopleSchema,
  lawProcessPersonLinkSchema,
  lawProcessPersonSchema,
  type LawProcessDefendant,
  type LawProcessMatter,
  type LawProcessPeople,
  type LawProcessPerson,
  type LawProcessPersonLink,
  type LawProcessPersonRole,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { ModuleAccessService } from './module-access.js';
import { lawContext } from './permission-gate.js';
import { recordAudit } from './audit-log.js';
import { detainedByProcess, detainedPeople, lockPerson, reconcileCustodyPriorities, registerCustodyRoutes } from './custodies.js';
import { hasOpenCharge } from './charge-records.js';
import { registerChargeRoutes } from './charges.js';
import { processMatter, roleLabelsOf } from './process-class.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { recountProcessDeadlines, unitToday } from './unit-calendar.js';

/** A entrada, a troca de papel e a saída do Defensor público recontam os prazos da defesa, que são em dobro para a Defensoria. */
const PUBLIC_DEFENDER: LawProcessPersonRole = 'public_defender';

/**
 * Pessoas do processo (REI-707): vínculo de uma pessoa do cadastro com o processo, com papel. Uma pessoa tem um só papel
 * por processo. Os réus do cadastro anterior (law_process_defendants) seguem como estão e aparecem junto, sem repetir quem
 * já foi vinculado de novo.
 */
export class ProcessPersonNotFoundError extends Error {}
export class ProcessPersonAlreadyLinkedError extends Error {}
/** A pessoa não tem CPF nem CNPJ no cadastro e o vínculo não traz identificação provisória. */
export class ProcessPersonFiscalDocumentRequiredError extends Error {}
export class ProcessPersonLinkNotFoundError extends Error {}
/** O papel não existe na matéria do processo: não há vítima no cível, nem autor no criminal. */
export class ProcessRoleNotOfferedError extends Error {}
/** Réu pessoa física precisa ser maior de 18 anos (REI-705): menor de idade. */
export class ProcessDefendantUnderageError extends Error {}
/** O réu está preso por este processo: antes de sair ou mudar de papel, a prisão precisa ser encerrada (Jorge, 26/12/2026). */
export class ProcessPersonInCustodyError extends Error {}
/** O réu tem imputação em aberto: antes de sair ou mudar de papel, ela precisa ser encerrada (Jorge, 28/12/2026). */
export class ProcessPersonChargedError extends Error {}
/** Indiciamento só cabe a quem está na posição de réu, em classe que o admite, e não pode ser de dia futuro. */
export class ProcessIndictmentNotAllowedError extends Error {}
export class ProcessIndictmentDateError extends Error {}

type LinkRow = RowDataPacket & {
  personId: string; fullName: string; nature: 'natural' | 'legal'; role: LawProcessPersonRole;
  provisionalId: string | null; indictedOn: string | null; hasTaxId: number | boolean; detainedHere: number; createdAt: Date | string;
};
type FormerRow = RowDataPacket & { defendantId: string; fullName: string; cpfLast4: string | null; alternativeId: string | null; createdAt: Date | string };

const LAW_ADULT_AGE = 18;
const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();

/** Nome para comparar réus do cadastro anterior com pessoas vinculadas: sem acento, caixa nem espaços repetidos. */
export function comparableName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Réus antigos que ainda não foram vinculados de novo como pessoa com o papel de réu. */
export function formerDefendantsNotLinked(former: readonly LawProcessDefendant[], people: readonly LawProcessPerson[]): LawProcessDefendant[] {
  const linked = new Set(people.filter((person) => person.role === 'defendant').map((person) => comparableName(person.fullName)));
  return former.filter((defendant) => !linked.has(comparableName(defendant.fullName)));
}

/** A matéria do processo, se ela oferece o papel pedido. */
async function offeredMatter(db: Pick<Pool, 'execute'>, tenant: { organizationId: string; unitId: string }, processId: string, role: LawProcessPersonRole): Promise<LawProcessMatter> {
  const matter = await processMatter(db, tenant, processId);
  if (!LAW_MATTER_ROLES[matter].includes(role)) throw new ProcessRoleNotOfferedError();
  return matter;
}

export class ProcessPeopleService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, processId: string): Promise<{ people: LawProcessPerson[]; formerDefendants: LawProcessDefendant[] }> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, processId];
    const [rows] = await this.pool.execute<LinkRow[]>(`
      SELECT l.person_id AS personId, p.full_name AS fullName, p.person_nature AS nature, l.role_code AS role, l.provisional_id AS provisionalId,
        DATE_FORMAT(l.indicted_on, '%Y-%m-%d') AS indictedOn,
        EXISTS (SELECT 1 FROM law_person_documents d WHERE d.organization_id = l.organization_id AND d.unit_id = l.unit_id
          AND d.person_id = l.person_id AND d.document_type IN ('cpf', 'cnpj')) AS hasTaxId, l.created_at AS createdAt,
        EXISTS (SELECT 1 FROM law_person_custodies c WHERE c.organization_id = l.organization_id AND c.unit_id = l.unit_id
          AND c.person_id = l.person_id AND c.process_id = l.process_id AND c.ended_on IS NULL) AS detainedHere
      FROM law_process_people AS l
      JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? ORDER BY l.created_at, l.person_id`, scope);
    const detained = await detainedPeople(this.pool, session.tenant, rows.map((row) => row.personId));
    const people = rows.map((row): LawProcessPerson => ({
      personId: row.personId, fullName: row.fullName, nature: row.nature, role: row.role, hasTaxId: Boolean(row.hasTaxId),
      provisionalId: row.provisionalId, createdAt: iso(row.createdAt), detained: detained.has(row.personId),
      custodySituation: row.role === 'defendant' ? (Number(row.detainedHere) ? 'detained' : 'released') : null, indictedOn: row.indictedOn ?? null,
    }));
    const [former] = await this.pool.execute<FormerRow[]>(`
      SELECT defendant_id AS defendantId, full_name AS fullName, cpf_last4 AS cpfLast4, alternative_id AS alternativeId, created_at AS createdAt
      FROM law_process_defendants WHERE organization_id = ? AND unit_id = ? AND process_id = ? ORDER BY created_at, defendant_id`, scope);
    const defendants = former.map((row): LawProcessDefendant => ({
      id: row.defendantId, fullName: row.fullName, cpfLast4: row.cpfLast4, alternativeId: row.alternativeId, createdAt: iso(row.createdAt),
    }));
    return { people, formerDefendants: formerDefendantsNotLinked(defendants, people) };
  }

  /** A pessoa precisa de CPF ou CNPJ no cadastro. Sem eles, só com a identificação provisória, em qualquer papel (REI-666). */
  link(session: LawSession, processId: string, input: LawProcessPersonLink): Promise<LawProcessPerson> {
    return retryingDeadlock(() => this.linkOnce(session, processId, input));
  }

  private async linkOnce(session: LawSession, processId: string, input: LawProcessPersonLink): Promise<LawProcessPerson> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    let provisional = false;
    let minorVictim = false;
    try {
      await connection.beginTransaction();
      const matter = await offeredMatter(connection, session.tenant, processId, input.role);
      // A linha da pessoa fica travada até o fim: a data de nascimento não muda entre a conferência da idade e o vínculo.
      const [people] = await connection.execute<RowDataPacket[]>(`
        SELECT p.person_id AS personId, p.person_nature AS nature, TIMESTAMPDIFF(YEAR, p.birth_date, ?) AS age,
          EXISTS (SELECT 1 FROM law_person_documents d WHERE d.organization_id = p.organization_id
          AND d.unit_id = p.unit_id AND d.person_id = p.person_id AND d.document_type IN ('cpf', 'cnpj')) AS hasTaxId
        FROM law_people AS p WHERE p.organization_id = ? AND p.unit_id = ? AND p.person_id = ? LIMIT 1 FOR UPDATE`, [await unitToday(connection, session.tenant), ...scope, input.personId]);
      if (!people[0]) throw new ProcessPersonNotFoundError();
      const provisionalId = input.provisionalId?.trim() || null;
      const hasTaxId = Boolean(people[0].hasTaxId);
      if (!hasTaxId && !provisionalId) throw new ProcessPersonFiscalDocumentRequiredError();
      provisional = !hasTaxId;
      const age = people[0].age === null || people[0].age === undefined ? null : Number(people[0].age);
      if (matter === 'criminal' && input.role === 'defendant' && people[0].nature === 'natural') {
        // Sem data de nascimento no cadastro não há como conferir a idade: o vínculo é liberado.
        if (age !== null && age < LAW_ADULT_AGE) throw new ProcessDefendantUnderageError();
      }
      minorVictim = input.role === 'victim' && people[0].nature === 'natural' && age !== null && age < LAW_ADULT_AGE;
      await connection.execute(`INSERT INTO law_process_people (organization_id, unit_id, process_id, person_id, role_code, provisional_id,
        created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [...scope, processId, input.personId, input.role, hasTaxId ? null : provisionalId, session.issuer, session.subject]);
      // Vítima menor de 18 anos marca "criança/adolescente" no processo, junto com o vínculo.
      if (minorVictim) {
        await connection.execute(`INSERT IGNORE INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
          VALUES (?, ?, ?, 'child_or_adolescent')`, [...scope, processId]);
      }
      // Réu que já está preso por outro processo marca a prioridade ao ser vinculado.
      if (input.role === 'defendant') await reconcileCustodyPriorities(connection, session, [processId]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new ProcessPersonAlreadyLinkedError();
      throw error;
    } finally {
      connection.release();
    }
    await this.audit(session, 'process.person.linked', processId, { personId: input.personId, role: input.role, provisional,
      ...(minorVictim ? { priorityApplied: 'child_or_adolescent' } : {}) });
    if (input.role === PUBLIC_DEFENDER) await recountProcessDeadlines(this.pool, session.tenant, [processId], 'public_defender');
    const found = (await this.list(session, processId)).people.find((person) => person.personId === input.personId);
    if (!found) throw new ProcessPersonLinkNotFoundError();
    return found;
  }

  /**
   * Troca o papel de uma pessoa já vinculada, sem desfazer o vínculo. Valem as mesmas regras do vínculo: réu pessoa física
   * precisa ser maior de 18 anos, e vítima menor de 18 anos marca a prioridade "criança/adolescente" no processo.
   */
  changeRole(session: LawSession, processId: string, personId: string, role: LawProcessPersonRole): Promise<LawProcessPerson> {
    return retryingDeadlock(() => this.changeRoleOnce(session, processId, personId, role));
  }

  private async changeRoleOnce(session: LawSession, processId: string, personId: string, role: LawProcessPersonRole): Promise<LawProcessPerson> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    let previous: LawProcessPersonRole | null = null;
    let minorVictim = false;
    try {
      await connection.beginTransaction();
      await lockPerson(connection, session.tenant, personId);
      const [links] = await connection.execute<RowDataPacket[]>(`
        SELECT l.role_code AS role, p.person_nature AS nature, TIMESTAMPDIFF(YEAR, p.birth_date, ?) AS age
        FROM law_process_people AS l
        JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
        WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.person_id = ? LIMIT 1 FOR UPDATE`,
      [await unitToday(connection, session.tenant), ...scope, processId, personId]);
      if (!links[0]) throw new ProcessPersonLinkNotFoundError();
      previous = links[0].role as LawProcessPersonRole;
      // O papel repetido passa, ainda que a matéria não o ofereça mais; a regra de idade usa sempre a matéria do processo.
      const matter = previous === role ? await processMatter(connection, session.tenant, processId) : await offeredMatter(connection, session.tenant, processId, role);
      const age = links[0].age === null || links[0].age === undefined ? null : Number(links[0].age);
      if (matter === 'criminal' && role === 'defendant' && links[0].nature === 'natural' && age !== null && age < LAW_ADULT_AGE) {
        throw new ProcessDefendantUnderageError();
      }
      minorVictim = role === 'victim' && links[0].nature === 'natural' && age !== null && age < LAW_ADULT_AGE;
      if (previous !== role) {
        if (previous === 'defendant' && await detainedByProcess(connection, session.tenant, processId, personId)) throw new ProcessPersonInCustodyError();
        if (previous === 'defendant' && await hasOpenCharge(connection, session.tenant, processId, personId)) throw new ProcessPersonChargedError();
        // O indiciamento é da posição de réu: ao mudar de papel, sai junto.
        await connection.execute(`UPDATE law_process_people SET role_code = ?, indicted_on = NULL
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`, [role, ...scope, processId, personId]);
        if (minorVictim) {
          await connection.execute(`INSERT IGNORE INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
            VALUES (?, ?, ?, 'child_or_adolescent')`, [...scope, processId]);
        }
        if (previous === 'defendant' || role === 'defendant') await reconcileCustodyPriorities(connection, session, [processId]);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (previous !== role) {
      await this.audit(session, 'process.person.role_changed', processId, { personId, from: previous, to: role,
        ...(minorVictim ? { priorityApplied: 'child_or_adolescent' } : {}) });
      if (previous === PUBLIC_DEFENDER || role === PUBLIC_DEFENDER) await recountProcessDeadlines(this.pool, session.tenant, [processId], 'public_defender');
    }
    const found = (await this.list(session, processId)).people.find((person) => person.personId === personId);
    if (!found) throw new ProcessPersonLinkNotFoundError();
    return found;
  }

  /** Registra, corrige ou retira o indiciamento. A data fica na auditoria, com o antes e o depois. */
  setIndictment(session: LawSession, processId: string, personId: string, indictedOn: string | null): Promise<LawProcessPerson> {
    return retryingDeadlock(async () => {
      const scope = [session.tenant.organizationId, session.tenant.unitId, processId, personId];
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        const [links] = await connection.execute<Array<RowDataPacket & { role: LawProcessPersonRole; indictedOn: string | null }>>(`SELECT role_code AS role, DATE_FORMAT(indicted_on, '%Y-%m-%d') AS indictedOn
          FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? FOR UPDATE`, scope);
        const link = links[0];
        if (!link) throw new ProcessPersonLinkNotFoundError();
        if (indictedOn !== null) {
          const labels = (await roleLabelsOf(connection, session.tenant, [processId])).get(processId);
          if (link.role !== 'defendant' || !labels?.indicted) throw new ProcessIndictmentNotAllowedError();
          if (indictedOn > await unitToday(connection, session.tenant)) throw new ProcessIndictmentDateError();
        }
        if (link.indictedOn !== indictedOn) {
          await connection.execute('UPDATE law_process_people SET indicted_on = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?', [indictedOn, ...scope]);
          await recordAudit(connection, session, { action: 'process.person.indictment_changed', resourceType: 'process', resourceId: processId, data: { personId },
            before: { indictedOn: link.indictedOn }, after: { indictedOn } });
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally { connection.release(); }
      const found = (await this.list(session, processId)).people.find((person) => person.personId === personId);
      if (!found) throw new ProcessPersonLinkNotFoundError();
      return found;
    });
  }

  unlink(session: LawSession, processId: string, personId: string): Promise<void> {
    return retryingDeadlock(() => this.unlinkOnce(session, processId, personId));
  }

  private async unlinkOnce(session: LawSession, processId: string, personId: string): Promise<void> {
    let defender = false;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await lockPerson(connection, session.tenant, personId);
      if (await detainedByProcess(connection, session.tenant, processId, personId)) throw new ProcessPersonInCustodyError();
      if (await hasOpenCharge(connection, session.tenant, processId, personId)) throw new ProcessPersonChargedError();
      const [links] = await connection.execute<Array<RowDataPacket & { role: LawProcessPersonRole }>>(`SELECT role_code AS role FROM law_process_people
        WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`, [session.tenant.organizationId, session.tenant.unitId, processId, personId]);
      defender = links[0]?.role === PUBLIC_DEFENDER;
      const [result] = await connection.execute<ResultSetHeader>(
        'DELETE FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?',
        [session.tenant.organizationId, session.tenant.unitId, processId, personId]);
      if (result.affectedRows !== 1) throw new ProcessPersonLinkNotFoundError();
      await reconcileCustodyPriorities(connection, session, [processId]);
      await this.audit(session, 'process.person.unlinked', processId, { personId }, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (defender) await recountProcessDeadlines(this.pool, session.tenant, [processId], 'public_defender');
  }

  private async audit(session: LawSession, action: string, processId: string, data: Record<string, unknown>, database: Pool | PoolConnection = this.pool): Promise<void> {
    await recordAudit(database, session, { action: action, resourceType: 'process', resourceId: processId, data: data });
  }

  /** Pessoas distintas por papel nos processos que o perfil pode ler. */
  async countByRole(session: LawSession, role: LawRole): Promise<Record<LawProcessPersonRole, number>> {
    const counts = Object.fromEntries(LAW_PROCESS_PERSON_ROLES.map((key) => [key, 0])) as Record<LawProcessPersonRole, number>;
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { role: LawProcessPersonRole; total: number | string }>>(
      `SELECT l.role_code AS role, COUNT(DISTINCT l.person_id) AS total FROM law_process_people AS l
       JOIN law_processes AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.process_id = l.process_id
       WHERE l.organization_id = ? AND l.unit_id = ? AND ${visibility.sql}
       GROUP BY l.role_code`,
      [session.tenant.organizationId, session.tenant.unitId, ...visibility.values]);
    for (const row of rows) counts[row.role] = Number(row.total);
    return counts;
  }
}

type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;
const cnjParams = { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } } as const;

/** Se a unidade pode vincular réu no processo criminal: o adicional Réus está no plano, ou ainda não é exigido. */
export const defendantsAddon = (modules: ModuleAccessService) => async (session: LawSession): Promise<boolean> =>
  !reusAddonRequired() || (await modules.decide(session.tenant, 'pessoas.reus')).allowed;

/** O adicional Réus só é exigido quando a unidade o ativa por LAW_REUS_ADDON_REQUIRED=1, até o Cloud passar a vendê-lo. */
export function reusAddonRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LAW_REUS_ADDON_REQUIRED === '1';
}

/** Erros do vínculo de pessoa com processo, declarados uma vez para o handler central. */
export const processPeopleErrors: readonly DomainErrorMapping[] = [
  [ProcessPersonNotFoundError, 404, 'person_not_found'],
  [ProcessPersonAlreadyLinkedError, 409, 'person_already_linked'],
  [ProcessPersonFiscalDocumentRequiredError, 422, 'fiscal_document_required'],
  [ProcessDefendantUnderageError, 422, 'defendant_underage'],
  [ProcessPersonLinkNotFoundError, 404, 'link_not_found'],
  [ProcessRoleNotOfferedError, 422, 'role_not_offered'],
  [ProcessPersonInCustodyError, 409, 'person_in_custody'],
  [ProcessPersonChargedError, 409, 'person_charged'],
  [ProcessIndictmentNotAllowedError, 409, 'indictment_not_allowed'],
  [ProcessIndictmentDateError, 422, 'indictment_in_future'],
];

const personParams = { type: 'object', additionalProperties: false, required: ['cnj', 'personId'], properties: {
  cnj: { type: 'string', minLength: 1, maxLength: 25 }, personId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;

export function registerProcessPeopleRoutes(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean,
  modules: ModuleAccessService = new ModuleAccessService(pool)): ProcessPeopleService {
  const service = new ProcessPeopleService(pool);
  registerDomainErrors(app, processPeopleErrors);
  registerCustodyRoutes(app, pool, find, isValidCnj);
  registerChargeRoutes(app, pool, find, isValidCnj);
  const defendantsEnabled = defendantsAddon(modules);

  app.get<{ Params: { cnj: string } }>('/processes/:cnj/people', {
    schema: { params: cnjParams, response: { 200: lawProcessPeopleSchema } },
    config: { permission: ['process.read', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const [listed, matter] = [await service.list(session, process.id), await processMatter(pool, session.tenant, process.id)];
    const result: LawProcessPeople = { ...listed, roles: LAW_MATTER_ROLES[matter],
      // Situação prisional e adicional Réus são do processo criminal, e não do cível nem da apuração de ato infracional. A prisão já registrada aqui continua à vista, para poder ser encerrada.
      ...(matter !== 'criminal' ? { people: listed.people.map((person) => ({ ...person, custodySituation: person.custodySituation === 'detained' ? 'detained' as const : null })), defendantsEnabled: true } : { defendantsEnabled: await defendantsEnabled(session) }),
      roleLabels: (await roleLabelsOf(pool, session.tenant, [process.id])).get(process.id) };
    return result;
  });

  app.post<{ Params: { cnj: string }; Body: LawProcessPersonLink }>('/processes/:cnj/people', {
    schema: { params: cnjParams, body: lawProcessPersonLinkSchema, response: { 201: lawProcessPersonSchema } },
    config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    if (request.body.role === 'defendant' && !await defendantsEnabled(session) && await processMatter(pool, session.tenant, process.id) === 'criminal') {
      return reply.code(403).send({ error: 'module_not_in_plan', module: 'pessoas.reus' });
    }
    return reply.code(201).send(await service.link(session, process.id, request.body));
  });

  app.patch<{ Params: { cnj: string; personId: string }; Body: { role: LawProcessPersonRole } }>('/processes/:cnj/people/:personId', {
    schema: {
      params: personParams,
      body: { type: 'object', additionalProperties: false, required: ['role'], properties: { role: { type: 'string', enum: [...LAW_PROCESS_PERSON_ROLES] } } },
      response: { 200: lawProcessPersonSchema },
    },
    config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    if (request.body.role === 'defendant' && !await defendantsEnabled(session) && await processMatter(pool, session.tenant, process.id) === 'criminal') {
      return reply.code(403).send({ error: 'module_not_in_plan', module: 'pessoas.reus' });
    }
    return service.changeRole(session, process.id, request.params.personId, request.body.role);
  });

  app.put<{ Params: { cnj: string; personId: string }; Body: { indictedOn: string | null } }>('/processes/:cnj/people/:personId/indictment', {
    schema: {
      params: personParams,
      body: { type: 'object', additionalProperties: false, required: ['indictedOn'], properties: { indictedOn: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] } } },
      response: { 200: lawProcessPersonSchema },
    },
    config: { permission: ['process.create', 'person.read'] },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    return service.setIndictment(session, process.id, request.params.personId, request.body.indictedOn);
  });

  app.delete<{ Params: { cnj: string; personId: string } }>('/processes/:cnj/people/:personId', {
    schema: { params: personParams },
    config: { permission: 'process.create' },
  }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session, authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    await service.unlink(session, process.id, request.params.personId);
    return reply.code(204).send();
  });

  return service;
}
