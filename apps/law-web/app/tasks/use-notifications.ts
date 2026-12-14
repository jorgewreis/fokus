'use client';

import type { LawNotificationList } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { LawApiError } from '../../lib/law-api';
import { LAW_LIVE_EVERY_MS, lawQuery, useRefetchWhenChanged } from '../../lib/law-query';

/** The notices of the user, read again whenever `stamp` changes and every 30 s while the tab is visible. */
export function useNotifications(base: string, stamp: unknown) {
  const notices = useQuery({ ...lawQuery<LawNotificationList>(`${base}/notifications`), refetchInterval: LAW_LIVE_EVERY_MS });
  useRefetchWhenChanged(stamp, notices.refetch);
  // What was read before is kept through a passing failure, never after access is refused.
  const refused = notices.error instanceof LawApiError && notices.error.status === 403;
  return { list: refused ? null : notices.data ?? null, failed: notices.isError, reload: () => void notices.refetch() };
}
