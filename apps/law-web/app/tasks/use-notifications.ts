'use client';

import type { LawNotificationList } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

/** The notices of the user, read again whenever `stamp` changes. */
export function useNotifications(base: string, stamp: unknown) {
  const [state, setState] = useState<{ list: LawNotificationList | null; failed: boolean }>({ list: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    lawGet<LawNotificationList>(`${base}/notifications`).then(
      (list) => { if (active) setState({ list, failed: false }); },
      () => { if (active) setState((current) => ({ ...current, failed: true })); },
    );
    return () => { active = false; };
  }, [base, stamp, attempt]);
  return { ...state, reload: () => setAttempt((current) => current + 1) };
}
