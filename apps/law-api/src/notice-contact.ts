import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import { LAW_NOTICE_CONTACT_CODE_MINUTES, lawNoticeContactCodeSchema, lawNoticeContactInputSchema, lawNoticeContactSchema, type LawNoticeContact } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { AuthorizationDeniedError } from './authorization.js';
import { ChannelError, readMessagingConfig, type ChannelAdapter, type MessagingConfig } from './channels.js';
import { LawHttpError } from './http-errors.js';
import { maskAddress } from './messages.js';
import { lawSessionOf } from './permission-gate.js';
import { MysqlFixedWindowLimiter, type RateLimiter } from './rate-limit.js';

/**
 * E-mail em que a própria pessoa recebe os avisos. Sem nada a fazer, é o do cadastro no Fokus Cloud, já confirmado lá e trazido a cada entrada
 * (Jorge, 01/01/2027). Quem prefere outro o digita, e o endereço só vale depois do código enviado a ele (30/12/2026): até lá, o contato
 * anterior continua, e nenhum aviso vai ao endereço novo. O código fica no banco só como resumo, preso à pessoa e ao endereço.
 */
const CHANNEL = 'email';
const CODE_TTL_MS = LAW_NOTICE_CONTACT_CODE_MINUTES * 60_000;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;
/** Códigos por dia, por pessoa e por endereço: a tela não pode servir para encher a caixa de alguém. */
export const CONTACT_CODE_LIMIT = { max: 5, windowMs: 24 * 60 * 60_000 };

const where = 'organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ? AND channel = ?';
const scopeOf = (session: LawSession) => [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, CHANNEL];
type ContactRow = RowDataPacket & { address: string; accountAddress: string | null; source: 'account' | 'typed'; enabled: number };

/**
 * O e-mail do cadastro, a cada entrada. Acompanha a troca feita no Cloud, mas não desfaz a escolha de quem usa outro endereço ou retirou o seu.
 * O endereço só é trocado se ainda for o do cadastro: uma versão anterior da API, em caso de retorno, grava o digitado sem mudar `source`.
 */
