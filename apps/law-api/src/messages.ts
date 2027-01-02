import { createHash, randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawMessageChannelState, LawMessagePreview, LawNotification, LawNotificationType } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';
import { registerDomainErrors } from './http-errors.js';
import { notificationErrors, NotificationService, NotificationWorkspaceNotFoundError } from './notifications.js';
import { isAllSpaces } from './space-scope.js';
import { lawContext } from './permission-gate.js';
import { SignatureService } from './signatures.js';
import { canSendNow, sendWithCredit, WHATSAPP_ALLOWED_SQL } from './message-credits.js';
import { ChannelError, UNCERTAIN, deliversNotices, MESSAGE_CHANNELS, readMessagingConfig, type ChannelAdapter, type MessageChannel, type MessagingConfig } from './channels.js';
import { recordAudit } from './audit-log.js';

// REI-539: textos, planejamento e envio. Sem canal configurado (padrão) nada sai do sistema.

const headings: Record<LawNotificationType, string> = {
  signature: 'aguardando assinatura',
  overdue: 'tarefa vencida',
  due_soon: 'prazo próximo',
  confirmation: 'indicação aguardando confirmação',
  assignment: 'tarefa atribuída',
  priority_raised: 'prioridade elevada por atraso',
  stage_overdue: 'etapa acima do tempo máximo',
  sector_unattended: 'setor sem responsável',
};

const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();

/**
 * The messenger text, complete for every process, secret ones included (product decision). It may only
 * be built for someone who currently reads the item.
 */
export function composeMessage(notice: Pick<LawNotification, 'type' | 'title' | 'cnj'>, defendantName: string | null,
  systemName: string | null): string {
  return [
    `Fokus Law · ${headings[notice.type]}`,
    `Processo: ${notice.cnj}`,
    `Réu: ${oneLine(defendantName ?? 'Não informado')}`,
    `${notice.type === 'signature' ? 'Documento pendente' : 'Pendência'}: ${oneLine(notice.title)}`,
    `Sistema: ${oneLine(systemName ?? 'Fokus Law')}`,
  ].join('\n');
}

const summaryLines: ReadonlyArray<[LawNotificationType, string, string]> = [
  ['overdue', 'tarefa vencida', 'tarefas vencidas'],
  ['due_soon', 'prazo próximo', 'prazos próximos'],
  ['signature', 'aguarda assinatura', 'aguardam assinatura'],
  ['confirmation', 'indicação aguarda confirmação', 'indicações aguardam confirmação'],
  ['assignment', 'tarefa atribuída', 'tarefas atribuídas'],
  ['priority_raised', 'prioridade elevada por atraso', 'prioridades elevadas por atraso'],
  ['stage_overdue', 'etapa acima do tempo máximo', 'etapas acima do tempo máximo'],
  ['sector_unattended', 'setor sem responsável', 'setores sem responsável'],
];

/** The e-mail summary carries counts only. */
export function composeEmailSummary(notices: readonly Pick<LawNotification, 'type'>[]): { subject: string; body: string } | null {
  const lines = summaryLines.flatMap(([type, one, many]) => {
    const total = notices.filter((notice) => notice.type === type).length;
    return total ? [`${total} ${total === 1 ? one : many}`] : [];
  });
  if (!lines.length) return null;
  return { subject: 'Fokus Law · resumo do dia', body: `${lines.join('\n')}\n\nAbra o sistema para ver os itens.` };
}

/** As contagens das tarefas de todos os espaços, somadas, para o resumo único do WhatsApp. */
export async function taskSummary(pool: Pool, session: LawSession, role: LawRole, spaceIds: readonly string[], canConfirm: boolean): Promise<string[]> {
  const service = new NotificationService(pool);
  const unread: LawNotification[] = [];
  for (const spaceId of spaceIds) unread.push(...(await service.list(session, role, spaceId, canConfirm)).items.filter((item) => !item.read && item.type !== 'sector_unattended'));
  return composeEmailSummary(unread)?.body.split('\n\n')[0]!.split('\n') ?? [];
}

export class MessagePreviewService {
  private readonly notifications: NotificationService;
  private readonly signatures: SignatureService;

  constructor(private readonly pool: Pool, private readonly sendingEnabled = false) {
    this.notifications = new NotificationService(pool);
    this.signatures = new SignatureService(pool);
  }

