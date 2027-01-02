import { createHash, randomInt } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import { LAW_WHATSAPP_LINK_MINUTES, lawShortName, lawWhatsAppMembersSchema, lawWhatsAppSchema, lawWhatsAppSettingsInputSchema, type LawWhatsApp, type LawWhatsAppAudience, type LawWhatsAppMember, type LawWhatsAppSettings } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { AuthorizationDeniedError, hasLawPermission, type AuthorizationService, type AuthorizationSnapshot } from './authorization.js';
import { deliversNotices, readMessagingConfig, WHATSAPP_API, type MessagingConfig } from './channels.js';
import { emit } from './domain-events.js';
import { LawHttpError } from './http-errors.js';
import { LIVE_CREDIT_SQL, WHATSAPP_ALLOWED_SQL, WHATSAPP_READY_SQL } from './message-credits.js';
import { maskAddress } from './messages.js';
import { lawContext } from './permission-gate.js';
import { MysqlFixedWindowLimiter, type RateLimiter } from './rate-limit.js';
import { membersAbleTo } from './system-notices.js';

/**
 * Avisos pelo WhatsApp (Jorge, 01/01/2027). A chefia liga o canal na unidade, que precisa de saldo (message-credits.ts). Cada pessoa conecta o
 * próprio número mandando, do WhatsApp dela, uma mensagem já pronta com um código: isso prova o número e registra que ela quer receber.
 * Nenhum texto leva parte nem número de processo.
 */
export type WhatsAppConfig = {
  /** Número da empresa, só dígitos, com 55: é para ele que a pessoa manda a mensagem. */
  number: string;
  phoneNumberId: string;
  accountId: string;
  accessToken: string;
  templateName: string;
  appSecret: string;
  verifyToken: string;
};

/** Nulo enquanto faltar qualquer item: a conexão sem o webhook, ou o envio sem o modelo, não teria como funcionar. */
export function readWhatsAppConfig(env: NodeJS.ProcessEnv): WhatsAppConfig | null {
  const config = {
    number: (env.LAW_WHATSAPP_NUMBER ?? '').replace(/\D/g, ''), phoneNumberId: env.LAW_WHATSAPP_PHONE_NUMBER_ID ?? '', accountId: env.LAW_WHATSAPP_ACCOUNT_ID ?? '',
    accessToken: env.LAW_WHATSAPP_ACCESS_TOKEN ?? '', templateName: env.LAW_WHATSAPP_TEMPLATE_NAME ?? '', appSecret: env.LAW_WHATSAPP_APP_SECRET ?? '', verifyToken: env.LAW_WHATSAPP_VERIFY_TOKEN ?? '',
  };
  return Object.values(config).every(Boolean) ? config : null;
}

const CHANNEL = 'whatsapp';
const where = 'organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ?';
const scopeOf = (session: LawSession) => [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject];
type Queryable = Pick<Pool, 'execute'>;
type Unit = { organizationId: string; unitId: string };

// ---- Trava do modelo de mensagem ----

const CHARGED_AS_MARKETING = 'charged_as_marketing';

/** Suspende todo envio. O motivo mais antigo fica: é ele que explica a pausa. */
export async function pauseWhatsApp(db: Queryable, reason: string): Promise<void> {
  await db.execute(`INSERT INTO law_whatsapp_state (state_id, paused_at, pause_reason) VALUES (1, CURRENT_TIMESTAMP(3), ?)
    ON DUPLICATE KEY UPDATE pause_reason = IF(paused_at IS NULL, VALUES(pause_reason), pause_reason), paused_at = COALESCE(paused_at, VALUES(paused_at))`, [reason.slice(0, 40)]);
}
/** A cobrança como propaganda vale mais que qualquer pausa em curso: recomeça o dia de espera, e só ela o exige. */
export async function pauseForMarketingCharge(db: Queryable): Promise<void> {
  await db.execute(`INSERT INTO law_whatsapp_state (state_id, paused_at, pause_reason) VALUES (1, CURRENT_TIMESTAMP(3), '${CHARGED_AS_MARKETING}')
    ON DUPLICATE KEY UPDATE paused_at = VALUES(paused_at), pause_reason = VALUES(pause_reason)`);
}

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
export type TemplateCheck = 'ready' | 'paused' | 'unknown';