export async function rememberAccountEmail(db: Pick<Pool, 'execute'>, who: Pick<LawSession, 'issuer' | 'subject' | 'tenant'>, email: string): Promise<void> {
  await db.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, account_address, source, enabled, verified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'account', TRUE, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE
      source = IF(source = 'account' AND address = COALESCE(account_address, ''), 'account', 'typed'),
      address = IF(source = 'account', VALUES(address), address), account_address = VALUES(account_address)`,
  [who.tenant.organizationId, who.tenant.unitId, who.issuer, who.subject, CHANNEL, email, email]);
}

type CodeRow = RowDataPacket & { address: string; codeHash: string; attempts: number; sentAt: number; expiresAt: number };

export function contactCodeMessage(code: string): { subject: string; text: string } {
  return {
    subject: 'Fokus Law · código para confirmar o e-mail',
    text: [`Seu código é ${code}.`, '', `Digite-o em Sistema, Notificações, para receber neste endereço os avisos do Fokus Law. Ele vale por ${LAW_NOTICE_CONTACT_CODE_MINUTES} minutos.`, '',
      'Se você não pediu este código, ignore a mensagem: sem ele, nada será enviado a este endereço.'].join('\n'),
  };
}

export type NoticeContactOptions = {
  secret: string;
  email: ChannelAdapter | undefined;
  perMember: RateLimiter;
  perAddress: RateLimiter;
  now?: () => number;
  newCode?: () => string;
};

export class NoticeContactService {
  private readonly now: () => number;

  constructor(private readonly pool: Pool, private readonly options: NoticeContactOptions) {
    this.now = options.now ?? Date.now;
  }

  async view(session: LawSession): Promise<LawNoticeContact> {
    const [contacts] = await this.pool.execute<ContactRow[]>(`SELECT address, account_address AS accountAddress, source, enabled FROM law_message_contacts
      WHERE ${where} AND verified_at IS NOT NULL`, scopeOf(session));
    const contact = contacts[0];
    const active = contact && Number(contact.enabled) ? contact : null;
    const pending = await this.pending(this.pool, session);
    return {
      available: Boolean(this.options.email),
      email: active ? maskAddress(active.address) : null,
      source: active?.source ?? null,
      account: contact?.accountAddress ? maskAddress(contact.accountAddress) : null,
      // Quem acabou de digitar precisa conferir o endereço inteiro; o já confirmado sai mascarado, como nos canais.
      pending: pending && pending.expiresAt > this.now()
        ? { address: pending.address, expiresAt: new Date(pending.expiresAt).toISOString(), resendAt: new Date(pending.sentAt + RESEND_MS).toISOString() } : null,
    };
  }

  /** Manda o código. Um pedido novo invalida o anterior; se o e-mail não sair, não sobra pedido à espera. */
  async request(session: LawSession, input: string): Promise<LawNoticeContact> {
    this.own(session);
    const { email } = this.options;
    if (!email) throw new LawHttpError(409, 'channel_unavailable');
    const address = input.trim().toLowerCase();
    const previous = await this.pending(this.pool, session);
    const wait = previous ? previous.sentAt + RESEND_MS - this.now() : 0;
    if (wait > 0) throw new LawHttpError(429, 'contact_code_too_soon', { retryAfterSeconds: Math.ceil(wait / 1000) });
    const scope = scopeOf(session);
    for (const [limiter, key] of [[this.options.perMember, scope.join('\n')], [this.options.perAddress, address]] as const) {
      const decision = await limiter.hit(key);
      if (!decision.allowed) throw new LawHttpError(429, 'contact_code_limit', { retryAfterSeconds: decision.retryAfterSeconds });
    }
    const code = this.options.newCode?.() ?? String(randomInt(1_000_000)).padStart(6, '0');
    const codeHash = this.hash(session, address, code);
    await this.pool.execute(`INSERT INTO law_message_contact_codes (organization_id, unit_id, issuer, subject, channel, address, code_hash, attempts, sent_at_ms, expires_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?) ON DUPLICATE KEY UPDATE address = VALUES(address), code_hash = VALUES(code_hash), attempts = 0,
        sent_at_ms = VALUES(sent_at_ms), expires_at_ms = VALUES(expires_at_ms)`, [...scope, address, codeHash, this.now(), this.now() + CODE_TTL_MS]);
    try {
      await email.send({ to: address, ...contactCodeMessage(code) });
    } catch (error) {
      await this.pool.execute(`DELETE FROM law_message_contact_codes WHERE ${where} AND code_hash = ?`, [...scope, codeHash]);
      throw new LawHttpError(502, 'contact_code_not_sent', { reason: error instanceof ChannelError ? error.code : 'unexpected' });
    }
    return this.view(session);
  }

  /** Confere o código e troca o contato na mesma transação. O erro conta mesmo quando a resposta é recusa. */
  async verify(session: LawSession, code: string): Promise<LawNoticeContact> {
    this.own(session);
    const scope = scopeOf(session);
    const outcome = await this.transaction(async (connection) => {
      const pending = await this.pending(connection, session, true);
      if (!pending || pending.expiresAt <= this.now() || pending.attempts >= MAX_ATTEMPTS) return 'expired';
      const expected = Buffer.from(pending.codeHash, 'hex');
      if (!timingSafeEqual(expected, Buffer.from(this.hash(session, pending.address, code), 'hex'))) {
        await connection.execute(`UPDATE law_message_contact_codes SET attempts = attempts + 1 WHERE ${where}`, scope);
        return pending.attempts + 1 >= MAX_ATTEMPTS ? 'expired' : 'invalid';
      }
      await connection.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, source, enabled, verified_at)
        VALUES (?, ?, ?, ?, ?, ?, 'typed', TRUE, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE address = VALUES(address), source = 'typed', enabled = TRUE, verified_at = VALUES(verified_at)`, [...scope, pending.address]);
      await connection.execute(`DELETE FROM law_message_contact_codes WHERE ${where}`, scope);
      await this.audit(connection, session, 'message.contact.verified');
      return 'verified';
    });
    if (outcome === 'expired') throw new LawHttpError(409, 'contact_code_expired');
    if (outcome === 'invalid') throw new LawHttpError(422, 'contact_code_invalid');
    return this.view(session);
  }

  /** Passa a usar o e-mail do cadastro. Ele já foi confirmado no Fokus Cloud: não há código. */
  async useAccount(session: LawSession): Promise<LawNoticeContact> {
    this.own(session);
    const scope = scopeOf(session);
    const found = await this.transaction(async (connection) => {
      const [changed] = await connection.execute<ResultSetHeader>(`UPDATE law_message_contacts SET address = account_address, source = 'account', enabled = TRUE, verified_at = CURRENT_TIMESTAMP(3)
        WHERE ${where} AND account_address IS NOT NULL`, scope);
      if (changed.affectedRows === 0) return false;
      await connection.execute(`DELETE FROM law_message_contact_codes WHERE ${where}`, scope);
      await this.audit(connection, session, 'message.contact.account');
      return true;
    });
    if (!found) throw new LawHttpError(409, 'account_email_unknown');
    return this.view(session);
  }

  /** Desiste do pedido em andamento e, com `contact`, deixa de receber por e-mail. */
  async remove(session: LawSession, contact: boolean): Promise<LawNoticeContact> {
    this.own(session);
    const scope = scopeOf(session);
    await this.transaction(async (connection) => {
      await connection.execute(`DELETE FROM law_message_contact_codes WHERE ${where}`, scope);
      if (!contact) return;
      // A linha fica, desligada e sem o endereço digitado: apagada, a entrada seguinte a criaria ligada, contra a vontade da pessoa.
      const [removed] = await connection.execute<ResultSetHeader>(`UPDATE law_message_contacts SET address = COALESCE(account_address, ''), source = 'account', enabled = FALSE
        WHERE ${where} AND enabled = TRUE`, scope);
      if (removed.affectedRows > 0) await this.audit(connection, session, 'message.contact.removed');
    });
    return this.view(session);
  }

  private own(session: LawSession): void {
    if (session.support) throw new AuthorizationDeniedError();
  }

  private hash(session: LawSession, address: string, code: string): string {
    return createHmac('sha256', this.options.secret).update(['notice-contact:v1', ...scopeOf(session), address, code].join('\n')).digest('hex');
  }

  private async pending(db: Pick<Pool, 'execute'>, session: LawSession, lock = false): Promise<CodeRow | null> {
    const [rows] = await db.execute<CodeRow[]>(`SELECT address, code_hash AS codeHash, attempts, sent_at_ms AS sentAt, expires_at_ms AS expiresAt
      FROM law_message_contact_codes WHERE ${where}${lock ? ' FOR UPDATE' : ''}`, scopeOf(session));
    const row = rows[0];
    return row ? { ...row, sentAt: Number(row.sentAt), expiresAt: Number(row.expiresAt) } : null;
  }

  private audit(connection: PoolConnection, session: LawSession, action: 'message.contact.verified' | 'message.contact.account' | 'message.contact.removed') {
    // Sem o endereço, nem mascarado: a auditoria diz que mudou e quem mudou.
    return recordAudit(connection, session, { action, resourceType: 'message_contact', resourceId: CHANNEL, data: { channel: CHANNEL } });
  }

  private async transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }
}

