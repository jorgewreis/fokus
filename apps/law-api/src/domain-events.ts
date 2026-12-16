import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { LawSystemNoticeType } from '@fokus/contracts';

/**
 * Eventos de domínio (REI-840). Quem muda algo que outra pessoa precisa saber chama `emit` na mesma transação da mudança;
 * o evento vira um aviso no sino de cada destinatário e os jobs de aviso cuidam dos canais. Este módulo não depende da
 * autorização, para que qualquer serviço possa emitir sem ciclo de importação.
 */
type Queryable = Pick<Pool, 'execute'>;
export type NoticeRecipient = { issuer: string; subject: string };
export type DomainEvent = {
  type: LawSystemNoticeType;
  organizationId: string;
  unitId: string;
  recipients: readonly NoticeRecipient[] | 'unit_administrators';
  /** Título genérico: nunca nome de parte, conteúdo de processo ou dado pessoal. */
  title: string;
  link?: string | null;
  /** Aviso de processo: só aparece e só sai para quem lê o processo no momento. */
  processId?: string | null;
  /** Mesma chave para o mesmo destinatário grava uma vez só. */
  dedupeKey: string;
};

export async function unitAdministrators(db: Queryable, scope: { organizationId: string; unitId: string }): Promise<NoticeRecipient[]> {
  const [rows] = await db.execute<Array<RowDataPacket & NoticeRecipient>>(`SELECT DISTINCT p.issuer, p.subject FROM law_user_unit_role_profiles AS p
    JOIN law_user_unit_roles AS r ON r.issuer = p.issuer AND r.subject = p.subject AND r.organization_id = p.organization_id AND r.unit_id = p.unit_id
    JOIN law_user_unit_assignments AS a ON a.issuer = p.issuer AND a.subject = p.subject AND a.organization_id = p.organization_id AND a.unit_id = p.unit_id
    WHERE p.organization_id = ? AND p.unit_id = ? AND p.role_code = 'administrator' AND r.status = 'active' AND a.status = 'active'`,
  [scope.organizationId, scope.unitId]);
  return rows.map((row) => ({ issuer: row.issuer, subject: row.subject }));
}

/** Grava o aviso para cada destinatário. Devolve quantos avisos novos. */
export async function emit(db: Queryable, event: DomainEvent): Promise<number> {
  const listed = event.recipients === 'unit_administrators' ? await unitAdministrators(db, event) : event.recipients;
  const recipients = [...new Map(listed.filter((item) => item.issuer && item.subject)
    .map((recipient) => [`${recipient.issuer}\n${recipient.subject}`, recipient])).values()];
  if (!recipients.length) return 0;
  const title = event.title.length > 200 ? `${event.title.slice(0, 197)}...` : event.title;
  const [result] = await db.execute(`INSERT IGNORE INTO law_system_notices
    (notice_id, organization_id, unit_id, recipient_issuer, recipient_subject, notice_type, dedupe_key, title, link, process_id)
    VALUES ${recipients.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
  recipients.flatMap((recipient) => [randomUUID(), event.organizationId, event.unitId, recipient.issuer, recipient.subject, event.type,
    event.dedupeKey.slice(0, 160), title, event.link ?? null, event.processId ?? null]));
  return Number((result as { affectedRows?: number } | undefined)?.affectedRows ?? 0);
}
