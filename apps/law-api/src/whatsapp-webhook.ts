import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { UNCERTAIN } from './channels.js';
import { LawHttpError } from './http-errors.js';
import { refundCredit } from './message-credits.js';
import { MAX_DELIVERY_ATTEMPTS } from './messages.js';
import { pauseForMarketingCharge, receiveWhatsAppMessage, type WhatsAppConfig } from './whatsapp.js';

/**
 * Entrada da Meta (webhook do WhatsApp): mensagens das pessoas e situação do que foi enviado. Só vale com a assinatura da Meta sobre os bytes
 * recebidos. A Meta repete o que não receber 200, então todo tratamento pode rodar mais de uma vez sem efeito dobrado.
 */
const MAX_BYTES = 3 * 1024 * 1024;

export function whatsAppSignature(secret: string, body: Buffer): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}
function same(received: unknown, expected: string): boolean {
  if (typeof received !== 'string') return false;
  const [a, b] = [Buffer.from(received), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

type Inbound = { from?: unknown; from_user_id?: unknown; timestamp?: unknown; type?: unknown; text?: { body?: unknown } };
type Status = { status?: unknown; timestamp?: unknown; biz_opaque_callback_data?: unknown; pricing?: { category?: unknown }; errors?: Array<{ code?: unknown }> };
type Value = { metadata?: { phone_number_id?: unknown }; messages?: Inbound[]; statuses?: Status[] };

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : []);
const PHONE = /^\d{8,20}$/;
/** Identificador que a Meta dá a cada pessoa (BSUID); pode vir sozinho quando ela esconde o telefone. */
const USER_ID = /^[A-Z]{2}\.[A-Za-z0-9.]{1,140}$/;
const matching = (value: unknown, pattern: RegExp): string | null => (typeof value === 'string' && pattern.test(value) ? value : null);
/** A Meta manda o instante em segundos; sem ele, vale o de agora. */
const instantOf = (value: unknown, now: number): number => (/^\d{9,11}$/.test(String(value)) ? Math.min(Number(value) * 1000, now) : now);
/** Situação mais antiga que isto é repetição atrasada: não suspende o envio outra vez. */
const STALE_MS = 24 * 60 * 60 * 1000;
const SIGNATURE = /^sha256=[0-9a-f]{64}$/;
const DELIVERY = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

async function memberOf(pool: Pool, deliveryId: string): Promise<{ organizationId: string; unitId: string; issuer: string; subject: string } | undefined> {
  const [rows] = await pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; issuer: string; subject: string }>>(`SELECT organization_id AS organizationId, unit_id AS unitId, issuer, subject FROM law_message_deliveries
    WHERE delivery_id = ? AND channel = 'whatsapp'`, [deliveryId]);
  return rows[0];
}

/** A Meta avisou que a mensagem não chegou: a entrega vira falha, sem nova tentativa, e o crédito volta. */
async function fail(pool: Pool, deliveryId: string, code: unknown): Promise<void> {
  const unit = await memberOf(pool, deliveryId);
  if (!unit) return;
  const failureCode = Number.isSafeInteger(code) ? `wa_${String(code)}` : 'wa_failed';
  const [changed] = await pool.execute<ResultSetHeader>(`UPDATE law_message_deliveries SET status = 'failed', failure_code = ?, attempts = ?, finished_at = CURRENT_TIMESTAMP(3)
    WHERE organization_id = ? AND unit_id = ? AND delivery_id = ? AND (status IN ('queued', 'sent') OR failure_code = '${UNCERTAIN}')`, [failureCode, MAX_DELIVERY_ATTEMPTS, unit.organizationId, unit.unitId, deliveryId]);
  if (changed.affectedRows === 1) await recordAudit(pool, unit, { action: 'message.sent', resourceType: 'message_delivery', resourceId: deliveryId, data: { status: 'failed', failureCode } });
  await refundCredit(pool, unit, deliveryId);
}

