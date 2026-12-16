import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { LAW_PROJECTED_ROLES } from '@fokus/contracts';
import { lockOrganizationUnit } from './production-policy-lock.js';
import { recordAudit } from './audit-log.js';
import { endUnitSessions } from './session-end.js';
import { addCivilDays, safeTimeZone, zonedDayStart } from './unit-time-zone.js';
import { hasOtherActiveAdministrator, isActiveAdministrator } from './unit-administrators.js';

/**
 * Papéis do Law aceitos na projeção, do catálogo de papéis (REI-838): os que têm perfil correspondente no Cloud. A
 * Magistrada é exclusiva do Law e não vem da projeção; o mapa do Cloud (LawUnitProjection::ROLE_MAP) é conferido em teste.
 */
export const PROJECTED_LAW_ROLES = LAW_PROJECTED_ROLES as readonly ('administrator' | 'lead' | 'server')[];
export type ProjectedLawRole = (typeof PROJECTED_LAW_ROLES)[number];

/** Tolerância para o carimbo de tempo da assinatura, em milissegundos. */
export const PROJECTION_MAX_SKEW_MS = 5 * 60 * 1000;

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const UNIT_PROJECTION_PATH = '/internal/unit-projections';

export type UnitProjectionRequest = {
  issuer: string;
  subject: string;
  organizationId: string;
  unitId: string;
  /** Papel do Law concedido. Nulo suspende a lotação sem apagar o histórico. */
  roleCode: ProjectedLawRole | null;
  /**
   * Ciclo de vida (REI-845): tipo de vínculo e último dia de validade da lotação, decididos no Cloud. Ausentes nas chamadas
   * de versões anteriores do Cloud, que seguem assinadas do jeito antigo; presentes (mesmo nulos), entram na assinatura.
   */
  lifecycle?: { bondType: string | null; validUntil: string | null };
};

/**
 * Assinatura HMAC-SHA256 dos campos canônicos, separados por quebra de linha. Cobre o carimbo de tempo, o identificador
 * de uso único, o método e o caminho (REI-791, I2), além dos campos do corpo.
 */
