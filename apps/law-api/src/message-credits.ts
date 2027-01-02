import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TenantContext } from '@fokus/auth';
import { lawMessageCreditsSchema, type LawMessageCredits } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ChannelError, UNCERTAIN, deliversNotices, readMessagingConfig, type ChannelAdapter, type MessageChannel, type MessagingConfig } from './channels.js';
import { retryingDeadlock } from './deadlock-retry.js';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { lawContext } from './permission-gate.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';
import { addCivilDays, unitTimeZones, zonedDay, zonedDayStart } from './unit-time-zone.js';

/**
 * Créditos pré-pagos dos canais pagos (Jorge, 01/01/2027). O Fokus Cloud vende ou concede; o Law guarda o saldo da unidade, debita um
 * crédito antes de cada envio e o devolve se a mensagem não sair. Sem saldo, o canal não envia: o sino e o e-mail continuam.
 */
const PAID_CHANNELS: ReadonlySet<MessageChannel> = new Set(['whatsapp']);

type Unit = Pick<TenantContext, 'organizationId' | 'unitId'>;

async function inTransaction<T>(pool: Pool, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  return retryingDeadlock(async () => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  });
}

/** O crédito vencido continua registrado, mas não vale mais. */
export const LIVE_CREDIT_SQL = '(expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP(3))';

/** Sem conferência positiva do modelo de mensagem neste prazo, o envio para: uma falha de consulta não pode virar cobrança de outra categoria. */
const APPROVAL_HOURS = 24;
/** O modelo está aprovado na Meta e o envio não está suspenso (whatsapp.ts). */
export const WHATSAPP_READY_SQL = `EXISTS (SELECT 1 FROM law_whatsapp_state WHERE state_id = 1 AND paused_at IS NULL AND approved_at > CURRENT_TIMESTAMP(3) - INTERVAL ${APPROVAL_HOURS} HOUR)`;

/** A pessoa recebe pelo WhatsApp nesta unidade: a equipe toda, ou ela foi escolhida. Lê `st`, de law_whatsapp_settings; os parâmetros são emissor e conta. */
export const WHATSAPP_ALLOWED_SQL = `(st.audience = 'all' OR EXISTS (SELECT 1 FROM law_whatsapp_members AS chosen WHERE chosen.organization_id = st.organization_id AND chosen.unit_id = st.unit_id AND chosen.issuer = ? AND chosen.subject = ?))`;

/**
 * O canal pode mandar um aviso a esta pessoa agora. O pago exige o canal ligado na unidade, a pessoa entre quem recebe, saldo, modelo aprovado e menos mensagens nas últimas
 * 24 horas do que o limite por pessoa. O resumo diário não conta no limite nem o dispensa: `reserved` guarda o lugar dele. Perguntado antes de reservar cada entrega, para a recusa não virar falha nem gastar
 * tentativa. A simulação não gasta crédito.
 */
