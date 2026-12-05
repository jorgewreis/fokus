import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';

/** Records that secret content (grade 2 or above) was returned: one event per process, never the content. */
export async function recordConfidentialAccess(database: Pool | PoolConnection, session: LawSession,
  rows: readonly { processId: string; confidentialityLevel: number }[], source: string): Promise<void> {
  const processIds = [...new Set(rows.filter((row) => row.confidentialityLevel >= 2).map((row) => row.processId))];
  if (!processIds.length) return;
  await database.execute(`INSERT INTO law_audit_events
    (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
    VALUES ${processIds.map(() => "(?, ?, ?, ?, ?, 'process.content.accessed', 'process', ?, ?)").join(', ')}`,
  processIds.flatMap((processId) => [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer,
    session.subject, processId, JSON.stringify({ source })]));
}
