import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const SUPPORT_TICKET_ACCESSES_PATH = '/internal/support-ticket-accesses';
export const MAX_TICKETS_PER_QUERY = 50;

export type SupportTicketAccessesRequest = { issuer: string; subject: string; tickets: string[] };

const SUBJECT_PATTERN = /^[A-Za-z0-9_-]{1,255}$/;
const TICKET_PATTERN = /^[A-Za-z0-9_.:-]{3,40}$/;

/** HMAC-SHA256 de carimbo, identificador de uso único, método, caminho, emissor, conta e chamados separados por vírgula. */
export function supportTicketAccessesSignature(secret: string, timestamp: string, nonce: string, request: SupportTicketAccessesRequest): string {
  return createHmac('sha256', secret)
    .update([timestamp, nonce, 'POST', SUPPORT_TICKET_ACCESSES_PATH, request.issuer, request.subject, request.tickets.join(',')].join('\n'))
    .digest('hex');
}

function verifySignature(secret: string, timestamp: string, nonce: string, signature: string, request: SupportTicketAccessesRequest, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(supportTicketAccessesSignature(secret, timestamp, nonce, request), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function parseSupportTicketAccessesBody(body: unknown, expectedIssuer: string): SupportTicketAccessesRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, subject, tickets } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || typeof subject !== 'string' || !SUBJECT_PATTERN.test(subject)) return null;
  if (!Array.isArray(tickets) || tickets.length === 0 || tickets.length > MAX_TICKETS_PER_QUERY) return null;
  if (!tickets.every((ticket): ticket is string => typeof ticket === 'string' && TICKET_PATTERN.test(ticket))) return null;
  return { issuer: expectedIssuer, subject, tickets };
}

/**
 * Endpoint interno consultado pelo Fokus Cloud para mostrar, em cada chamado, quantas entradas de suporte a pessoa
 * já usou e qual é o limite (ADR-0003). Só leitura: quem conta e recusa é o portão de chamados, ao abrir a sessão.
 */
export function registerSupportTicketAccessesRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; accessLimit: number; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a SUPPORT_TICKET_ACCESSES_PATH.
  app.post('/internal/support-ticket-accesses', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const parsed = parseSupportTicketAccessesBody(request.body, options.issuer);
    if (!parsed || !verifySignature(options.secret, timestamp, nonce, signature, parsed, now())) {
      return reply.code(401).send({ error: 'invalid_support_ticket_query' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_support_ticket_query' });
    const [rows] = await pool.execute<Array<RowDataPacket & { organization_id: string; unit_id: string; ticket_id: string; access_count: number }>>(
      `SELECT organization_id, unit_id, ticket_id, access_count FROM law_support_tickets
        WHERE issuer = ? AND subject = ? AND ticket_id IN (${parsed.tickets.map(() => '?').join(', ')})`,
      [parsed.issuer, parsed.subject, ...parsed.tickets]);
    return reply.header('Cache-Control', 'no-store').code(200).send({
      limit: options.accessLimit,
      accesses: rows.map((row) => ({ organization_id: row.organization_id, unit_id: row.unit_id, ticket: row.ticket_id, count: Number(row.access_count) })),
    });
  });
}
