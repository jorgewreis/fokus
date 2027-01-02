import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import {
  LAW_ALL_SPACES, LAW_NOTICE_CHANNELS, LAW_NOTICE_PREFERENCE_TYPES, lawDefaultNoticeFrequency,
  lawNoticeFrequencyAllowed, type LawNoticeBell, type LawNoticeChannel, type LawNoticeFrequency, type LawNoticePreference,
  type LawNoticePreferenceType, type LawSystemNotice, type LawSystemNoticeType,
} from '@fokus/contracts';
import { AuthorizationDeniedError, canReadProcessInScope, hasLawPermission, type AuthorizationService, type AuthorizationSnapshot } from './authorization.js';
import { ChannelError, UNCERTAIN, deliversNotices, readMessagingConfig, type ChannelAdapter, type MessageChannel, type MessagingConfig } from './channels.js';
import { canSendNow, sendWithCredit } from './message-credits.js';
import { taskSummary, channelStates, claimDelivery, MAX_DELIVERY_ATTEMPTS, dispatchForUser, recordDelivery, type DeliveryScope } from './messages.js';
import { NotificationService } from './notifications.js';
import { lawSessionOf } from './permission-gate.js';
import { emit, type DomainEvent, type NoticeRecipient } from './domain-events.js';
import { activeUnitsIn, DEFAULT_UNIT_TIME_ZONE, zonedDay, zonedWallInstant } from './unit-time-zone.js';
import { activePlatformNotices } from './platform-notices.js';
import { betaPeriod } from './law-beta.js';

/**
 * Central de avisos (REI-840). Um evento de domínio vira aviso no sino de cada destinatário (`emit`). Os jobs entregam nos
 * canais que a pessoa escolheu: na hora ou no resumo diário, no fuso da unidade. O aviso só tem título genérico; quando é
 * de processo, guarda a referência e só aparece ou sai para quem lê aquele processo no momento.
 */
type Queryable = Pick<Pool, 'execute'>;
export { emit, type DomainEvent, type NoticeRecipient };

/** Sessão só para resolver a autorização de quem recebe, nos jobs. Nunca é gravada nem devolvida a cliente. */
export function backgroundSession(member: NoticeRecipient & { organizationId: string; unitId: string }): LawSession {
  const now = Date.now();
  return { issuer: member.issuer, subject: member.subject, cpfHash: '', issuedAt: now, authenticatedAt: now, mfaVerifiedAt: now,
    mfaMethods: [], tenant: { organizationId: member.organizationId, unitId: member.unitId } };
}

/** Membros ativos da unidade que atendem ao critério agora, com perfis, substituições e ajustes já considerados. */
export async function membersAbleTo(db: Queryable, authorization: Pick<AuthorizationService, 'resolve'>, unit: { organizationId: string; unitId: string },
  able: (snapshot: AuthorizationSnapshot) => boolean): Promise<NoticeRecipient[]> {
  const [members] = await db.execute<Array<RowDataPacket & NoticeRecipient>>(`SELECT r.issuer, r.subject FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.status = 'active'`, [unit.organizationId, unit.unitId]);
  const found: NoticeRecipient[] = [];
  for (const { issuer, subject } of members) {
    const snapshot = await authorization.resolve(backgroundSession({ issuer, subject, ...unit }));
    if (snapshot?.moduleEnabled && able(snapshot)) found.push({ issuer, subject });
  }
  return found;
}

type NoticeRow = RowDataPacket & {
  id: string; type: LawSystemNoticeType; title: string; link: string | null; processId: string | null; createdAt: Date | string; readAt: Date | string | null;
};