  /** What would be said to this user about their own unread notices. */
  async preview(session: LawSession, role: LawRole, spaceId: string, canConfirm: boolean): Promise<LawMessagePreview> {
    // A prévia e o envio falam de um espaço real: o agregado é só leitura e não entra no registro de entregas.
    if (isAllSpaces(spaceId)) throw new NotificationWorkspaceNotFoundError();
    // The notices already carry only what the user reads now.
    const unread = (await this.notifications.list(session, role, spaceId, canConfirm)).items.filter((item) => !item.read && item.type !== 'sector_unattended');
    const email = composeEmailSummary(unread);
    if (!unread.length) return { sendingEnabled: this.sendingEnabled, email, messages: [] };
    const systems = new Map((await this.signatures.pending(session, role, spaceId))
      .map((item) => [`signature:${item.id}`, item.systemName]));
    const items = [...new Set(unread.map((item) => item.workItemId))];
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      workItemId: string; processId: string; defendantName: string | null; confidentialityLevel: number;
    }>>(`SELECT wi.work_item_id AS workItemId, p.process_id AS processId, p.defendant_name AS defendantName,
        p.confidentiality_level AS confidentialityLevel
      FROM law_work_items AS wi
      LEFT JOIN law_work_items AS parent ON parent.organization_id = wi.organization_id AND parent.unit_id = wi.unit_id
        AND parent.space_id = wi.space_id AND parent.work_item_id = wi.parent_item_id
      JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
        AND p.process_id = COALESCE(parent.process_id, wi.process_id)
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.space_id = ?
        AND wi.work_item_id IN (${items.map(() => '?').join(', ')})`,
    [session.tenant.organizationId, session.tenant.unitId, spaceId, ...items]);
    const processes = new Map(rows.map((row) => [row.workItemId, row]));
    const secret = new Set(rows.filter((row) => row.confidentialityLevel >= 2).map((row) => row.processId));
    for (const processId of secret) {
      await recordAudit(this.pool, session, { action: 'process.content.accessed', resourceType: 'process', resourceId: processId, data: { source: 'message.preview' } });
    }
    return {
      sendingEnabled: this.sendingEnabled,
      email,
      messages: unread.flatMap((item) => {
        const process = processes.get(item.workItemId);
        return process ? [{ key: item.key, text: composeMessage(item, process.defendantName, systems.get(item.key) ?? null) }] : [];
      }),
    };
  }
}


/** Planned sends for one channel: one summary per distinct content (e-mail and WhatsApp), one messenger text per unread notice (Telegram). */
export type PlannedMessage = { channel: MessageChannel; key: string; subject?: string; text: string };

export function planMessages(channels: readonly MessageChannel[], preview: Pick<LawMessagePreview, 'email' | 'messages'>,
  day: string): PlannedMessage[] {
  return channels.flatMap((channel): PlannedMessage[] => {
    if (channel === 'telegram') return preview.messages.map((message) => ({ channel, key: message.key, text: message.text }));
    // O WhatsApp leva só as contagens, como o e-mail: nem parte nem número de processo, e uma mensagem só, porque cada uma gasta um crédito.
    if (!preview.email) return [];
    const digest = createHash('sha256').update(preview.email.body).digest('hex').slice(0, 16);
    return [{ channel, key: `summary:${day}:${digest}`, subject: preview.email.subject, text: channel === 'whatsapp' ? preview.email.body.split('\n\n')[0]! : preview.email.body }];
  });
}

export const MAX_DELIVERY_ATTEMPTS = 5;

export type DispatchSummary = { sent: number; simulated: number; failed: number; skipped: number };
export type DispatchInput = {
  session: LawSession; role: LawRole; spaceId: string; canConfirm: boolean;
  adapters: Partial<Record<MessageChannel, ChannelAdapter>>; now?: Date;
};

export type DeliveryScope = { organizationId: string; unitId: string; spaceId: string; issuer: string; subject: string };
type Scope = DeliveryScope;

/** A claim not finished within this lease is reclaimed; the provider may then receive the message twice, which is preferred to losing it. */
export const CLAIM_LEASE_MINUTES = 10;

const isDuplicate = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY';

