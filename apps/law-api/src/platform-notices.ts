import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { LAW_PLATFORM_NOTICE_KINDS, type LawPlatformNotice, type LawPlatformNoticeKind } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const PLATFORM_NOTICES_PATH = '/internal/platform-notices';

const MAX_UNITS = 500;
/** Mais de três faixas empurrariam o trabalho para fora da tela. */
const MAX_VISIBLE = 3;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** `units` nulo vale para todas as unidades; os instantes vão em milissegundos. */
export type PlatformNoticeBody = {
  issuer: string; id: string; kind: LawPlatformNoticeKind; starts_at: number; ends_at: number; units: string[] | null; message: string;
};

const ID_PATTERN = /^[A-Za-z0-9_]{1,40}$/;
const UNIT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/;
/** Uma linha só: o texto entra na assinatura, em que a quebra de linha separa os campos. */
const MESSAGE_PATTERN = /^[^\p{Cc}\u2028\u2029]{10,240}$/u;

/** HMAC-SHA256 de carimbo, identificador de uso único, método, caminho e campos do aviso; todas as unidades viram "*". */
export function platformNoticeSignature(secret: string, timestamp: string, nonce: string, notice: PlatformNoticeBody): string {
  return createHmac('sha256', secret)
    .update([timestamp, nonce, 'POST', PLATFORM_NOTICES_PATH, notice.issuer, notice.id, notice.kind, notice.starts_at, notice.ends_at, notice.units?.join(',') ?? '*', notice.message].join('\n'))
    .digest('hex');
}

function verifySignature(secret: string, timestamp: string, nonce: string, signature: string, notice: PlatformNoticeBody, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(platformNoticeSignature(secret, timestamp, nonce, notice), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const isInstant = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

function parseBody(body: unknown, expectedIssuer: string): PlatformNoticeBody | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, id, kind, starts_at: startsAt, ends_at: endsAt, units, message } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || typeof id !== 'string' || !ID_PATTERN.test(id)) return null;
  if (!(LAW_PLATFORM_NOTICE_KINDS as readonly unknown[]).includes(kind) || !isInstant(startsAt) || !isInstant(endsAt)) return null;
  if (typeof message !== 'string' || !MESSAGE_PATTERN.test(message)) return null;
  if (units !== null && (!Array.isArray(units) || units.length === 0 || units.length > MAX_UNITS
    || !units.every((unit) => typeof unit === 'string' && UNIT_PATTERN.test(unit)))) return null;
  return { issuer: expectedIssuer, id, kind: kind as LawPlatformNoticeKind, starts_at: startsAt, ends_at: endsAt, units: units as string[] | null, message };
}

/**
 * Endpoint interno pelo qual o Fokus Cloud publica, corrige o alcance ou encerra um aviso da faixa do topo. Encerrar é
 * reenviar o aviso com o fim no passado. Idempotente: vale sempre o envio de carimbo mais novo.
 */
export function registerPlatformNoticeRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a PLATFORM_NOTICES_PATH.
  app.post('/internal/platform-notices', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const notice = parseBody(request.body, options.issuer);
    if (!notice || !verifySignature(options.secret, timestamp, nonce, signature, notice, now())) {
      return reply.code(401).send({ error: 'invalid_platform_notice' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_platform_notice' });
    // A revisão é a última atribuição: o MySQL avalia na ordem, e as anteriores precisam comparar com o valor antigo.
    await pool.execute(`INSERT INTO law_platform_notices (notice_id, kind, message, units, starts_at_ms, ends_at_ms, revision)
      VALUES (?, ?, ?, ?, ?, ?, ?) AS sent ON DUPLICATE KEY UPDATE
        kind = IF(sent.revision > law_platform_notices.revision, sent.kind, law_platform_notices.kind),
        message = IF(sent.revision > law_platform_notices.revision, sent.message, law_platform_notices.message),
        units = IF(sent.revision > law_platform_notices.revision, sent.units, law_platform_notices.units),
        starts_at_ms = IF(sent.revision > law_platform_notices.revision, sent.starts_at_ms, law_platform_notices.starts_at_ms),
        ends_at_ms = IF(sent.revision > law_platform_notices.revision, sent.ends_at_ms, law_platform_notices.ends_at_ms),
        revision = GREATEST(sent.revision, law_platform_notices.revision)`,
    [notice.id, notice.kind, notice.message, notice.units && JSON.stringify(notice.units), notice.starts_at, notice.ends_at, Number(timestamp)]);
    return reply.code(204).send();
  });
}

/** Avisos no período marcado que valem para a unidade da sessão, do que começou antes para o mais recente. */
export async function activePlatformNotices(db: Pick<Pool, 'execute'>, tenant: { organizationId: string; unitId: string }, now = Date.now()): Promise<LawPlatformNotice[]> {
  const [rows] = await db.execute<Array<RowDataPacket & LawPlatformNotice>>(
    `SELECT notice_id AS id, kind, message FROM law_platform_notices
      WHERE starts_at_ms <= ? AND ends_at_ms > ? AND (units IS NULL OR JSON_CONTAINS(units, JSON_QUOTE(?)))
      ORDER BY starts_at_ms, notice_id LIMIT ${MAX_VISIBLE}`, [now, now, `${tenant.organizationId}/${tenant.unitId}`]);
  return rows.map(({ id, kind, message }) => ({ id, kind, message }));
}

/** Apaga os avisos encerrados há mais de 30 dias; o histórico completo fica no Cloud. Roda na limpeza periódica de sessões. */
export async function deleteEndedPlatformNotices(pool: Pool, now: number): Promise<number> {
  const [result] = await pool.execute('DELETE FROM law_platform_notices WHERE ends_at_ms < ?', [now - RETENTION_MS]);
  return (result as { affectedRows?: number }).affectedRows ?? 0;
}