/** Só os avisos que a pessoa pode ver agora: aviso de processo exige que ela leia o processo no grau de sigilo atual. */
export async function readableNotices<T extends { processId: string | null }>(db: Pool, session: LawSession,
  authorization: AuthorizationSnapshot | null, rows: readonly T[]): Promise<T[]> {
  const processIds = [...new Set(rows.map((row) => row.processId).filter((id): id is string => Boolean(id)))];
  if (!processIds.length) return [...rows];
  if (!authorization || !hasLawPermission(authorization, 'process.read')) return rows.filter((row) => !row.processId);
  const [processes] = await db.execute<Array<RowDataPacket & { processId: string; confidentialityLevel: number }>>(`SELECT process_id AS processId,
      confidentiality_level AS confidentialityLevel FROM law_processes
    WHERE organization_id = ? AND unit_id = ? AND process_id IN (${processIds.map(() => '?').join(', ')})`,
  [session.tenant.organizationId, session.tenant.unitId, ...processIds]);
  const readable = new Set<string>();
  for (const process of processes) {
    if (await canReadProcessInScope(db, process, session, authorization.role)) readable.add(process.processId);
  }
  return rows.filter((row) => !row.processId || readable.has(row.processId));
}

const toNotice = (row: NoticeRow): LawSystemNotice => ({
  id: row.id, type: row.type, title: row.title, link: row.link, createdAt: new Date(row.createdAt).toISOString(), read: row.readAt !== null,
});

