'use client';

import type { LawNotificationList } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';

/** The notices of the user, read again whenever `stamp` changes. */
export function useNotifications(base: string, stamp: unknown) {
  const [state, setState] = useState<{ list: LawNotificationList | null; failed: boolean }>({ list: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    lawGet<LawNotificationList>(`${base}/notifications`).then(
      (list) => { if (active) setState({ list, failed: false }); },
      // What was read before is kept through a passing failure, never after access is refused.
      (error: unknown) => {
        const refused = error instanceof LawApiError && error.status === 403;
        if (active) setState((current) => ({ list: refused ? null : current.list, failed: true }));
      },
    );
    return () => { active = false; };
  }, [base, stamp, attempt]);
  // Tempo real: a cada 30 s os avisos são lidos de novo, sem apagar o que já está na tela.
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setAttempt((current) => current + 1); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  return { ...state, reload: () => setAttempt((current) => current + 1) };
}