/**
 * Confere na Meta se o modelo segue aprovado e na categoria de serviço (UTILITY). Fora disso, o envio para: a mensagem de propaganda custa
 * cerca de nove vezes mais. A pausa por cobrança como propaganda dura ao menos um dia.
 */
export async function checkWhatsAppTemplate(db: Queryable, config: Pick<WhatsAppConfig, 'accountId' | 'accessToken' | 'templateName'>, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<TemplateCheck> {
  const query = new URLSearchParams({ name: config.templateName, fields: 'name,language,status,category', limit: '50' });
  const response = await fetchImpl(`${WHATSAPP_API}/${config.accountId}/message_templates?${query.toString()}`, { headers: { authorization: `Bearer ${config.accessToken}` }, signal: AbortSignal.timeout(10_000) });
  // Sem resposta útil, nada muda: a aprovação anterior vence sozinha em 24 horas.
  if (!response.ok) return 'unknown';
  const { data } = await response.json() as { data?: Array<{ name?: string; language?: string; status?: string; category?: string }> };
  if (!Array.isArray(data)) return 'unknown';
  const template = data.find((item) => item.name === config.templateName && item.language === 'pt_BR');
  if (template?.status !== 'APPROVED' || template.category !== 'UTILITY') {
    await pauseWhatsApp(db, !template ? 'template_missing' : template.status !== 'APPROVED' ? 'template_not_approved' : 'template_not_utility');
    return 'paused';
  }
  await db.execute(`INSERT INTO law_whatsapp_state (state_id, approved_at) VALUES (1, CURRENT_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE approved_at = VALUES(approved_at),
      paused_at = IF(pause_reason = '${CHARGED_AS_MARKETING}' AND paused_at > CURRENT_TIMESTAMP(3) - INTERVAL 24 HOUR, paused_at, NULL), pause_reason = IF(paused_at IS NULL, NULL, pause_reason)`);
  return 'ready';
}

// ---- Conexão do número ----

const LINK_TTL_MS = LAW_WHATSAPP_LINK_MINUTES * 60_000;
/** Pedidos de conexão por dia e pessoa. */
export const WHATSAPP_LINK_LIMIT = { max: 10, windowMs: 24 * 60 * 60_000 };
/** Sem letras e números que se confundem. Dez posições de 32 símbolos: não há como adivinhar em 15 minutos. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_PATTERN = /FOKUS-([A-HJ-NP-Z2-9]{10})(?![A-Z0-9])/;
const hashOf = (code: string): string => createHash('sha256').update(`law-whatsapp-link:v1:${code}`).digest('hex');
export const newLinkCode = (): string => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const STOP = /^\s*(?:sair|parar|cancelar|stop)[\s.!]*$/i;
/** Quem escreveu: o telefone, o identificador da Meta (BSUID) ou os dois. Quem esconde o telefone pode passar a vir só com o segundo. */
export type WhatsAppSender = { phone: string | null; userId: string | null };
export type ReceivedMessage = 'connected' | 'stopped' | 'stop_unknown' | 'ignored';

/**
 * Mensagem recebida da própria pessoa: conecta o número dela se trouxer um código válido, ou o apaga se for só SAIR. Qualquer outro
 * texto é ignorado e não fica guardado. Devolve o que fez, para o registro técnico, sem número nem texto.
 */
export async function receiveWhatsAppMessage(pool: Pool, sender: WhatsAppSender, text: string, now: number, sentAt = now): Promise<ReceivedMessage> {
  const address = sender.phone ?? sender.userId;
  if (!address) return 'ignored';
  if (STOP.test(text)) return await stop(pool, sender, sentAt) > 0 ? 'stopped' : 'stop_unknown';
  const code = LINK_PATTERN.exec(text.toUpperCase())?.[1];
  if (!code) return 'ignored';
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<Array<RowDataPacket & { organizationId: string; unitId: string; issuer: string; subject: string }>>(`SELECT organization_id AS organizationId, unit_id AS unitId, issuer, subject
      FROM law_whatsapp_links WHERE code_hash = ? AND expires_at_ms > ? FOR UPDATE`, [hashOf(code), now]);
    let link: (typeof rows)[number] | undefined = rows[0];
    if (link) {
      const scope = [link.organizationId, link.unitId, link.issuer, link.subject];
      // A unidade pode ter mudado quem recebe depois do pedido: o número de quem ficou de fora não é guardado.
      const [allowed] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_whatsapp_settings AS st WHERE st.organization_id = ? AND st.unit_id = ? AND st.enabled = TRUE AND ${WHATSAPP_ALLOWED_SQL}`, scope);
      if (!allowed.length) { await connection.execute(`DELETE FROM law_whatsapp_links WHERE ${where}`, scope); link = undefined; }
    }
    if (link) {
      const scope = [link.organizationId, link.unitId, link.issuer, link.subject];
      await connection.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, provider_user_id, enabled, verified_at)
        VALUES (?, ?, ?, ?, '${CHANNEL}', ?, ?, TRUE, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE address = VALUES(address), provider_user_id = VALUES(provider_user_id), enabled = TRUE, verified_at = VALUES(verified_at)`, [...scope, address, sender.userId]);
      await connection.execute(`DELETE FROM law_whatsapp_links WHERE ${where}`, scope);
      await auditContact(connection, { issuer: link.issuer, subject: link.subject, organizationId: link.organizationId, unitId: link.unitId }, 'message.whatsapp.connected');
    }
    await connection.commit();
    return link ? 'connected' : 'ignored';
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

/** Apaga o número de quem pediu, em todas as unidades dele. O pedido mais antigo que a conexão não vale: a Meta repete mensagens atrasadas. */
async function stop(pool: Pool, sender: WhatsAppSender, sentAt: number): Promise<number> {
  const known = [sender.phone, sender.userId].filter((item): item is string => item !== null);
  const marks = known.map(() => '?').join(', ');
  const [rows] = await pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; issuer: string; subject: string }>>(`SELECT organization_id AS organizationId, unit_id AS unitId, issuer, subject
    FROM law_message_contacts WHERE channel = '${CHANNEL}' AND (address IN (${marks}) OR provider_user_id IN (${marks})) AND verified_at < ?`, [...known, ...known, new Date(Math.floor(sentAt / 1000) * 1000 + 1000)]);
  let stopped = 0;
  for (const row of rows) stopped += await removeContact(pool, { issuer: row.issuer, subject: row.subject, organizationId: row.organizationId, unitId: row.unitId });
  return stopped;
}

