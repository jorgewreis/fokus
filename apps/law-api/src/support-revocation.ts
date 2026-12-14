import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, ResultSetHeader } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const SUPPORT_REVOCATION_PATH = '/internal/support-revocations';

export type SupportRevocationRequest = { issuer: string; subject: string };

const SUBJECT_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;

/** HMAC-SHA256 de carimbo, identificador de uso único, método, caminho, emissor e conta (o mesmo modelo da projeção). */
export function supportRevocationSignature(secret: string, timestamp: string, nonce: string, request: SupportRevocationRequest): string {
  return createHmac('sha256', secret)
    .update([timestamp, nonce, 'POST', SUPPORT_REVOCATION_PATH, request.issuer, request.subject].join('\n'))
    .digest('hex');
}

export function verifySupportRevocationSignature(secret: string, timestamp: string, nonce: string, signature: string, request: SupportRevocationRequest, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(supportRevocationSignature(secret, timestamp, nonce, request), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function parseSupportRevocationBody(body: unknown, expectedIssuer: string): SupportRevocationRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, subject } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || typeof subject !== 'string' || !SUBJECT_PATTERN.test(subject)) return null;
  return { issuer: expectedIssuer, subject };
}

/**
 * Endpoint interno chamado pelo Fokus Cloud quando o administrador da plataforma perde a autoridade de suporte
 * (desvínculo da conta, bloqueio, desativação, troca de perfil ou redefinição do segundo fator). REI-791, I4.
 *
 * Apaga só as sessões de suporte da conta: a sessão comum, se houver, segue as regras dela. A sessão é lida
 * do banco a cada requisição, então a próxima chamada da sessão apagada já recebe 401.
 */
export function registerSupportRevocationRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a SUPPORT_REVOCATION_PATH.
  app.post('/internal/support-revocations', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const parsed = parseSupportRevocationBody(request.body, options.issuer);
    if (!parsed || !verifySupportRevocationSignature(options.secret, timestamp, nonce, signature, parsed, now())) {
      return reply.code(401).send({ error: 'invalid_support_revocation' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_support_revocation' });
    const [result] = await pool.execute<ResultSetHeader>('DELETE FROM law_support_sessions WHERE issuer = ? AND subject = ?', [parsed.issuer, parsed.subject]);
    request.log.info({ sessions: result.affectedRows }, 'support sessions revoked by the Fokus Cloud');
    return reply.code(200).send({ status: 'revoked', sessions: result.affectedRows });
  });
}