export async function loadPreferences(db: Queryable, member: NoticeRecipient & { organizationId: string; unitId: string }): Promise<LawNoticePreference[]> {
  const [rows] = await db.execute<Array<RowDataPacket & { type: LawNoticePreferenceType; channel: LawNoticeChannel; frequency: LawNoticeFrequency }>>(
    `SELECT notice_type AS type, channel, frequency FROM law_notice_preferences
     WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [member.issuer, member.subject, member.organizationId, member.unitId]);
  const stored = new Map(rows.map((row) => [`${row.type}:${row.channel}`, row.frequency]));
  return LAW_NOTICE_PREFERENCE_TYPES.flatMap((type) => LAW_NOTICE_CHANNELS.map((channel) => {
    const value = stored.get(`${type}:${channel}`);
    return { type, channel, frequency: value && lawNoticeFrequencyAllowed(type, value) ? value : lawDefaultNoticeFrequency(type, channel) };
  }));
}

const frequencyOf = (preferences: readonly LawNoticePreference[], type: LawNoticePreferenceType, channel: LawNoticeChannel): LawNoticeFrequency =>
  preferences.find((item) => item.type === type && item.channel === channel)?.frequency ?? lawDefaultNoticeFrequency(type, channel);

export class InvalidNoticePreferencesError extends Error {}

export class NoticeService {
  private readonly notifications: NotificationService;

  constructor(private readonly pool: Pool, private readonly authorization: Pick<AuthorizationService, 'resolve'>, notifications?: NotificationService) {
    this.notifications = notifications ?? new NotificationService(pool);
  }

  /** O sino do shell: avisos do sistema, o total de avisos de tarefas não lidos, de todos os espaços, e os do Cloud para a faixa. */
  async bell(session: LawSession): Promise<LawNoticeBell> {
    const authorization = await this.authorization.resolve(session);
    const [rows] = await this.pool.execute<NoticeRow[]>(`SELECT notice_id AS id, notice_type AS type, title, link, process_id AS processId,
        created_at AS createdAt, read_at AS readAt FROM law_system_notices
      WHERE organization_id = ? AND unit_id = ? AND recipient_issuer = ? AND recipient_subject = ? AND dismissed_at IS NULL
      ORDER BY created_at DESC, notice_id DESC LIMIT 50`, [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject]);
    const notices = (await readableNotices(this.pool, session, authorization, rows)).map(toNotice);
    let tasksUnread: number | null = null;
    if (authorization && hasLawPermission(authorization, 'work.read')) {
      try {
        tasksUnread = (await this.notifications.list(session, authorization.role, LAW_ALL_SPACES, hasLawPermission(authorization, 'work.confirm_assignment'))).unread;
      } catch { tasksUnread = 0; }
    }
    return { unread: notices.filter((notice) => !notice.read).length + (tasksUnread ?? 0), notices, tasksUnread,
      platform: await activePlatformNotices(this.pool, session.tenant),
      // O beta começa e termina no dia da Bahia, como no backoffice.
      beta: await betaPeriod(this.pool, session.tenant, zonedDay(new Date(), DEFAULT_UNIT_TIME_ZONE)) };
  }

  async markRead(session: LawSession, ids: readonly string[] | null): Promise<void> {
    const filter = ids ? ` AND notice_id IN (${ids.map(() => '?').join(', ')})` : '';
    if (ids && !ids.length) return;
    await this.pool.execute(`UPDATE law_system_notices SET read_at = CURRENT_TIMESTAMP(3)
      WHERE organization_id = ? AND unit_id = ? AND recipient_issuer = ? AND recipient_subject = ? AND read_at IS NULL${filter}`,
    [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, ...(ids ?? [])]);
  }

  /** Tira o aviso do sino da própria pessoa e o dá por lido. A linha fica, para o mesmo aviso não voltar. */
  async dismiss(session: LawSession, ids: readonly string[]): Promise<void> {
    await this.pool.execute(`UPDATE law_system_notices SET dismissed_at = CURRENT_TIMESTAMP(3), read_at = COALESCE(read_at, CURRENT_TIMESTAMP(3))
      WHERE organization_id = ? AND unit_id = ? AND recipient_issuer = ? AND recipient_subject = ? AND dismissed_at IS NULL
        AND notice_id IN (${ids.map(() => '?').join(', ')})`,
    [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, ...ids]);
  }

  async preferences(session: LawSession): Promise<LawNoticePreference[]> {
    return loadPreferences(this.pool, { issuer: session.issuer, subject: session.subject, ...session.tenant });
  }

  async setPreferences(session: LawSession, preferences: readonly LawNoticePreference[]): Promise<void> {
    if (session.support) throw new AuthorizationDeniedError();
    const keys = preferences.map((item) => `${item.type}:${item.channel}`);
    if (new Set(keys).size !== keys.length || preferences.some((item) => !LAW_NOTICE_PREFERENCE_TYPES.includes(item.type)
      || !LAW_NOTICE_CHANNELS.includes(item.channel) || !lawNoticeFrequencyAllowed(item.type, item.frequency))) throw new InvalidNoticePreferencesError();
    for (const item of preferences) {
      await this.pool.execute(`INSERT INTO law_notice_preferences (issuer, subject, organization_id, unit_id, notice_type, channel, frequency)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE frequency = VALUES(frequency)`,
      [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId, item.type, item.channel, item.frequency]);
    }
  }

  /** Aviso de teste para a própria pessoa: confere o sino e os canais sem depender de outro evento. */
  async sendTest(session: LawSession, now = new Date()): Promise<number> {
    if (session.support) throw new AuthorizationDeniedError();
    return emit(this.pool, { type: 'test', ...session.tenant, recipients: [{ issuer: session.issuer, subject: session.subject }],
      title: 'Aviso de teste: seus canais de aviso estão funcionando.', dedupeKey: `test:${now.toISOString().slice(0, 16)}` });
  }
}

export type NoticeDispatchSummary = { sent: number; simulated: number; failed: number; skipped: number };
const emptySummary = (): NoticeDispatchSummary => ({ sent: 0, simulated: 0, failed: 0, skipped: 0 });
type Member = NoticeRecipient & { organizationId: string; unitId: string };
type DueNoticeRow = NoticeRow & Member;

/** Texto do aviso no canal: só o título genérico, nunca o conteúdo de processo. */
export const noticeMessage = (title: string): string => `Fokus Law · ${title}\nAbra o sistema para ver o aviso.`;
export function noticeDigest(titles: readonly string[]): { subject: string; text: string } {
  return { subject: 'Fokus Law · avisos do dia', text: `${titles.map((title) => `• ${title}`).join('\n')}\n\nAbra o sistema para ver os avisos.` };
}

/** Resumo do WhatsApp numa linha de até 600 caracteres (limite do modelo): primeiro as contagens, depois os títulos que couberem. */
export function whatsAppDigest(titles: readonly string[], tasks: readonly string[]): string {
  const lines = [...tasks];
  for (const [index, title] of titles.entries()) {
    const rest = titles.length - index;
    // 24: espaço para "mais 999 avisos" e o separador.
    if ([...lines, title].join(' · ').length > 600 - 24 && rest > 0) { lines.push(`mais ${rest} ${rest === 1 ? 'aviso' : 'avisos'}`); break; }
    lines.push(title);
  }
  return lines.join('\n');
}

/** Entrega dos avisos: imediata a cada poucos minutos e resumo diário no fuso da unidade. Idempotente pela fila de entregas. */
export class NoticeDispatcher {
  constructor(private readonly pool: Pool, private readonly authorization: Pick<AuthorizationService, 'resolve'>,
    private readonly adapters: Partial<Record<MessageChannel, ChannelAdapter>>) {}

  private async contacts(member: Member): Promise<Array<{ channel: MessageChannel; address: string }>> {
    const channels = Object.keys(this.adapters) as MessageChannel[];
    if (!channels.length) return [];
    const [rows] = await this.pool.execute<Array<RowDataPacket & { channel: MessageChannel; address: string }>>(`SELECT channel, address FROM law_message_contacts
      WHERE organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ? AND enabled = TRUE AND verified_at IS NOT NULL
        AND channel IN (${channels.map(() => '?').join(', ')})`, [member.organizationId, member.unitId, member.issuer, member.subject, ...channels]);
    return rows.map((row) => ({ channel: row.channel, address: row.address }));
  }

  /** Resumos do WhatsApp que não tinham nada a dizer hoje: a nova tentativa não lê as tarefas de novo, leitura que vai para a auditoria do sigilo. */
  private readonly nothingToSay = new Set<string>();

  /** A entrega desta chave já saiu, não pode mais ser tentada ou ficou pelo meio numa queda do servidor, caso em que mandar de novo poderia repetir a mensagem. */
  private async settled(member: Member, channel: MessageChannel, key: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_message_deliveries WHERE organization_id = ? AND unit_id = ? AND space_id = '' AND issuer = ? AND subject = ?
      AND channel = ? AND notification_key = ? AND NOT (status = 'failed' AND attempts < ? AND COALESCE(failure_code, '') <> '${UNCERTAIN}')`,
    [member.organizationId, member.unitId, member.issuer, member.subject, channel, key, MAX_DELIVERY_ATTEMPTS]);
    return rows.length > 0;
  }

  private async deliver(member: Member, contact: { channel: MessageChannel; address: string }, key: string, message: { subject?: string; text: string },
    summary: NoticeDispatchSummary, reserved = 0): Promise<void> {
    const adapter = this.adapters[contact.channel];
    if (!adapter) return;
    if (adapter.simulated) { summary.simulated += 1; return; }
    const scope: DeliveryScope = { ...member, spaceId: '' };
    if (!await canSendNow(this.pool, member, adapter, reserved)) { summary.skipped += 1; return; }
    const deliveryId = await claimDelivery(this.pool, scope, contact.channel, key);
    if (!deliveryId) { summary.skipped += 1; return; }
    let providerMessageId: string | null;
    try {
      providerMessageId = (await sendWithCredit(this.pool, member, contact.channel, deliveryId, () => adapter.send({ to: contact.address, subject: message.subject, text: message.text, reference: deliveryId }))).providerMessageId;
    } catch (error) {
      await recordDelivery(this.pool, scope, deliveryId, 'failed', null, error instanceof ChannelError ? error.code : 'unexpected');
      summary.failed += 1;
      return;
    }
    // Fora do envio: a mensagem que saiu e não pôde ser registrada não conta como falha, que a mandaria de novo.
    await recordDelivery(this.pool, scope, deliveryId, 'sent', providerMessageId, null);
    summary.sent += 1;
  }

  /** Avisos não lidos dos últimos dois dias, para quem escolheu receber na hora. */
  async runImmediate(now = new Date()): Promise<NoticeDispatchSummary> {
    const summary = emptySummary();
    if (!Object.keys(this.adapters).length) return summary;
    const [rows] = await this.pool.execute<DueNoticeRow[]>(`SELECT n.notice_id AS id, n.notice_type AS type, n.title, n.link, n.process_id AS processId,
        n.created_at AS createdAt, n.read_at AS readAt, n.organization_id AS organizationId, n.unit_id AS unitId,
        n.recipient_issuer AS issuer, n.recipient_subject AS subject
      FROM law_system_notices AS n
      JOIN law_user_unit_assignments AS a ON a.issuer = n.recipient_issuer AND a.subject = n.recipient_subject
        AND a.organization_id = n.organization_id AND a.unit_id = n.unit_id AND a.status = 'active'
        AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
      WHERE n.read_at IS NULL AND n.created_at >= ? ORDER BY n.created_at LIMIT 500`,
    [now.getTime(), new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)]);
    const byMember = new Map<string, DueNoticeRow[]>();
    for (const row of rows) byMember.set(`${row.organizationId}\n${row.unitId}\n${row.issuer}\n${row.subject}`, [...(byMember.get(`${row.organizationId}\n${row.unitId}\n${row.issuer}\n${row.subject}`) ?? []), row]);
    let failure: unknown;
    for (const notices of byMember.values()) {
      // A falha de uma pessoa não atrasa os avisos das outras.
      try { await this.immediateFor(notices, summary); } catch (error) { failure ??= error; summary.failed += 1; }
    }
    if (failure) throw failure;
    return summary;
  }

  private async immediateFor(notices: DueNoticeRow[], summary: NoticeDispatchSummary): Promise<void> {
    const member: Member = { organizationId: notices[0]!.organizationId, unitId: notices[0]!.unitId, issuer: notices[0]!.issuer, subject: notices[0]!.subject };
    const session = backgroundSession(member);
    const authorization = await this.authorization.resolve(session);
    if (!authorization) return;
    const visible = await readableNotices(this.pool, session, authorization, notices);
    if (!visible.length) return;
    const preferences = await loadPreferences(this.pool, member);
    for (const contact of await this.contacts(member)) {
      // Quem também recebe o resumo diário tem o lugar dele guardado no limite do dia.
      const reserved = contact.channel === 'whatsapp' && LAW_NOTICE_PREFERENCE_TYPES.some((type) => frequencyOf(preferences, type, 'whatsapp') === 'digest') ? 1 : 0;
      for (const notice of visible) {
        if (frequencyOf(preferences, notice.type, contact.channel) !== 'immediate') continue;
        // No WhatsApp, a abertura e o convite a entrar no sistema já estão no modelo aprovado pela Meta.
        await this.deliver(member, contact, `notice:${notice.id}`, { subject: 'Fokus Law · aviso', text: contact.channel === 'whatsapp' ? notice.title : noticeMessage(notice.title) }, summary, reserved);
      }
    }
  }

  /**
   * Resumo do dia, às 07:00 do fuso de cada unidade: os avisos do sistema das últimas 24 horas que a pessoa quer em resumo e,
   * nos canais em que não desligou, os avisos de tarefas de cada espaço (o envio que antes só existia pelo botão).
   */
  async runDigest(zone: string, now = new Date()): Promise<NoticeDispatchSummary> { return this.digest(zone, now, this.adapters); }

  /**
   * O WhatsApp depende de conta, modelo e saldo, que podem faltar às 07:00. Até o meio-dia, o resumo que não saiu é tentado de novo, com os
   * avisos que já existiam às 07:00. A chave da entrega impede o segundo envio.
   */
  async retryWhatsAppDigest(zone: string, now = new Date()): Promise<NoticeDispatchSummary> {
    const day = zonedDay(now, zone);
    const due = zonedWallInstant(day, 7, 0, zone);
    if (!this.adapters.whatsapp || now.getTime() < due + 10 * 60_000 || now.getTime() > zonedWallInstant(day, 12, 0, zone)) return emptySummary();
    return this.digest(zone, new Date(due), { whatsapp: this.adapters.whatsapp });
  }

  private async digest(zone: string, now: Date, adapters: Partial<Record<MessageChannel, ChannelAdapter>>): Promise<NoticeDispatchSummary> {
    const summary = emptySummary();
    if (!Object.keys(adapters).length) return summary;
    let failure: unknown;
    const day = zonedDay(now, zone);
    for (const key of this.nothingToSay) if (key.slice(0, 10) < zonedDay(new Date(now.getTime() - 24 * 60 * 60 * 1000), zone)) this.nothingToSay.delete(key);
    for (const unit of await activeUnitsIn(this.pool, zone)) {
      const [members] = await this.pool.execute<Array<RowDataPacket & NoticeRecipient>>(`SELECT issuer, subject FROM law_user_unit_assignments
        WHERE organization_id = ? AND unit_id = ? AND status = 'active'
          AND (access_ends_at_ms IS NULL OR access_ends_at_ms > ?)`, [unit.organizationId, unit.unitId, now.getTime()]);
      const [spaces] = await this.pool.execute<Array<RowDataPacket & { spaceId: string }>>(`SELECT space_id AS spaceId FROM law_work_spaces
        WHERE organization_id = ? AND unit_id = ? AND status = 'active'`, [unit.organizationId, unit.unitId]);
      for (const row of members) {
        const member: Member = { ...unit, issuer: row.issuer, subject: row.subject };
        // A falha de uma pessoa não tira o resumo das outras; a primeira vai para o registro da rotina, no fim.
        try { await this.digestFor(member, spaces, day, now, adapters, summary); } catch (error) { failure ??= error; summary.failed += 1; }
      }
    }
    if (failure) throw failure;
    return summary;
  }

  private async digestFor(member: Member, spaces: ReadonlyArray<{ spaceId: string }>, day: string, now: Date, adapters: Partial<Record<MessageChannel, ChannelAdapter>>,
    summary: NoticeDispatchSummary): Promise<void> {
    const session = backgroundSession(member);
    const authorization = await this.authorization.resolve(session);
    if (!authorization) return;
    const contacts = (await this.contacts(member)).filter((contact) => adapters[contact.channel]);
    if (!contacts.length) return;
    const preferences = await loadPreferences(this.pool, member);
    const [rows] = await this.pool.execute<NoticeRow[]>(`SELECT notice_id AS id, notice_type AS type, title, link, process_id AS processId,
        created_at AS createdAt, read_at AS readAt FROM law_system_notices
      WHERE organization_id = ? AND unit_id = ? AND recipient_issuer = ? AND recipient_subject = ? AND read_at IS NULL AND created_at >= ? AND created_at <= ?
      ORDER BY created_at`, [member.organizationId, member.unitId, member.issuer, member.subject, new Date(now.getTime() - 24 * 60 * 60 * 1000), now]);
    const visible = await readableNotices(this.pool, session, authorization, rows);
    for (const contact of contacts) {
      const titles = visible.filter((notice) => frequencyOf(preferences, notice.type, contact.channel) === 'digest').map((notice) => notice.title);
      if (contact.channel === 'whatsapp') {
        // Uma mensagem só por dia, com os avisos e as tarefas de todos os espaços: cada mensagem gasta um crédito. Sem poder enviar, as
        // tarefas nem são lidas: a leitura de processo sigiloso vai para a auditoria.
        const key = [day, member.organizationId, member.unitId, member.issuer, member.subject].join('\n');
        if (this.nothingToSay.has(key) || await this.settled(member, 'whatsapp', `notice-digest:${day}`) || !await canSendNow(this.pool, member, adapters.whatsapp!)) { summary.skipped += 1; continue; }
        const tasks = frequencyOf(preferences, 'tasks', 'whatsapp') === 'digest' && hasLawPermission(authorization, 'work.read')
          ? await taskSummary(this.pool, session, authorization.role, spaces.map((space) => space.spaceId), hasLawPermission(authorization, 'work.confirm_assignment')) : [];
        if (titles.length + tasks.length) await this.deliver(member, contact, `notice-digest:${day}`, { text: whatsAppDigest(titles, tasks) }, summary);
        else this.nothingToSay.add(key);
        continue;
      }
      if (titles.length) await this.deliver(member, contact, `notice-digest:${day}`, noticeDigest(titles), summary);
    }
    if (!hasLawPermission(authorization, 'work.read')) return;
    const taskAdapters = Object.fromEntries(Object.entries(adapters)
      .filter(([channel]) => channel !== 'whatsapp' && frequencyOf(preferences, 'tasks', channel as LawNoticeChannel) === 'digest')) as Partial<Record<MessageChannel, ChannelAdapter>>;
    if (!Object.keys(taskAdapters).length) return;
    for (const space of spaces) {
      const result = await dispatchForUser(this.pool, { session, role: authorization.role, spaceId: space.spaceId,
        canConfirm: hasLawPermission(authorization, 'work.confirm_assignment'), adapters: taskAdapters, now });
      summary.sent += result.sent; summary.simulated += result.simulated; summary.failed += result.failed; summary.skipped += result.skipped;
    }
  }
}

