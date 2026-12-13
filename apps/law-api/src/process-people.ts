import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import {
  LAW_PROCESS_PERSON_ROLES,
  lawProcessPeopleSchema,
  lawProcessPersonLinkSchema,
  lawProcessPersonSchema,
  type LawProcessDefendant,
  type LawProcessPeople,
  type LawProcessPerson,
  type LawProcessPersonLink,
  type LawProcessPersonRole,
} from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';
import { ModuleAccessService } from './module-access.js';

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
/** Réu pessoa física precisa ser maior de 18 anos (REI-705): menor de idade. */
export class ProcessDefendantUnderageError extends Error {}

type LinkRow = RowDataPacket & {
  personId: string; fullName: string; nature: 'natural' | 'legal'; role: LawProcessPersonRole;
  provisionalId: string | null; hasTaxId: number | boolean; createdAt: Date | string;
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

export class ProcessPeopleService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, processId: string): Promise<{ people: LawProcessPerson[]; formerDefendants: LawProcessDefendant[] }> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, processId];
    const [rows] = await this.pool.execute<LinkRow[]>(`
      SELECT l.person_id AS personId, p.full_name AS fullName, p.person_nature AS nature, l.role_code AS role, l.provisional_id AS provisionalId,
        EXISTS (SELECT 1 FROM law_person_documents d WHERE d.organization_id = l.organization_id AND d.unit_id = l.unit_id
          AND d.person_id = l.person_id AND d.document_type IN ('cpf', 'cnpj')) AS hasTaxId, l.created_at AS createdAt
      FROM law_process_people AS l
      JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? ORDER BY l.created_at, l.person_id`, scope);
    const people = rows.map((row): LawProcessPerson => ({
      personId: row.personId, fullName: row.fullName, nature: row.nature, role: row.role, hasTaxId: Boolean(row.hasTaxId),
      provisionalId: row.provisionalId, createdAt: iso(row.createdAt),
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
  async link(session: LawSession, processId: string, input: LawProcessPersonLink): Promise<LawProcessPerson> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    let provisional = false;
    let minorVictim = false;
    try {
      await connection.beginTransaction();
      // A linha da pessoa fica travada até o fim: a data de nascimento não muda entre a conferência da idade e o vínculo.
      const [people] = await connection.execute<RowDataPacket[]>(`
        SELECT p.person_id AS personId, p.person_nature AS nature, TIMESTAMPDIFF(YEAR, p.birth_date, CURDATE()) AS age,
          EXISTS (SELECT 1 FROM law_person_documents d WHERE d.organization_id = p.organization_id
          AND d.unit_id = p.unit_id AND d.person_id = p.person_id AND d.document_type IN ('cpf', 'cnpj')) AS hasTaxId
        FROM law_people AS p WHERE p.organization_id = ? AND p.unit_id = ? AND p.person_id = ? LIMIT 1 FOR UPDATE`, [...scope, input.personId]);
      if (!people[0]) throw new ProcessPersonNotFoundError();
      const provisionalId = input.provisionalId?.trim() || null;
      const hasTaxId = Boolean(people[0].hasTaxId);
      if (!hasTaxId && !provisionalId) throw new ProcessPersonFiscalDocumentRequiredError();
      provisional = !hasTaxId;
      const age = people[0].age === null || people[0].age === undefined ? null : Number(people[0].age);
      if (input.role === 'defendant' && people[0].nature === 'natural') {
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
    const found = (await this.list(session, processId)).people.find((person) => person.personId === input.personId);
    if (!found) throw new ProcessPersonLinkNotFoundError();
    return found;
  }

  /**
   * Troca o papel de uma pessoa já vinculada, sem desfazer o vínculo. Valem as mesmas regras do vínculo: réu pessoa física
   * precisa ser maior de 18 anos, e vítima menor de 18 anos marca a prioridade "criança/adolescente" no processo.
   */
  async changeRole(session: LawSession, processId: string, personId: string, role: LawProcessPersonRole): Promise<LawProcessPerson> {
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    let previous: LawProcessPersonRole | null = null;
    let minorVictim = false;
    try {
      await connection.beginTransaction();
      const [links] = await connection.execute<RowDataPacket[]>(`
        SELECT l.role_code AS role, p.person_nature AS nature, TIMESTAMPDIFF(YEAR, p.birth_date, CURDATE()) AS age
        FROM law_process_people AS l
        JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
        WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id = ? AND l.person_id = ? LIMIT 1 FOR UPDATE`,
      [...scope, processId, personId]);
      if (!links[0]) throw new ProcessPersonLinkNotFoundError();
      previous = links[0].role as LawProcessPersonRole;
      const age = links[0].age === null || links[0].age === undefined ? null : Number(links[0].age);
      if (role === 'defendant' && links[0].nature === 'natural' && age !== null && age < LAW_ADULT_AGE) {
        throw new ProcessDefendantUnderageError();
      }
      minorVictim = role === 'victim' && links[0].nature === 'natural' && age !== null && age < LAW_ADULT_AGE;
      if (previous !== role) {
        await connection.execute(`UPDATE law_process_people SET role_code = ?
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`, [role, ...scope, processId, personId]);
        if (minorVictim) {
          await connection.execute(`INSERT IGNORE INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
            VALUES (?, ?, ?, 'child_or_adolescent')`, [...scope, processId]);
        }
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
    }
    const found = (await this.list(session, processId)).people.find((person) => person.personId === personId);
    if (!found) throw new ProcessPersonLinkNotFoundError();
    return found;
  }

  async unlink(session: LawSession, processId: string, personId: string): Promise<void> {
    const [result] = await this.pool.execute<RowDataPacket[] & { affectedRows: number }>(
      'DELETE FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?',
      [session.tenant.organizationId, session.tenant.unitId, processId, personId]);
    if (!(result as unknown as { affectedRows: number }).affectedRows) throw new ProcessPersonLinkNotFoundError();
    await this.audit(session, 'process.person.unlinked', processId, { personId });
  }

  private async audit(session: LawSession, action: string, processId: string, data: Record<string, unknown>): Promise<void> {
    await this.pool.execute(`INSERT INTO law_audit_events (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
      VALUES (?, ?, ?, ?, ?, ?, 'process', ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, action, processId, JSON.stringify(data)]);
  }

  /** Pessoas distintas por papel em toda a unidade, para o painel de Pessoas. */
  async countByRole(session: LawSession): Promise<Record<LawProcessPersonRole, number>> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { role: LawProcessPersonRole; total: number | string }>>(
      `SELECT role_code AS role, COUNT(DISTINCT person_id) AS total FROM law_process_people WHERE organization_id = ? AND unit_id = ? GROUP BY role_code`,
      [session.tenant.organizationId, session.tenant.unitId]);
    const counts = Object.fromEntries(LAW_PROCESS_PERSON_ROLES.map((role) => [role, 0])) as Record<LawProcessPersonRole, number>;
    for (const row of rows) counts[row.role] = Number(row.total);
    return counts;
  }
}

type FindProcess = (session: LawSession, role: LawRole, cnj: string) => Promise<{ id: string } | null>;
const cnjParams = { type: 'object', additionalProperties: false, required: ['cnj'], properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 } } } as const;

/** O adicional Réus só é exigido quando a unidade o ativa por LAW_REUS_ADDON_REQUIRED=1, até o Cloud passar a vendê-lo. */
export function reusAddonRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LAW_REUS_ADDON_REQUIRED === '1';
}

export function registerProcessPeopleRoutes(app: FastifyInstance, pool: Pool, find: FindProcess, isValidCnj: (cnj: string) => boolean,
  modules: ModuleAccessService = new ModuleAccessService(pool)): ProcessPeopleService {
  const service = new ProcessPeopleService(pool);
  const session = (request: FastifyRequest) => (request as FastifyRequest & { lawSession: LawSession }).lawSession;
  const defendantsEnabled = async (current: LawSession) => !reusAddonRequired() || (await modules.decide(current.tenant, 'pessoas.reus')).allowed;

  app.get<{ Params: { cnj: string } }>('/processes/:cnj/people', {
    schema: { params: cnjParams, response: { 200: lawProcessPeopleSchema } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization || !hasLawPermission(authorization, 'process.read') || !hasLawPermission(authorization, 'person.read')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session(request), authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    const result: LawProcessPeople = { ...(await service.list(session(request), process.id)), defendantsEnabled: await defendantsEnabled(session(request)) };
    return result;
  });

  app.post<{ Params: { cnj: string }; Body: LawProcessPersonLink }>('/processes/:cnj/people', {
    schema: { params: cnjParams, body: lawProcessPersonLinkSchema, response: { 201: lawProcessPersonSchema } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization || !hasLawPermission(authorization, 'process.create') || !hasLawPermission(authorization, 'person.read')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session(request), authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    if (request.body.role === 'defendant' && !await defendantsEnabled(session(request))) {
      return reply.code(403).send({ error: 'module_not_in_plan', module: 'pessoas.reus' });
    }
    try {
      return reply.code(201).send(await service.link(session(request), process.id, request.body));
    } catch (error) {
      if (error instanceof ProcessPersonNotFoundError) return reply.code(404).send({ error: 'person_not_found' });
      if (error instanceof ProcessPersonAlreadyLinkedError) return reply.code(409).send({ error: 'person_already_linked' });
      if (error instanceof ProcessPersonFiscalDocumentRequiredError) return reply.code(422).send({ error: 'fiscal_document_required' });
      if (error instanceof ProcessDefendantUnderageError) return reply.code(422).send({ error: 'defendant_underage' });
      throw error;
    }
  });

  app.patch<{ Params: { cnj: string; personId: string }; Body: { role: LawProcessPersonRole } }>('/processes/:cnj/people/:personId', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cnj', 'personId'], properties: {
        cnj: { type: 'string', minLength: 1, maxLength: 25 }, personId: { type: 'string', minLength: 1, maxLength: 64 } } },
      body: { type: 'object', additionalProperties: false, required: ['role'], properties: { role: { type: 'string', enum: [...LAW_PROCESS_PERSON_ROLES] } } },
      response: { 200: lawProcessPersonSchema },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization || !hasLawPermission(authorization, 'process.create') || !hasLawPermission(authorization, 'person.read')) {
      return reply.code(403).send({ error: 'permission_denied' });
    }
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session(request), authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    if (request.body.role === 'defendant' && !await defendantsEnabled(session(request))) {
      return reply.code(403).send({ error: 'module_not_in_plan', module: 'pessoas.reus' });
    }
    try {
      return await service.changeRole(session(request), process.id, request.params.personId, request.body.role);
    } catch (error) {
      if (error instanceof ProcessPersonLinkNotFoundError) return reply.code(404).send({ error: 'link_not_found' });
      if (error instanceof ProcessDefendantUnderageError) return reply.code(422).send({ error: 'defendant_underage' });
      throw error;
    }
  });

  app.delete<{ Params: { cnj: string; personId: string } }>('/processes/:cnj/people/:personId', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['cnj', 'personId'], properties: {
      cnj: { type: 'string', minLength: 1, maxLength: 25 }, personId: { type: 'string', minLength: 1, maxLength: 64 } } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const authorization = await app.authorizationService.resolve(session(request));
    if (!authorization || !hasLawPermission(authorization, 'process.create')) return reply.code(403).send({ error: 'permission_denied' });
    if (!isValidCnj(request.params.cnj)) return reply.code(422).send({ error: 'invalid_cnj' });
    const process = await find(session(request), authorization.role, request.params.cnj);
    if (!process) return reply.code(404).send({ error: 'process_not_found' });
    try { await service.unlink(session(request), process.id, request.params.personId); return reply.code(204).send(); } catch (error) {
      if (error instanceof ProcessPersonLinkNotFoundError) return reply.code(404).send({ error: 'link_not_found' });
      throw error;
    }
  });

  return service;
}