export async function canSendNow(pool: Pick<Pool, 'execute'>, member: Unit & { issuer: string; subject: string }, adapter: ChannelAdapter, reserved = 0): Promise<boolean> {
  if (adapter.noticeReady === false) return false;
  if (adapter.simulated || !PAID_CHANNELS.has(adapter.channel)) return true;
  const unit = [member.organizationId, member.unitId];
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_whatsapp_settings AS st
    WHERE st.organization_id = ? AND st.unit_id = ? AND st.enabled = TRUE AND ${WHATSAPP_ALLOWED_SQL} AND ${WHATSAPP_READY_SQL}
      AND EXISTS (SELECT 1 FROM law_message_credit_grants AS g WHERE g.organization_id = st.organization_id AND g.unit_id = st.unit_id AND g.remaining > 0 AND ${LIVE_CREDIT_SQL})
      AND st.daily_limit > ? + (SELECT COUNT(*) FROM law_message_deliveries AS d WHERE d.organization_id = ? AND d.unit_id = ? AND d.issuer = ? AND d.subject = ? AND d.channel = ?
        AND d.notification_key NOT LIKE 'notice-digest:%' AND (d.status IN ('queued', 'sent') OR d.failure_code = '${UNCERTAIN}') AND d.created_at > CURRENT_TIMESTAMP(3) - INTERVAL 24 HOUR)`, [...unit, member.issuer, member.subject, reserved, ...unit, member.issuer, member.subject, adapter.channel]);
  return rows.length > 0;
}

/** Debita um crédito, do que vence primeiro; os que não vencem ficam por último. A nova tentativa de uma entrega já debitada usa o mesmo crédito. */
async function spend(pool: Pool, unit: Unit, channel: MessageChannel, deliveryId: string): Promise<boolean> {
  const scope = [unit.organizationId, unit.unitId];
  return inTransaction(pool, async (connection) => {
    const [open] = await connection.execute<RowDataPacket[]>(`SELECT use_id FROM law_message_credit_uses
      WHERE organization_id = ? AND unit_id = ? AND delivery_id = ? AND refunded_at IS NULL LIMIT 1`, [...scope, deliveryId]);
    if (open.length) return true;
    const [grants] = await connection.execute<Array<RowDataPacket & { grantId: string }>>(`SELECT grant_id AS grantId FROM law_message_credit_grants
      WHERE organization_id = ? AND unit_id = ? AND remaining > 0 AND ${LIVE_CREDIT_SQL} ORDER BY expires_at IS NULL, expires_at, granted_at, grant_id LIMIT 1 FOR UPDATE`, scope);
    const grant = grants[0];
    if (!grant) return false;
    await connection.execute('UPDATE law_message_credit_grants SET remaining = remaining - 1 WHERE organization_id = ? AND unit_id = ? AND grant_id = ?', [...scope, grant.grantId]);
    await connection.execute(`INSERT INTO law_message_credit_uses (grant_id, organization_id, unit_id, channel, delivery_id) VALUES (?, ?, ?, ?, ?)`,
      [grant.grantId, ...scope, channel, deliveryId]);
    return true;
  });
}

/** Devolve o crédito da entrega. Chamada de novo, não devolve outra vez. */
export async function refundCredit(pool: Pool, unit: Unit, deliveryId: string): Promise<void> {
  const scope = [unit.organizationId, unit.unitId];
  await inTransaction(pool, async (connection) => {
    const [open] = await connection.execute<Array<RowDataPacket & { useId: number; grantId: string }>>(`SELECT use_id AS useId, grant_id AS grantId FROM law_message_credit_uses
      WHERE organization_id = ? AND unit_id = ? AND delivery_id = ? AND refunded_at IS NULL LIMIT 1`, [...scope, deliveryId]);
    if (!open[0]) return;
    // Na mesma ordem do débito (concessão, depois uso), para as duas operações não esperarem uma pela outra.
    await connection.execute('SELECT grant_id FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ? AND grant_id = ? FOR UPDATE', [...scope, open[0].grantId]);
    const [changed] = await connection.execute<ResultSetHeader>(`UPDATE law_message_credit_uses SET refunded_at = CURRENT_TIMESTAMP(3)
      WHERE organization_id = ? AND unit_id = ? AND use_id = ? AND refunded_at IS NULL`, [...scope, open[0].useId]);
    if (changed.affectedRows !== 1) return;
    await connection.execute('UPDATE law_message_credit_grants SET remaining = remaining + 1 WHERE organization_id = ? AND unit_id = ? AND grant_id = ?', [...scope, open[0].grantId]);
  });
}

/** Envia pelo canal; no canal pago, debita antes e devolve se o envio falhar. */
export async function sendWithCredit<T>(pool: Pool, unit: Unit, channel: MessageChannel, deliveryId: string, send: () => Promise<T>): Promise<T> {
  if (!PAID_CHANNELS.has(channel)) return send();
  if (!await spend(pool, unit, channel, deliveryId)) throw new ChannelError(channel, 'no_credit');
  try {
    return await send();
  } catch (error) {
    // Resultado incerto: o crédito só volta quando a Meta informar a falha, ou em 24 horas sem notícia (refundUnsent).
    if (error instanceof ChannelError && error.code === UNCERTAIN) throw error;
    // Se a devolução falhar, vale o motivo do envio: refundUnsent a refaz depois.
    await refundCredit(pool, unit, deliveryId).catch(() => undefined);
    throw error;
  }
}

/** Depois disto, a entrega reservada que não terminou não será mais tentada. */
const ABANDONED_HOURS = 24;

/** Devolve, de hora em hora, o crédito de entrega que falhou sem devolução ou que ficou pelo meio, como numa queda do servidor. */
export async function refundUnsent(pool: Pool): Promise<number> {
  const [rows] = await pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; deliveryId: string }>>(`SELECT spent.organization_id AS organizationId, spent.unit_id AS unitId, spent.delivery_id AS deliveryId
    FROM law_message_credit_uses AS spent JOIN law_message_deliveries AS delivery ON delivery.delivery_id = spent.delivery_id
    WHERE spent.refunded_at IS NULL AND ((delivery.status = 'failed' AND (COALESCE(delivery.failure_code, '') <> '${UNCERTAIN}' OR delivery.finished_at < CURRENT_TIMESTAMP(3) - INTERVAL ${ABANDONED_HOURS} HOUR)) OR (delivery.status = 'queued' AND delivery.claimed_at < CURRENT_TIMESTAMP(3) - INTERVAL ${ABANDONED_HOURS} HOUR))
    ORDER BY spent.use_id LIMIT 500`);
  for (const row of rows) await refundCredit(pool, row, row.deliveryId);
  return rows.length;
}

const STATEMENT_DAYS = 90;
const HOUR_MS = 3_600_000;

type Totals = { balance: number; granted: number };
async function totals(pool: Pick<Pool, 'execute'>, unit: Unit): Promise<Totals> {
  const [rows] = await pool.execute<Array<RowDataPacket & { balance: string | null; granted: string | null }>>(
    `SELECT SUM(IF(${LIVE_CREDIT_SQL}, remaining, 0)) AS balance, SUM(granted) AS granted FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ?`, [unit.organizationId, unit.unitId]);
  return { balance: Number(rows[0]?.balance ?? 0), granted: Number(rows[0]?.granted ?? 0) };
}

/** Saldo, próximo vencimento e extrato dos últimos 90 dias: o que entrou, venceu ou foi devolvido e, por dia da unidade, quantas mensagens saíram. Nunca por pessoa. */
export async function readMessageCredits(pool: Pool, unit: Unit, zone: string, now = new Date()): Promise<Omit<LawMessageCredits, 'sending'>> {
  const today = zonedDay(now, zone);
  const since = zonedDayStart(addCivilDays(today, 1 - STATEMENT_DAYS), zone);
  const scope = [unit.organizationId, unit.unitId];
  const [sums, [grants], [hours], [expiring]] = await Promise.all([
    totals(pool, unit),
    pool.execute<Array<RowDataPacket & { amount: number; kind: LawMessageCredits['entries'][number]['kind']; at: Date }>>(`SELECT granted AS amount, origin AS kind, granted_at AS at FROM law_message_credit_grants
      WHERE organization_id = ? AND unit_id = ? AND granted_at >= ?
      UNION ALL SELECT remaining, 'expired', expires_at FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ? AND remaining > 0 AND expires_at >= ? AND expires_at <= CURRENT_TIMESTAMP(3)
      UNION ALL SELECT revoked, 'refund', revoked_at FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ? AND revoked > 0 AND revoked_at >= ?`, [...scope, since, ...scope, since, ...scope, since]),
    pool.execute<Array<RowDataPacket & { hour: string; amount: number }>>(`SELECT FLOOR(UNIX_TIMESTAMP(used_at) / 3600) AS hour, COUNT(*) AS amount FROM law_message_credit_uses
      WHERE organization_id = ? AND unit_id = ? AND used_at >= ? AND refunded_at IS NULL GROUP BY hour`, [...scope, since]),
    pool.execute<Array<RowDataPacket & { amount: number; at: Date }>>(`SELECT remaining AS amount, expires_at AS at FROM law_message_credit_grants
      WHERE organization_id = ? AND unit_id = ? AND remaining > 0 AND expires_at > CURRENT_TIMESTAMP(3) ORDER BY expires_at`, scope),
  ]);
  const used = new Map<string, number>();
  for (const row of hours) {
    const day = zonedDay(new Date(Number(row.hour) * HOUR_MS), zone);
    used.set(day, (used.get(day) ?? 0) + Number(row.amount));
  }
  const last30 = addCivilDays(today, -29);
  const entries = [
    ...grants.map((row) => ({ day: zonedDay(row.at, zone), kind: row.kind, amount: Number(row.amount) })),
    ...[...used].map(([day, amount]) => ({ day, kind: 'use' as const, amount })),
  ].sort((a, b) => b.day.localeCompare(a.day) || a.kind.localeCompare(b.kind));
  const next = expiring[0] ? zonedDay(expiring[0].at, zone) : null;
  const nextExpiry = next === null ? null : { day: next, amount: expiring.reduce((total, row) => total + (zonedDay(row.at, zone) === next ? Number(row.amount) : 0), 0) };
  return { ...sums, nextExpiry, usedLast30Days: [...used].reduce((total, [day, amount]) => total + (day >= last30 ? amount : 0), 0), entries };
}

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const MESSAGE_CREDITS_PATH = '/internal/message-credits';
/** O conteúdo viaja em base64 e é assinado como veio, como o do resumo da unidade. */
export type MessageCreditsEnvelope = { issuer: string; unit: string; payload: string };
type Grant = { id: string; amount: number; origin: 'courtesy' | 'top_up' | 'monthly'; grantedAt: Date; expiresAt: Date | null };

const UNIT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/;
const GRANT_ID_PATTERN = /^LMC-[0-9A-HJKMNP-TV-Z]{26}$/;
export const MAX_GRANTS_PER_REQUEST = 50;
/** Trava contra erro de digitação ou defeito no Cloud; o limite de cada cortesia é bem menor e fica lá. */
const MAX_GRANT = 100_000;
/** O último instante que uma coluna TIMESTAMP guarda. */
const MAX_TIMESTAMP = 2_147_483_647_000;

export function messageCreditsSignature(secret: string, timestamp: string, nonce: string, envelope: MessageCreditsEnvelope): string {
  return createHmac('sha256', secret).update([timestamp, nonce, 'POST', MESSAGE_CREDITS_PATH, envelope.issuer, envelope.unit, envelope.payload].join('\n')).digest('hex');
}

function verified(secret: string, timestamp: string, nonce: string, signature: string, envelope: MessageCreditsEnvelope, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS || !INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(messageCreditsSignature(secret, timestamp, nonce, envelope), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function parseEnvelope(body: unknown, expectedIssuer: string): MessageCreditsEnvelope | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, unit, payload } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || typeof unit !== 'string' || !UNIT_PATTERN.test(unit) || typeof payload !== 'string' || payload.length > 20_000) return null;
  return { issuer: expectedIssuer, unit, payload };
}

/** Concessões novas e, por identificador, compras devolvidas. A comprada sempre tem vencimento; a cortesia, nunca. */
function parsePayload(payload: string): { grants: Grant[]; revocations: string[] } | null {
  let raw: unknown;
  try { raw = JSON.parse(Buffer.from(payload, 'base64').toString('utf8')); } catch { return null; }
  const { grants: list, revocations = [] } = (raw ?? {}) as { grants?: unknown; revocations?: unknown };
  if (!Array.isArray(list) || list.length > MAX_GRANTS_PER_REQUEST || !Array.isArray(revocations) || revocations.length > MAX_GRANTS_PER_REQUEST
    || !revocations.every((id) => typeof id === 'string' && GRANT_ID_PATTERN.test(id))) return null;
  const grants: Grant[] = [];
  for (const item of list as unknown[]) {
    const { id, amount, origin, granted_at: grantedAt, expires_at: expiresAt } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || !GRANT_ID_PATTERN.test(id) || !Number.isSafeInteger(amount) || (amount as number) < 1 || (amount as number) > MAX_GRANT
      || (origin !== 'courtesy' && origin !== 'top_up' && origin !== 'monthly') || !Number.isSafeInteger(grantedAt) || (grantedAt as number) <= 0
      || (origin === 'courtesy' ? expiresAt !== undefined : !Number.isSafeInteger(expiresAt) || (expiresAt as number) <= (grantedAt as number) || (expiresAt as number) > MAX_TIMESTAMP)) return null;
    grants.push({ id, amount: amount as number, origin, grantedAt: new Date(grantedAt as number), expiresAt: expiresAt === undefined ? null : new Date(expiresAt as number) });
  }
  return { grants, revocations: revocations as string[] };
}

/** Retira o que restou de uma compra devolvida e diz quanto era. Repetida, devolve a mesma resposta. Nulo: a unidade não tem essa concessão. */
async function revoke(pool: Pool, unit: Unit, grantId: string): Promise<number | null> {
  const scope = [unit.organizationId, unit.unitId, grantId];
  return inTransaction(pool, async (connection) => {
    const [rows] = await connection.execute<Array<RowDataPacket & { remaining: number; revoked: number | null }>>('SELECT remaining, revoked FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ? AND grant_id = ? FOR UPDATE', scope);
    if (!rows[0]) return null;
    if (rows[0].revoked !== null) return Number(rows[0].revoked);
    await connection.execute('UPDATE law_message_credit_grants SET revoked = remaining, remaining = 0, revoked_at = CURRENT_TIMESTAMP(3) WHERE organization_id = ? AND unit_id = ? AND grant_id = ?', scope);
    return Number(rows[0].remaining);
  });
}

/**
 * Endpoint interno chamado pelo Fokus Cloud: recebe as concessões e as devoluções que o Law ainda não confirmou e devolve o saldo. O identificador
 * vem do Cloud: repetir o envio não soma nem retira de novo. Listas vazias só consultam. Nenhum dado de processo ou de pessoa passa por aqui.
 */
export function registerMessageCreditIngestRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a MESSAGE_CREDITS_PATH.
  app.post('/internal/message-credits', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const envelope = parseEnvelope(request.body, options.issuer);
    if (!envelope || !verified(options.secret, timestamp, nonce, String(request.headers['x-fokus-signature'] ?? ''), envelope, now())) {
      return reply.code(401).send({ error: 'invalid_message_credits' });
    }
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_message_credits' });
    const parsed = parsePayload(envelope.payload);
    if (!parsed) return reply.code(422).send({ error: 'invalid_message_credits_payload' });
    const [organizationId, unitId] = envelope.unit.split('/') as [string, string];
    const [units] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_units WHERE organization_id = ? AND unit_id = ?', [organizationId, unitId]);
    if (!units.length) return reply.code(422).send({ error: 'unit_not_found' });
    for (const grant of parsed.grants) {
      await pool.execute(`INSERT INTO law_message_credit_grants (grant_id, organization_id, unit_id, origin, granted, remaining, granted_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE grant_id = law_message_credit_grants.grant_id`, [grant.id, organizationId, unitId, grant.origin, grant.amount, grant.amount, grant.grantedAt, grant.expiresAt]);
    }
    const revoked: Record<string, number> = {};
    for (const id of parsed.revocations) {
      const credits = await revoke(pool, { organizationId, unitId }, id);
      if (credits !== null) revoked[id] = credits;
    }
    return reply.header('Cache-Control', 'no-store').code(200).send({ ...await totals(pool, { organizationId, unitId }), revoked });
  });
}

/** Saldo e extrato, para quem consulta a assinatura. */
export function registerMessageCreditRoutes(app: FastifyInstance, pool: Pool, messaging: Pick<MessagingConfig, 'adapters'> = readMessagingConfig(process.env)): void {
  const zones = unitTimeZones(pool);
  app.get('/unit/message-credits', { schema: { response: { 200: lawMessageCreditsSchema } }, config: { permission: 'subscription.read' } }, async (request) => {
    const { session } = lawContext(request);
    return { sending: deliversNotices(messaging.adapters, 'whatsapp'), ...await readMessageCredits(pool, session.tenant, await zones.zoneOf(session.tenant)) };
  });
}