export function registerNoticeRoutes(app: FastifyInstance, pool: Pool, messaging: Pick<MessagingConfig, 'adapters'> = readMessagingConfig(process.env)): void {
  const service = new NoticeService(pool, app.authorizationService);
  app.get('/notices', { config: { permission: 'session' } }, async (request) => service.bell(lawSessionOf(request)));
  app.post<{ Body: { ids?: string[] } }>('/notices/read', {
    schema: { body: { type: 'object', additionalProperties: false, properties: {
      ids: { type: 'array', maxItems: 100, items: { type: 'string', minLength: 36, maxLength: 36 } },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.markRead(lawSessionOf(request), request.body.ids ?? null);
    return reply.code(204).send();
  });
  app.post<{ Body: { ids: string[] } }>('/notices/dismiss', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['ids'], properties: {
      ids: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string', minLength: 36, maxLength: 36 } },
    } } },
    config: { permission: 'session' },
  }, async (request, reply) => {
    await service.dismiss(lawSessionOf(request), request.body.ids);
    return reply.code(204).send();
  });
  app.post('/notices/test', { config: { permission: 'session' } }, async (request, reply) => {
    await service.sendTest(lawSessionOf(request));
    return reply.code(202).send();
  });
  app.get('/me/notice-preferences', { config: { permission: 'session' } }, async (request) => service.preferences(lawSessionOf(request)));
  // Estado de cada canal para a própria pessoa: a tela bloqueia o que ainda não envia, em vez de oferecer uma escolha sem efeito.
  app.get('/me/notice-channels', { config: { permission: 'session' } }, async (request) => channelStates(pool, lawSessionOf(request), messaging.adapters));
  app.put<{ Body: { preferences: LawNoticePreference[] } }>('/me/notice-preferences', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['preferences'], properties: {
      preferences: { type: 'array', maxItems: LAW_NOTICE_PREFERENCE_TYPES.length * LAW_NOTICE_CHANNELS.length, items: {
        type: 'object', additionalProperties: false, required: ['type', 'channel', 'frequency'], properties: {
          type: { type: 'string', enum: [...LAW_NOTICE_PREFERENCE_TYPES] },
          channel: { type: 'string', enum: [...LAW_NOTICE_CHANNELS] },
          frequency: { type: 'string', enum: ['immediate', 'digest', 'off'] },
        } } },
    } } },
    config: { permission: 'session', errors: [[InvalidNoticePreferencesError, 422, 'invalid_preferences']] },
  }, async (request, reply) => {
    // Canal que o servidor não tem como usar não pode ser ligado; desligar sempre pode.
    if (request.body.preferences.some((item) => item.frequency !== 'off' && !deliversNotices(messaging.adapters, item.channel))) {
      return reply.code(409).send({ error: 'channel_unavailable' });
    }
    await service.setPreferences(lawSessionOf(request), request.body.preferences);
    return reply.code(204).send();
  });
}