/** Retira o número e o pedido em aberto da pessoa naquela unidade. */
async function removeContact(pool: Pool, member: { organizationId: string; unitId: string; issuer: string; subject: string }, actor: Parameters<typeof recordAudit>[1] = member): Promise<number> {
  const scope = [member.organizationId, member.unitId, member.issuer, member.subject];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`DELETE FROM law_whatsapp_links WHERE ${where}`, scope);
    const [removed] = await connection.execute<ResultSetHeader>(`DELETE FROM law_message_contacts WHERE ${where} AND channel = '${CHANNEL}'`, scope);
    if (removed.affectedRows > 0) await auditContact(connection, actor, 'message.whatsapp.disconnected');
    await connection.commit();
    return removed.affectedRows;
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

function auditContact(connection: PoolConnection, actor: Parameters<typeof recordAudit>[1], action: 'message.whatsapp.connected' | 'message.whatsapp.disconnected') {
  // Sem o número, nem mascarado.
  return recordAudit(connection, actor, { action, resourceType: 'message_contact', resourceId: CHANNEL, data: { channel: CHANNEL } });
}

/** Apaga os pedidos de conexão vencidos, de todas as unidades. */
export async function deleteExpiredWhatsAppLinks(db: Queryable, now: number): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>('DELETE FROM law_whatsapp_links WHERE expires_at_ms <= ? LIMIT 1000', [now]);
  return result.affectedRows;
}