/** Claims a delivery: a new row, a failed one still under the attempt limit, or a claim whose lease has expired. */
export async function claimDelivery(pool: Pool, scope: Scope, channel: MessageChannel, key: string): Promise<string | null> {
  const where = 'organization_id = ? AND unit_id = ? AND space_id = ? AND issuer = ? AND subject = ? AND channel = ? AND notification_key = ?';
  const args = [scope.organizationId, scope.unitId, scope.spaceId, scope.issuer, scope.subject, channel, key];
  const deliveryId = randomUUID();
  try {
    await pool.execute(`INSERT INTO law_message_deliveries
      (delivery_id, organization_id, unit_id, space_id, issuer, subject, channel, notification_key, status, claimed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', CURRENT_TIMESTAMP(3))`, [deliveryId, ...args]);
    return deliveryId;
  } catch (error) {
    if (!isDuplicate(error)) throw error;
  }
  const [claimed] = await pool.execute<ResultSetHeader>(`UPDATE law_message_deliveries
    SET status = 'queued', attempts = attempts + 1, claimed_at = CURRENT_TIMESTAMP(3), failure_code = NULL
    WHERE ${where} AND attempts < ? AND (
      (status = 'failed' AND COALESCE(failure_code, '') <> '${UNCERTAIN}')
      OR (status = 'queued' AND claimed_at < CURRENT_TIMESTAMP(3) - INTERVAL ${CLAIM_LEASE_MINUTES} MINUTE))`,
  [...args, MAX_DELIVERY_ATTEMPTS]);
  if (claimed.affectedRows !== 1) return null;
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT delivery_id AS deliveryId FROM law_message_deliveries WHERE ${where}`, args);
  return rows[0]?.deliveryId ?? null;
}

/** Só encerra a entrega reservada: a falha que o provedor informou enquanto isso não é coberta pelo "enviado". */
export async function recordDelivery(pool: Pool, scope: Scope, deliveryId: string, status: 'sent' | 'simulated' | 'failed',
  providerMessageId: string | null, failureCode: string | null): Promise<void> {
  const [closed] = await pool.execute<ResultSetHeader>(`UPDATE law_message_deliveries
    SET status = ?, provider_message_id = ?, failure_code = ?, finished_at = CURRENT_TIMESTAMP(3)
    WHERE delivery_id = ? AND status = 'queued'`, [status, providerMessageId, failureCode, deliveryId]);
  if (closed.affectedRows !== 1) return;
  await recordAudit(pool, { organizationId: scope.organizationId, unitId: scope.unitId, issuer: scope.issuer, subject: scope.subject }, { action: 'message.sent', resourceType: 'message_delivery', resourceId: deliveryId, data: { status, failureCode } });
}

/**
 * Sends the user's own unread notices to the verified contacts they enabled. Only the people who read the item
 * receive it, and each notice goes once per channel: the delivery table holds the key, never the text.
 */
export async function dispatchForUser(pool: Pool, input: DispatchInput): Promise<DispatchSummary> {
  const summary: DispatchSummary = { sent: 0, simulated: 0, failed: 0, skipped: 0 };
  const channels = (Object.keys(input.adapters) as MessageChannel[]);
  if (!channels.length) return summary;
  const { session } = input;
  const scope: Scope = { organizationId: session.tenant.organizationId, unitId: session.tenant.unitId,
    issuer: session.issuer, subject: session.subject, spaceId: input.spaceId };
  const preview = await new MessagePreviewService(pool, true).preview(session, input.role, input.spaceId, input.canConfirm);
  const day = (input.now ?? new Date()).toISOString().slice(0, 10);
  const [contacts] = await pool.execute<RowDataPacket[]>(`SELECT channel, address FROM law_message_contacts
    WHERE organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ?
      AND enabled = TRUE AND verified_at IS NOT NULL AND channel IN (${channels.map(() => '?').join(', ')})`,
  [scope.organizationId, scope.unitId, scope.issuer, scope.subject, ...channels]);
  for (const contact of contacts as Array<RowDataPacket & { channel: MessageChannel; address: string }>) {
    const adapter = input.adapters[contact.channel];
    if (!adapter) continue;
    for (const planned of planMessages([contact.channel], preview, day)) {
      // Simulated runs write nothing to the queue, so a later live run still delivers the same notice.
      if (adapter.simulated) { summary.simulated += 1; continue; }
      if (!await canSendNow(pool, scope, adapter)) { summary.skipped += 1; continue; }
      const deliveryId = await claimDelivery(pool, scope, contact.channel, planned.key);
      if (!deliveryId) { summary.skipped += 1; continue; }
      let providerMessageId: string | null;
      try {
        providerMessageId = (await sendWithCredit(pool, scope, contact.channel, deliveryId,
          () => adapter.send({ to: contact.address, subject: planned.subject, text: planned.text, reference: deliveryId }))).providerMessageId;
      } catch (error) {
        // Only a failed send is recorded as failed. A failure to record a successful send leaves the claim to expire.
        const code = error instanceof ChannelError ? error.code : 'unexpected';
        await recordDelivery(pool, scope, deliveryId, 'failed', null, code);
        summary.failed += 1;
        continue;
      }
      await recordDelivery(pool, scope, deliveryId, 'sent', providerMessageId, null);
      summary.sent += 1;
    }
  }
  return summary;
}

/** Mascara o endereço para a tela: o suficiente para reconhecer, nunca o endereço inteiro. */
export function maskAddress(address: string): string {
  const at = address.indexOf('@');
  if (at > 0) return `${address.slice(0, 1)}***${address.slice(at)}`;
  return address.length <= 4 ? '***' : `***${address.slice(-4)}`;
}

type ContactRow = { channel: MessageChannel; address: string; enabled: number | boolean; verified: number | boolean };

/**
 * Estado de cada canal para o usuário: serviço não configurado, sem contato, contato não verificado ou
 * desligado, pronto, e a última falha de envio registrada. Nada aqui envia mensagem.
 */
export function describeChannels(adapters: Partial<Record<MessageChannel, ChannelAdapter>>, contacts: readonly ContactRow[],
  failures: Partial<Record<MessageChannel, string>>): LawMessageChannelState[] {
  return MESSAGE_CHANNELS.map((channel) => {
    const contact = contacts.find((row) => row.channel === channel);
    const recipient = contact ? maskAddress(contact.address) : null;
    const lastFailure = failures[channel] ?? null;
    let state: LawMessageChannelState['state'];
    if (!deliversNotices(adapters, channel)) state = 'not_configured';
    else if (!contact) state = 'no_contact';
    else if (!contact.verified) state = 'unverified';
    else if (!contact.enabled) state = 'disabled';
    else state = lastFailure ? 'failed' : 'ready';
    return { channel, state, recipient, lastFailure };
  });
}

export async function channelStates(pool: Pool, session: LawSession, configured: Partial<Record<MessageChannel, ChannelAdapter>>): Promise<LawMessageChannelState[]> {
  const adapters = { ...configured };
  if (adapters.whatsapp && !adapters.whatsapp.simulated) {
    const [enabled] = await pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_whatsapp_settings AS st WHERE st.organization_id = ? AND st.unit_id = ? AND st.enabled = TRUE AND ${WHATSAPP_ALLOWED_SQL}`,
      [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject]);
    // Desligado na unidade, o canal não existe para ninguém dela; nem para quem ficou fora da escolha.
    if (!enabled.length) delete adapters.whatsapp;
  }
  const tenant = [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject];
  const [contacts] = await pool.execute<RowDataPacket[]>(`SELECT channel, address, enabled, verified_at IS NOT NULL AS verified
    FROM law_message_contacts WHERE organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ?`, tenant);
  const [failed] = await pool.execute<RowDataPacket[]>(`SELECT channel, failure_code AS code FROM law_message_deliveries
    WHERE organization_id = ? AND unit_id = ? AND issuer = ? AND subject = ? AND status = 'failed' AND failure_code IS NOT NULL
    ORDER BY finished_at DESC`, tenant);
  const failures: Partial<Record<MessageChannel, string>> = {};
  for (const row of failed as Array<RowDataPacket & { channel: MessageChannel; code: string }>) failures[row.channel] ??= row.code;
  return describeChannels(adapters, contacts as unknown as ContactRow[], failures);
}

