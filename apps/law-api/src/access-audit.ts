import type { Pool, PoolConnection } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import { recordAudit } from './audit-log.js';

/** Records that secret content (grade 2 or above) was returned: one event per process, never the content. */
export async function recordConfidentialAccess(database: Pool | PoolConnection, session: LawSession,
  rows: readonly { processId: string; confidentialityLevel: number }[], source: string): Promise<void> {
  const processIds = [...new Set(rows.filter((row) => row.confidentialityLevel >= 2).map((row) => row.processId))];
  if (!processIds.length) return;
  await recordAudit(database, session, processIds.map((processId) => ({
    action: 'process.content.accessed', resourceType: 'process', resourceId: processId, data: { source },
  })));
}