/** Apaga o número de quem não tem mais acesso à unidade. Se voltar, conecta de novo: a linha pode ter mudado de dono. */
export async function deleteFormerMemberNumbers(db: Queryable, now: number): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(`DELETE c FROM law_message_contacts AS c LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = c.organization_id AND a.unit_id = c.unit_id
      AND a.issuer = c.issuer AND a.subject = c.subject AND a.status = 'active' AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
    WHERE c.channel = '${CHANNEL}' AND a.subject IS NULL`, [now]);
  await db.execute(`DELETE m FROM law_whatsapp_members AS m LEFT JOIN law_user_unit_assignments AS a ON a.organization_id = m.organization_id AND a.unit_id = m.unit_id
      AND a.issuer = m.issuer AND a.subject = m.subject AND a.status = 'active' AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
    WHERE a.subject IS NULL`, [now]);
  return result.affectedRows;
}

// ---- Tela ----

const canManage = (authorization: AuthorizationSnapshot): boolean => hasLawPermission(authorization, 'process.alerts.manage') || hasLawPermission(authorization, 'unit.policies.manage');

export type WhatsAppServiceOptions = { config: WhatsAppConfig | null; perMember: RateLimiter; now?: () => number; newCode?: () => string };

export class WhatsAppService {
  private readonly now: () => number;
  constructor(private readonly pool: Pool, private readonly options: WhatsAppServiceOptions) { this.now = options.now ?? Date.now; }

  async view(session: LawSession, authorization: AuthorizationSnapshot, link: string | null = null): Promise<LawWhatsApp> {
    const scope = scopeOf(session);
    const unit = scope.slice(0, 2);
    const [rows] = await this.pool.execute<Array<RowDataPacket & { address: string | null; expiresAt: number | null; enabled: number | null; dailyLimit: number | null; audience: LawWhatsAppAudience | null; allowed: number | null; balance: string | null; ready: number }>>(`SELECT
        (SELECT address FROM law_message_contacts WHERE ${where} AND channel = '${CHANNEL}' AND enabled = TRUE AND verified_at IS NOT NULL) AS address,
        (SELECT expires_at_ms FROM law_whatsapp_links WHERE ${where} AND expires_at_ms > ?) AS expiresAt,
        (SELECT enabled FROM law_whatsapp_settings WHERE organization_id = ? AND unit_id = ?) AS enabled,
        (SELECT daily_limit FROM law_whatsapp_settings WHERE organization_id = ? AND unit_id = ?) AS dailyLimit,
        (SELECT audience FROM law_whatsapp_settings WHERE organization_id = ? AND unit_id = ?) AS audience,
        (SELECT 1 FROM law_whatsapp_settings AS st WHERE st.organization_id = ? AND st.unit_id = ? AND ${WHATSAPP_ALLOWED_SQL}) AS allowed,
        (SELECT SUM(remaining) FROM law_message_credit_grants WHERE organization_id = ? AND unit_id = ? AND ${LIVE_CREDIT_SQL}) AS balance,
        ${WHATSAPP_READY_SQL} AS ready`, [...scope, ...scope, this.now(), ...unit, ...unit, ...unit, ...unit, session.issuer, session.subject, ...unit]);
    const row = rows[0]!;
    return {
      available: this.options.config !== null, connected: row.address === null ? null : maskAddress(row.address),
      pending: row.expiresAt === null ? null : new Date(Number(row.expiresAt)).toISOString(), link,
      // Sem ajuste gravado, a unidade ainda não restringiu ninguém.
      allowed: row.audience === null || Boolean(Number(row.allowed ?? 0)),
      unit: { enabled: Boolean(Number(row.enabled ?? 0)), dailyLimit: Number(row.dailyLimit ?? 5), audience: row.audience ?? 'all', balance: canManage(authorization) ? Number(row.balance ?? 0) : 0, ready: Boolean(Number(row.ready)), canManage: canManage(authorization) },
    };
  }