export function registerMessageRoutes(app: FastifyInstance, pool: Pool, messaging: MessagingConfig = readMessagingConfig(process.env)): void {
  const sendingEnabled = Object.keys(messaging.adapters).length > 0;
  const service = new MessagePreviewService(pool, sendingEnabled);
  // A prévia e o envio leem os avisos: o espaço ausente responde como no módulo de avisos.
  registerDomainErrors(app, notificationErrors);
  // Quem lê o trabalho vê a prévia dos seus avisos; quem confirma indicações também recebe os de confirmação.
  const context = (request: FastifyRequest): { session: LawSession; role: LawRole; canConfirm: boolean } => {
    const { session, authorization } = lawContext(request);
    return { session, role: authorization.role, canConfirm: hasLawPermission(authorization, 'work.confirm_assignment') };
  };
  const params = { type: 'object', additionalProperties: false, required: ['spaceId'],
    properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/notifications/message-preview', { schema: { params }, config: { permission: 'work.read' } },
    async (request) => {
      const { session, role, canConfirm } = context(request);
      return { ...await service.preview(session, role, request.params.spaceId, canConfirm), channels: await channelStates(pool, session, messaging.adapters) };
    });
  app.post<{ Params: { spaceId: string } }>('/workspaces/:spaceId/notifications/dispatch', {
    schema: { params },
    config: { permission: 'work.read' },
    // Sem canal configurado o envio não existe para ninguém: o 409 responde antes do gate de permissão, como antes da migração.
    onRequest: async (_request, reply) => {
      if (!sendingEnabled) return reply.code(409).send({ error: 'messaging_disabled', reason: messaging.blockedReason });
    },
  }, async (request) => {
    const { session, role, canConfirm } = context(request);
    return dispatchForUser(pool, { session, role, spaceId: request.params.spaceId, canConfirm, adapters: messaging.adapters });
  });
}