export function projectionSignature(secret: string, timestamp: string, nonce: string, request: UnitProjectionRequest): string {
  const fields = [timestamp, nonce, 'POST', UNIT_PROJECTION_PATH, request.issuer, request.subject, request.organizationId, request.unitId, request.roleCode ?? '-'];
  if (request.lifecycle) fields.push(request.lifecycle.bondType ?? '-', request.lifecycle.validUntil ?? '-');
  const canonical = fields.join('\n');
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

export function verifyProjectionSignature(secret: string, timestamp: string, nonce: string, signature: string, request: UnitProjectionRequest, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(projectionSignature(secret, timestamp, nonce, request), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const SUBJECT_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const SCOPE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const BOND_PATTERN = /^[a-z][a-z_]{0,23}$/;

/** Data civil válida no formato AAAA-MM-DD. */
export function isCivilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Fim do acesso: o início do dia seguinte ao último dia de validade, no fuso da unidade. */
export const accessEndsAt = (validUntil: string, zone: string): number => zonedDayStart(addCivilDays(validUntil, 1), safeTimeZone(zone)).getTime();

/** Valida o corpo antes de qualquer consulta ao banco. Retorna nulo quando algum campo não atende ao contrato. */
export function parseUnitProjectionBody(body: unknown, expectedIssuer: string): UnitProjectionRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, subject, organization_id: organizationId, unit_id: unitId, role_code: roleCode } = body as Record<string, unknown>;
  const record = body as Record<string, unknown>;
  let lifecycle: UnitProjectionRequest['lifecycle'];
  if ('valid_until' in record || 'bond_type' in record) {
    const bondType = record.bond_type ?? null;
    const validUntil = record.valid_until ?? null;
    if (bondType !== null && (typeof bondType !== 'string' || !BOND_PATTERN.test(bondType))) return null;
    if (validUntil !== null && !isCivilDate(validUntil)) return null;
    lifecycle = { bondType: bondType as string | null, validUntil: validUntil as string | null };
  }
  if (issuer !== expectedIssuer) return null;
  if (typeof subject !== 'string' || !SUBJECT_PATTERN.test(subject)) return null;
  if (typeof organizationId !== 'string' || !SCOPE_PATTERN.test(organizationId)) return null;
  if (typeof unitId !== 'string' || !SCOPE_PATTERN.test(unitId)) return null;
  if (roleCode !== null && !(PROJECTED_LAW_ROLES as readonly unknown[]).includes(roleCode)) return null;
  return { issuer: expectedIssuer, subject, organizationId, unitId, roleCode: roleCode as ProjectedLawRole | null, ...(lifecycle ? { lifecycle } : {}) };
}

/**
 * Endpoint interno chamado pelo Fokus Cloud no aceite do convite, sem sessão de usuário.
 * Só responde a chamadas com assinatura válida do segredo compartilhado, e grava de forma idempotente
 * a lotação e o papel, de modo que a repetição de uma chamada não altera o resultado.
 */
export function registerUnitProjectionRoutes(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);

  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a UNIT_PROJECTION_PATH.
  app.post('/internal/unit-projections', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const parsed = parseUnitProjectionBody(request.body, options.issuer);
    if (!parsed || !verifyProjectionSignature(options.secret, timestamp, nonce, signature, parsed, now())) {
      return reply.code(401).send({ error: 'invalid_projection' });
    }
    // Uma chamada capturada não pode ser repetida: o identificador só vale uma vez durante a janela de tolerância.
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) {
      return reply.code(409).send({ error: 'replayed_projection' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      if (!await lockOrganizationUnit(connection, parsed.organizationId, parsed.unitId)) {
        await connection.rollback();
        return reply.code(422).send({ error: 'unit_not_found' });
      }
      const [units] = await connection.execute<RowDataPacket[]>(
        'SELECT time_zone AS timeZone FROM law_units WHERE organization_id = ? AND unit_id = ? LIMIT 1', [parsed.organizationId, parsed.unitId]);
      if (!units.length) {
        await connection.rollback();
        return reply.code(422).send({ error: 'unit_not_found' });
      }

      const [before] = await connection.execute<RowDataPacket[]>(`SELECT a.status, r.role_code AS roleCode FROM law_user_unit_assignments AS a
        LEFT JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
        WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ? FOR UPDATE`,
      [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId]);
      const member = { issuer: parsed.issuer, subject: parsed.subject, organizationId: parsed.organizationId, unitId: parsed.unitId };
      const wasAdministrator = await isActiveAdministrator(connection, member);
      await connection.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
        VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status)`,
      [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId, parsed.roleCode ? 'active' : 'suspended']);
      if (parsed.lifecycle) {
        const endsAt = parsed.lifecycle.validUntil ? accessEndsAt(parsed.lifecycle.validUntil, String(units[0]!.timeZone ?? '')) : null;
        await connection.execute(`UPDATE law_user_unit_assignments SET bond_type = ?, valid_until = ?, access_ends_at_ms = ?
          WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
        [parsed.lifecycle.bondType, parsed.lifecycle.validUntil, endsAt, parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId]);
      }
      // Decisões 1 e 8 (REI-845): suspensão ou troca de papel encerra as sessões da pessoa nesta unidade na hora.
      const previous = before[0] as { status?: string; roleCode?: string | null } | undefined;
      const changedAccess = previous && (!parsed.roleCode || previous.status !== 'active' || (previous.roleCode ?? null) !== parsed.roleCode);
      const endedSessions = changedAccess ? await endUnitSessions(connection, parsed) : 0;

      if (parsed.roleCode) {
        // Quando a origem troca o papel, o perfil antigo que ela havia projetado sai; perfis extras permanecem.
        const [previous] = await connection.execute<RowDataPacket[]>(`SELECT role_code AS roleCode, profile_code AS profileCode
          FROM law_user_unit_roles WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? FOR UPDATE`,
        [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId]);
        if (previous[0] && previous[0].roleCode !== parsed.roleCode) {
          await connection.execute(`DELETE FROM law_user_unit_role_profiles WHERE issuer = ? AND subject = ?
            AND organization_id = ? AND unit_id = ? AND profile_key = ?`,
          [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId, previous[0].profileCode ?? previous[0].roleCode]);
        }
        await connection.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
          VALUES (?, ?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE role_code = VALUES(role_code), status = 'active'`,
        [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId, parsed.roleCode]);
        // A projeção da origem define o perfil principal; perfis extras cadastrados na unidade são preservados.
        await connection.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
          VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE role_code = VALUES(role_code)`,
        [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId, parsed.roleCode, parsed.roleCode]);
      } else {
        await connection.execute(`UPDATE law_user_unit_roles SET status = 'suspended'
          WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
        [parsed.issuer, parsed.subject, parsed.organizationId, parsed.unitId]);
      }

      // A unidade não fica sem administrador ativo: se a origem rebaixou ou suspendeu a última pessoa administradora, nada
      // é gravado. O Cloud só registra a falha; a administração continua com essa pessoa até outra assumir.
      if (wasAdministrator && !await isActiveAdministrator(connection, member) && !await hasOtherActiveAdministrator(connection, member)) {
        await connection.rollback();
        return reply.code(409).send({ error: 'last_administrator' });
      }

      // A auditoria exige que o ator tenha lotação na unidade (chave estrangeira); o ator é o próprio servidor projetado, já gravado acima.
      await recordAudit(connection, { organizationId: parsed.organizationId, unitId: parsed.unitId, issuer: parsed.issuer, subject: parsed.subject }, { action: 'authorization.unit.projected', resourceType: 'law_user_unit_role', resourceId: parsed.subject, data: { source: 'cloud_membership_acceptance', role: parsed.roleCode,
        ...(parsed.lifecycle ? { bondType: parsed.lifecycle.bondType, validUntil: parsed.lifecycle.validUntil } : {}), endedSessions } });

      await connection.commit();
      return reply.code(200).send({ status: parsed.roleCode ? 'active' : 'suspended', role: parsed.roleCode });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });
}