  /** Devolve o endereço que abre o WhatsApp com a mensagem pronta. Um pedido novo invalida o anterior. */
  async connect(session: LawSession, authorization: AuthorizationSnapshot): Promise<LawWhatsApp> {
    const config = this.own(session);
    const current = await this.view(session, authorization);
    if (!current.unit.enabled) throw new LawHttpError(409, 'whatsapp_disabled');
    if (!current.allowed) throw new LawHttpError(409, 'whatsapp_not_chosen');
    const decision = await this.options.perMember.hit(scopeOf(session).join('\n'));
    if (!decision.allowed) throw new LawHttpError(429, 'whatsapp_link_limit', { retryAfterSeconds: decision.retryAfterSeconds });
    const code = (this.options.newCode ?? newLinkCode)();
    await this.pool.execute(`INSERT INTO law_whatsapp_links (organization_id, unit_id, issuer, subject, code_hash, expires_at_ms) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE code_hash = VALUES(code_hash), expires_at_ms = VALUES(expires_at_ms)`, [...scopeOf(session), hashOf(code), this.now() + LINK_TTL_MS]);
    const text = `Quero receber os avisos do Fokus Law neste número. Código: FOKUS-${code}`;
    return this.view(session, authorization, `https://wa.me/${config.number}?text=${encodeURIComponent(text)}`);
  }

  /** Desiste do pedido e deixa de receber. O número é apagado. */
  async disconnect(session: LawSession, authorization: AuthorizationSnapshot): Promise<LawWhatsApp> {
    if (session.support) throw new AuthorizationDeniedError();
    await removeContact(this.pool, { ...session.tenant, issuer: session.issuer, subject: session.subject }, session);
    return this.view(session, authorization);
  }

  /** Desiste só do pedido em aberto: o número já conectado continua. */
  async cancel(session: LawSession, authorization: AuthorizationSnapshot): Promise<LawWhatsApp> {
    if (session.support) throw new AuthorizationDeniedError();
    await this.pool.execute(`DELETE FROM law_whatsapp_links WHERE ${where}`, scopeOf(session));
    return this.view(session, authorization);
  }

  /** As pessoas com acesso à unidade, para quem escolhe quem recebe. */
  async members(session: LawSession, authorization: AuthorizationSnapshot): Promise<LawWhatsAppMember[]> {
    this.own(session);
    if (!canManage(authorization)) throw new AuthorizationDeniedError();
    return (await this.people(this.pool, session)).map(({ subject, name, connected, chosen }) => ({ subject, name, connected: Boolean(Number(connected)), chosen: Boolean(Number(chosen)) }));
  }

  private async people(db: Queryable, session: LawSession) {
    const { organizationId, unitId } = session.tenant;
    const [rows] = await db.execute<Array<RowDataPacket & { subject: string; name: string | null; connected: number; chosen: number }>>(`SELECT a.subject, a.display_name AS name,
        EXISTS (SELECT 1 FROM law_message_contacts AS c WHERE c.organization_id = a.organization_id AND c.unit_id = a.unit_id AND c.issuer = a.issuer AND c.subject = a.subject
          AND c.channel = '${CHANNEL}' AND c.enabled = TRUE AND c.verified_at IS NOT NULL) AS connected,
        EXISTS (SELECT 1 FROM law_whatsapp_members AS m WHERE m.organization_id = a.organization_id AND m.unit_id = a.unit_id AND m.issuer = a.issuer AND m.subject = a.subject) AS chosen
      FROM law_user_unit_assignments AS a JOIN law_user_unit_roles AS r ON r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.issuer = a.issuer AND r.subject = a.subject AND r.status = 'active'
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.issuer = ? AND a.status = 'active' AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
      ORDER BY a.display_name IS NULL, a.display_name, a.subject`, [organizationId, unitId, session.issuer, this.now()]);
    return rows;
  }

