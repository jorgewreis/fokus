import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';

/**
 * Retenção da auditoria por categoria (REI-839). O registro é imutável (gatilhos de 022 e 080): nada é apagado nem
 * alterado. Depois da janela da tela, o job copia o evento para `law_audit_events_archive` com a categoria e a data até
 * quando ele precisa ser guardado. Apagar eventos vencidos exigiria uma migração de contração aprovada, que não existe.
 *
 * A primeira categoria cujo prefixo casa com o código do evento vence; a ordem importa.
 */
export const AUDIT_RETENTION = [
  { category: 'confidential_access', label: 'Acesso a sigilo e inclusões em processo', prefixes: ['process.content.accessed', 'process.inclusion.', 'work.control_report.'], years: 20 },
  { category: 'authorization', label: 'Acessos, perfis, substituições e políticas', prefixes: ['authorization.', 'unit.'], years: 10 },
  { category: 'process', label: 'Processos e pessoas', prefixes: ['process.', 'person.'], years: 10 },
  { category: 'messages', label: 'Mensagens enviadas', prefixes: ['message.'], years: 2 },
  { category: 'work', label: 'Tarefas, expedições, agenda e relatórios', prefixes: ['work.', 'agenda.', 'analytics.'], years: 5 },
] as const;
export const AUDIT_DEFAULT_RETENTION = { category: 'other', label: 'Outros eventos', years: 5 } as const;
/** Janela da tela de Auditoria: depois dela o evento também vai para o arquivo frio. */
export const AUDIT_ONLINE_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

export type AuditRetention = { category: string; years: number };

export function retentionOf(action: string): AuditRetention {
  const found = AUDIT_RETENTION.find((rule) => rule.prefixes.some((prefix) => action.startsWith(prefix)));
  return found ? { category: found.category, years: found.years } : { category: AUDIT_DEFAULT_RETENTION.category, years: AUDIT_DEFAULT_RETENTION.years };
}

/** Último dia em que o evento precisa ser guardado, em UTC. */
export function retainUntil(occurredAt: Date, years: number): string {
  const until = new Date(occurredAt);
  until.setUTCFullYear(until.getUTCFullYear() + years);
  return until.toISOString().slice(0, 10);
}

type EventRow = RowDataPacket & { eventId: string; action: string; occurredAt: Date | string };

/**
 * Copia para o arquivo frio, em lotes, os eventos de todas as unidades que passaram da janela da tela e ainda não foram
 * copiados. É idempotente (`INSERT IGNORE` pela chave do evento): duas instâncias ao mesmo tempo não duplicam nada.
 */
export class AuditArchiver {
  constructor(private readonly pool: Pool, private readonly batchSize = 500, private readonly maxBatches = 20) {}

  async run(now: Date = new Date()): Promise<number> {
    const startedAt = new Date();
    const before = new Date(now.getTime() - AUDIT_ONLINE_DAYS * DAY_MS);
    let total = 0;
    for (let batch = 0; batch < this.maxBatches; batch++) {
      const [rows] = await this.pool.execute<EventRow[]>(`SELECT e.event_id AS eventId, e.organization_id AS organizationId,
          e.action_code AS action, e.occurred_at AS occurredAt
        FROM law_audit_events AS e
        WHERE e.occurred_at < ? AND NOT EXISTS (SELECT 1 FROM law_audit_events_archive AS a WHERE a.event_id = e.event_id)
        ORDER BY e.occurred_at, e.event_id LIMIT ${Number(this.batchSize)}`, [before]);
      if (!rows.length) break;
      for (const row of rows) {
        const retention = retentionOf(row.action);
        const [result] = await this.pool.execute(`INSERT IGNORE INTO law_audit_events_archive
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data,
           occurred_at, request_id, client_ip, user_agent, retention_category, retain_until)
          SELECT event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data,
            occurred_at, request_id, client_ip, user_agent, ?, ?
          FROM law_audit_events WHERE event_id = ?`,
        [retention.category, retainUntil(new Date(row.occurredAt), retention.years), row.eventId]);
        total += Number((result as { affectedRows?: number }).affectedRows ?? 0);
      }
      if (rows.length < this.batchSize) break;
    }
    if (total > 0) {
      await this.pool.execute(`INSERT INTO law_audit_archive_runs (run_id, archived_before, events, started_at) VALUES (?, ?, ?, ?)`,
        [randomUUID(), before, total, startedAt]);
    }
    return total;
  }
}