/** A Meta confirmou a mensagem. Importa quando a resposta do envio se perdeu ou ainda não voltou: a entrega não fica incerta, e o crédito fica gasto. */
async function confirm(pool: Pool, deliveryId: string): Promise<void> {
  const [changed] = await pool.execute<ResultSetHeader>(`UPDATE law_message_deliveries SET status = 'sent', failure_code = NULL, finished_at = CURRENT_TIMESTAMP(3) WHERE delivery_id = ? AND channel = 'whatsapp'
    AND (status = 'queued' OR (status = 'failed' AND failure_code = '${UNCERTAIN}'))`, [deliveryId]);
  if (changed.affectedRows !== 1) return;
  const delivery = await memberOf(pool, deliveryId);
  if (delivery) await recordAudit(pool, delivery, { action: 'message.sent', resourceType: 'message_delivery', resourceId: deliveryId, data: { status: 'sent', failureCode: null } });
}

export function registerWhatsAppWebhook(app: FastifyInstance, pool: Pool, config: Pick<WhatsAppConfig, 'appSecret' | 'verifyToken' | 'phoneNumberId'>, now: () => number = Date.now): void {
  // Conferência do endereço, feita pela Meta ao cadastrá-lo.
  app.get('/webhooks/whatsapp', { config: { auth: 'public' } }, async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const challenge = query['hub.challenge'];
    if (query['hub.mode'] !== 'subscribe' || !same(query['hub.verify_token'], config.verifyToken) || typeof challenge !== 'string' || !/^[\w-]{1,200}$/.test(challenge)) {
      return reply.code(403).send({ error: 'invalid_verification' });
    }
    return reply.type('text/plain; charset=utf-8').send(challenge);
  });

  app.post('/webhooks/whatsapp', {
    config: { auth: 'public' }, bodyLimit: MAX_BYTES,
    // A assinatura cobre os bytes como vieram: é conferida antes de o corpo ser interpretado.
    preParsing: async (request, _reply, payload) => {
      const signature = request.headers['x-hub-signature-256'];
      // Sem assinatura bem formada, o corpo nem é lido.
      if (typeof signature !== 'string' || !SIGNATURE.test(signature)) throw new LawHttpError(401, 'invalid_signature');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of payload) {
        size += (chunk as Buffer).length;
        if (size > MAX_BYTES) throw new LawHttpError(413, 'payload_too_large');
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks);
      if (!same(signature, whatsAppSignature(config.appSecret, body))) throw new LawHttpError(401, 'invalid_signature');
      return Object.assign(Readable.from([body]), { receivedEncodedLength: body.length });
    },
  }, async (request, reply) => {
    const done = { connected: 0, stopped: 0, stop_unknown: 0, failed: 0 };
    const received = now();
    for (const entry of list<{ changes?: unknown }>((request.body as { entry?: unknown } | null)?.entry)) {
      for (const change of list<{ field?: unknown; value?: Value }>(entry?.changes)) {
        const value = change?.value;
        if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== config.phoneNumberId) continue;
        for (const message of list<Inbound>(value.messages)) {
          if (message?.type !== 'text' || typeof message.text?.body !== 'string') continue;
          const result = await receiveWhatsAppMessage(pool, { phone: matching(message.from, PHONE), userId: matching(message.from_user_id, USER_ID) }, message.text.body.slice(0, 1000), received, instantOf(message.timestamp, received));
          if (result !== 'ignored') done[result] += 1;
        }
        for (const status of list<Status>(value.statuses)) {
          if (typeof status?.pricing?.category === 'string' && status.pricing.category.startsWith('marketing') && received - instantOf(status.timestamp, received) < STALE_MS) {
            request.log.error('whatsapp paused: message charged as marketing');
            await pauseForMarketingCharge(pool);
          }
          const delivery = status?.biz_opaque_callback_data;
          if (typeof delivery !== 'string' || !DELIVERY.test(delivery)) continue;
          if (['sent', 'delivered', 'read'].includes(String(status?.status))) { await confirm(pool, delivery); continue; }
          if (status?.status !== 'failed') continue;
          await fail(pool, delivery, list<{ code?: unknown }>(status.errors)[0]?.code);
          done.failed += 1;
        }
      }
    }
    // Pediu para sair e não há número dele aqui: se ainda recebe, a conexão tem outro identificador.
    if (done.stop_unknown > 0) request.log.warn({ count: done.stop_unknown }, 'whatsapp stop request matched no contact');
    if (done.connected + done.stopped + done.failed > 0) request.log.info(done, 'whatsapp webhook handled');
    return reply.code(200).send({ received: true });
  });
}