  /** Liga ou desliga o canal na unidade, define o limite por pessoa e quem recebe. Só a chefia, a magistrada ou a administração. */
  async configure(session: LawSession, authorization: AuthorizationSnapshot, next: LawWhatsAppSettings): Promise<LawWhatsApp> {
    this.own(session);
    if (!canManage(authorization)) throw new AuthorizationDeniedError();
    const { organizationId, unitId } = session.tenant;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<Array<RowDataPacket & { enabled: number; dailyLimit: number; audience: LawWhatsAppAudience }>>(`SELECT enabled, daily_limit AS dailyLimit, audience FROM law_whatsapp_settings WHERE organization_id = ? AND unit_id = ? FOR UPDATE`, [organizationId, unitId]);
      const before = { enabled: Boolean(Number(rows[0]?.enabled ?? 0)), dailyLimit: Number(rows[0]?.dailyLimit ?? 5), audience: rows[0]?.audience ?? 'all' as LawWhatsAppAudience };
      const audience = next.audience ?? before.audience;
      const people = await this.people(connection, session);
      const chosen = people.filter((person) => Number(person.chosen)).map((person) => person.subject);
      const wanted = next.members ?? chosen;
      // Conta de outra unidade ou que já saiu: a lista da tela está velha.
      if (wanted.some((subject) => !people.some((person) => person.subject === subject))) throw new LawHttpError(422, 'whatsapp_member_unknown');
      if (next.enabled && audience === 'chosen' && !wanted.length) throw new LawHttpError(422, 'whatsapp_members_required');
      const namesOf = (subjects: string[]) => people.filter((person) => subjects.includes(person.subject)).map((person) => lawShortName(person.name) || 'Pessoa sem nome');
      const added = wanted.filter((subject) => !chosen.includes(subject));
      const removed = chosen.filter((subject) => !wanted.includes(subject));
      if (before.enabled !== next.enabled || before.dailyLimit !== next.dailyLimit || before.audience !== audience || added.length || removed.length) {
        await connection.execute(`INSERT INTO law_whatsapp_settings (organization_id, unit_id, enabled, daily_limit, audience) VALUES (?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), daily_limit = VALUES(daily_limit), audience = VALUES(audience)`, [organizationId, unitId, next.enabled, next.dailyLimit, audience]);
        if (added.length) await connection.execute(`INSERT INTO law_whatsapp_members (organization_id, unit_id, issuer, subject) VALUES ${added.map(() => '(?, ?, ?, ?)').join(', ')}`,
          added.flatMap((subject) => [organizationId, unitId, session.issuer, subject]));
        if (removed.length) await connection.execute(`DELETE FROM law_whatsapp_members WHERE organization_id = ? AND unit_id = ? AND issuer = ? AND subject IN (${removed.map(() => '?').join(', ')})`,
          [organizationId, unitId, session.issuer, ...removed]);
        await recordAudit(connection, session, { action: 'unit.policy.whatsapp_changed', resourceType: 'unit_policy', resourceId: CHANNEL, data: { added, removed },
          before: { ...before, members: namesOf(chosen) }, after: { enabled: next.enabled, dailyLimit: next.dailyLimit, audience, members: namesOf(wanted) } });
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.view(session, authorization);
  }

  private own(session: LawSession): WhatsAppConfig {
    if (session.support) throw new AuthorizationDeniedError();
    if (!this.options.config) throw new LawHttpError(409, 'channel_unavailable');
    return this.options.config;
  }
}

export function registerWhatsAppRoutes(app: FastifyInstance, pool: Pool, messaging: Pick<MessagingConfig, 'adapters'> = readMessagingConfig(process.env),
  // O canal só existe para a tela quando o envio está ligado de verdade, e não na simulação.
  service = new WhatsAppService(pool, { config: deliversNotices(messaging.adapters, CHANNEL) && !messaging.adapters.whatsapp?.simulated ? readWhatsAppConfig(process.env) : null,
    perMember: new MysqlFixedWindowLimiter(pool, 'whatsapp-link-member', WHATSAPP_LINK_LIMIT) })): void {
  const response = { 200: lawWhatsAppSchema };
  app.get('/me/whatsapp', { schema: { response }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.view(session, authorization);
  });
  app.post('/me/whatsapp', { schema: { response }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.connect(session, authorization);
  });
  app.delete('/me/whatsapp', { schema: { response }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.disconnect(session, authorization);
  });
  app.delete('/me/whatsapp/pending', { schema: { response }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.cancel(session, authorization);
  });
  app.get('/unit/whatsapp/members', { schema: { response: { 200: lawWhatsAppMembersSchema } }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.members(session, authorization);
  });
  // A conferência de quem gerencia fica no serviço: vale qualquer uma de duas permissões.
  app.put<{ Body: LawWhatsAppSettings }>('/unit/whatsapp', { schema: { body: lawWhatsAppSettingsInputSchema, response }, config: { permission: 'authorized' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return service.configure(session, authorization, request.body);
  });
}

// ---- Alerta de saldo ----

/** Avisa quem gerencia o canal quando resta um quinto da última concessão e quando o saldo acaba. Uma vez por concessão e situação. */
export async function noticeLowCredits(pool: Pool, authorization: Pick<AuthorizationService, 'resolve'>): Promise<number> {
  const [units] = await pool.execute<Array<RowDataPacket & Unit & { balance: string; lastGrant: string; lastAmount: number }>>(`SELECT st.organization_id AS organizationId, st.unit_id AS unitId,
      (SELECT SUM(remaining) FROM law_message_credit_grants AS g WHERE g.organization_id = st.organization_id AND g.unit_id = st.unit_id AND ${LIVE_CREDIT_SQL}) AS balance, latest.grant_id AS lastGrant, latest.granted AS lastAmount
    FROM law_whatsapp_settings AS st JOIN law_message_credit_grants AS latest ON latest.organization_id = st.organization_id AND latest.unit_id = st.unit_id
      AND latest.grant_id = (SELECT newest.grant_id FROM law_message_credit_grants AS newest WHERE newest.organization_id = st.organization_id AND newest.unit_id = st.unit_id AND newest.revoked_at IS NULL ORDER BY newest.granted_at DESC, newest.grant_id DESC LIMIT 1)
    WHERE st.enabled = TRUE`);
  let created = 0;
  for (const unit of units) {
    const balance = Number(unit.balance);
    if (balance * 5 > Number(unit.lastAmount)) continue;
    const dedupeKey = `credits:${balance === 0 ? 'empty' : 'low'}:${unit.lastGrant}`;
    const [told] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_system_notices WHERE organization_id = ? AND unit_id = ? AND notice_type = ? AND dedupe_key = ? LIMIT 1', [unit.organizationId, unit.unitId, 'message_credits', dedupeKey]);
    if (told.length) continue;
    const recipients = await membersAbleTo(pool, authorization, unit, canManage);
    created += await emit(pool, { organizationId: unit.organizationId, unitId: unit.unitId, type: 'message_credits', recipients, link: '/sistema/notificacoes',
      dedupeKey,
      title: balance === 0 ? 'Os créditos do WhatsApp da unidade acabaram. Os avisos continuam no sino e no e-mail.' : `${balance === 1 ? 'Resta 1 crédito' : `Restam ${balance} créditos`} do WhatsApp da unidade.` });
  }
  return created;
}
