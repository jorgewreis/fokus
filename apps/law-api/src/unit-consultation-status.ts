import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const UNIT_CONSULTATION_STATUS_PATH = '/internal/unit-consultation-status';
export const MAX_UNITS_PER_QUERY = 100;

/** Cada unidade vem como `organizacao/unidade`. */
export type UnitConsultationStatusRequest = { issuer: string; units: string[] };

const UNIT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/;

/** HMAC-SHA256 de carimbo, identificador de uso único, método, caminho, emissor e unidades separadas por vírgula. */
export function unitConsultationStatusSignature(secret: string, timestamp: string, nonce: string, request: UnitConsultationStatusRequest): string {
  return createHmac('sha256', secret)
    .update([timestamp, nonce, 'POST', UNIT_CONSULTATION_STATUS_PATH, request.issuer, request.units.join(',')].join('\n'))
    .digest('hex');
}

function verifySignature(secret: string, timestamp: string, nonce: string, signature: string, request: UnitConsultationStatusRequest, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(unitConsultationStatusSignature(secret, timestamp, nonce, request), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function parseUnitConsultationStatusBody(body: unknown, expectedIssuer: string): UnitConsultationStatusRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, units } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || !Array.isArray(units) || units.length === 0 || units.length > MAX_UNITS_PER_QUERY) return null;
  if (!units.every((unit): unit is string => typeof unit === 'string' && UNIT_PATTERN.test(unit))) return null;
  return { issuer: expectedIssuer, units };
}

/**
 * Endpoint interno consultado pelo Fokus Cloud para o quadro de saúde: quantas consultas ao DataJud e ao DJEN esperam ou
 * falharam em cada unidade. Só leitura e só números: nenhum processo, parte ou conteúdo sai do Law (REI-166).
 */
export function registerUnitConsultationStatusRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; workerEnabled: boolean; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a UNIT_CONSULTATION_STATUS_PATH.
  app.post('/internal/unit-consultation-status', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const parsed = parseUnitConsultationStatusBody(request.body, options.issuer);
    if (!parsed || !verifySignature(options.secret, timestamp, nonce, signature, parsed, now())) {
      return reply.code(401).send({ error: 'invalid_consultation_status_query' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_consultation_status_query' });
    const [rows] = await pool.execute<Array<RowDataPacket & { organization_id: string; unit_id: string; waiting: string; failed: string; oldest_waiting_at: Date | null }>>(
      `SELECT organization_id, unit_id, SUM(status IN ('pending', 'running')) AS waiting, SUM(status = 'failed') AS failed,
          MIN(CASE WHEN status IN ('pending', 'running') THEN requested_at END) AS oldest_waiting_at
        FROM law_court_consultations
        WHERE (organization_id, unit_id) IN (${parsed.units.map(() => '(?, ?)').join(', ')})
        GROUP BY organization_id, unit_id`,
      parsed.units.flatMap((unit) => unit.split('/')));
    const found = new Map(rows.map((row) => [`${row.organization_id}/${row.unit_id}`, row]));
    return reply.header('Cache-Control', 'no-store').code(200).send({
      worker_enabled: options.workerEnabled,
      units: parsed.units.map((unit) => {
        const row = found.get(unit);
        return { unit, waiting: Number(row?.waiting ?? 0), failed: Number(row?.failed ?? 0), oldest_waiting_at: row?.oldest_waiting_at?.toISOString() ?? null };
      }),
    });
  });
}