/** Apaga os pedidos vencidos, de todas as unidades: o endereço digitado não fica guardado à toa. */
export async function deleteExpiredContactCodes(pool: Pick<Pool, 'execute'>, now: number): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>('DELETE FROM law_message_contact_codes WHERE expires_at_ms <= ? LIMIT 1000', [now]);
  return result.affectedRows;
}

export function registerNoticeContactRoutes(app: FastifyInstance, pool: Pool, secret: string, messaging: Pick<MessagingConfig, 'adapters'> = readMessagingConfig(process.env),
  // No modo simulado o código não chegaria a ninguém: para esta tela, o canal não existe.
  service = new NoticeContactService(pool, { secret, email: messaging.adapters.email?.simulated ? undefined : messaging.adapters.email,
    perMember: new MysqlFixedWindowLimiter(pool, 'notice-contact-member', CONTACT_CODE_LIMIT), perAddress: new MysqlFixedWindowLimiter(pool, 'notice-contact-address', CONTACT_CODE_LIMIT) })): void {
  const response = { 200: lawNoticeContactSchema };
  app.get('/me/notice-contact', { schema: { response }, config: { permission: 'session' } }, async (request) => service.view(lawSessionOf(request)));
  app.post<{ Body: { address: string } }>('/me/notice-contact', { schema: { body: lawNoticeContactInputSchema, response }, config: { permission: 'session' } },
    async (request) => service.request(lawSessionOf(request), request.body.address));
  app.post<{ Body: { code: string } }>('/me/notice-contact/verify', { schema: { body: lawNoticeContactCodeSchema, response }, config: { permission: 'session' } },
    async (request) => service.verify(lawSessionOf(request), request.body.code));
  app.post('/me/notice-contact/account', { schema: { response }, config: { permission: 'session' } }, async (request) => service.useAccount(lawSessionOf(request)));
  app.delete('/me/notice-contact', { schema: { response }, config: { permission: 'session' } }, async (request) => service.remove(lawSessionOf(request), true));
  app.delete('/me/notice-contact/pending', { schema: { response }, config: { permission: 'session' } }, async (request) => service.remove(lawSessionOf(request), false));
}
