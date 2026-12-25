import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const UNIT_DIRECTORY_PATH = '/internal/unit-directory';

/** Limite de segurança da resposta; bem acima do número de unidades que a plataforma atende. */
const MAX_UNITS = 1000;

/** HMAC-SHA256 de carimbo, identificador de uso único, método, caminho e emissor. */
export function unitDirectorySignature(secret: string, timestamp: string, nonce: string, issuer: string): string {
  return createHmac('sha256', secret).update([timestamp, nonce, 'POST', UNIT_DIRECTORY_PATH, issuer].join('\n')).digest('hex');
}

function verifySignature(secret: string, timestamp: string, nonce: string, signature: string, issuer: string, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(unitDirectorySignature(secret, timestamp, nonce, issuer), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Endpoint interno consultado pelo Fokus Cloud para ligar uma unidade da empresa a uma do Law: as unidades ativas, pelo nome.
 * O número de pessoas com acesso ajuda a não ligar a unidade errada. Nenhuma pessoa, processo ou conteúdo sai do Law.
 */
export function registerUnitDirectoryRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a UNIT_DIRECTORY_PATH.
  app.post('/internal/unit-directory', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const issuer = (request.body as { issuer?: unknown } | null)?.issuer;
    if (issuer !== options.issuer || !verifySignature(options.secret, timestamp, nonce, signature, options.issuer, now())) {
      return reply.code(401).send({ error: 'invalid_unit_directory_query' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_unit_directory_query' });
    const [rows] = await pool.execute<Array<RowDataPacket & { organization_id: string; unit_id: string; name: string; organization: string; people: number | string }>>(
      `SELECT unit.organization_id, unit.unit_id, unit.display_name AS name, organization.display_name AS organization,
          (SELECT COUNT(DISTINCT assignment.issuer, assignment.subject) FROM law_user_unit_assignments assignment
            WHERE assignment.organization_id = unit.organization_id AND assignment.unit_id = unit.unit_id AND assignment.status = 'active') AS people
        FROM law_units unit
        JOIN law_organizations organization ON organization.organization_id = unit.organization_id
        WHERE unit.status = 'active' AND organization.status = 'active'
        ORDER BY organization.display_name, unit.display_name, unit.unit_id
        LIMIT ${MAX_UNITS}`, []);
    return reply.header('Cache-Control', 'no-store').code(200).send({
      units: rows.map((row) => ({ unit: `${row.organization_id}/${row.unit_id}`, name: row.name, organization: row.organization, people: Number(row.people) })),
    });
  });
}
