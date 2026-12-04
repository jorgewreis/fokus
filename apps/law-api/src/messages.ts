import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawMessagePreview, LawNotification, LawNotificationType } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type LawRole } from './authorization.js';
import { NotificationService, NotificationWorkspaceNotFoundError } from './notifications.js';
import { SignatureService } from './signatures.js';

// REI-539: only the texts. There is no provider, contact or sending path here.

const headings: Record<LawNotificationType, string> = {
  signature: 'aguardando assinatura',
  overdue: 'tarefa vencida',
  due_soon: 'prazo próximo',
  confirmation: 'indicação aguardando confirmação',
  assignment: 'tarefa atribuída',
};

const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();

/**
 * The messenger text, complete for every process, secret ones included (product decision). It may only
 * be built for someone who currently reads the item.
 */
export function composeMessage(notice: Pick<LawNotification, 'type' | 'title' | 'cnj'>, defendantName: string,
  systemName: string | null): string {
  return [
    `Fokus Law · ${headings[notice.type]}`,
    `Processo: ${notice.cnj}`,
    `Réu: ${oneLine(defendantName)}`,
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

export class MessagePreviewService {
  private readonly notifications: NotificationService;
  private readonly signatures: SignatureService;

  constructor(private readonly pool: Pool) {
    this.notifications = new NotificationService(pool);
    this.signatures = new SignatureService(pool);
  }

  /** What would be said to this user about their own unread notices. */
  async preview(session: LawSession, role: LawRole, spaceId: string, canConfirm: boolean): Promise<LawMessagePreview> {
    // The notices already carry only what the user reads now.
    const unread = (await this.notifications.list(session, role, spaceId, canConfirm)).items.filter((item) => !item.read);
    const email = composeEmailSummary(unread);
    if (!unread.length) return { sendingEnabled: false, email, messages: [] };
    const systems = new Map((await this.signatures.pending(session, role, spaceId))
      .map((item) => [`signature:${item.id}`, item.systemName]));
    const items = [...new Set(unread.map((item) => item.workItemId))];
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      workItemId: string; processId: string; defendantName: string; confidentialityLevel: number;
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
      await this.pool.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, JSON_OBJECT('source', 'message.preview'))`,
      [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, processId]);
    }
    return {
      sendingEnabled: false,
      email,
      messages: unread.flatMap((item) => {
        const process = processes.get(item.workItemId);
        return process ? [{ key: item.key, text: composeMessage(item, process.defendantName, systems.get(item.key) ?? null) }] : [];
      }),
    };
  }
}

export function registerMessageRoutes(app: FastifyInstance, pool: Pool, service = new MessagePreviewService(pool)): void {
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/notifications/message-preview', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId'],
      properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    if (!authorization || !hasLawPermission(authorization, 'work.read')) return reply.code(403).send({ error: 'permission_denied' });
    try {
      return await service.preview(session, authorization.role, request.params.spaceId,
        hasLawPermission(authorization, 'work.confirm_assignment'));
    } catch (error) {
      if (error instanceof NotificationWorkspaceNotFoundError) return reply.code(404).send({ error: 'workspace_not_found' });
      throw error;
    }
  });
}
