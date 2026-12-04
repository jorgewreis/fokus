'use client';

import type { LawPendingSignature } from '@fokus/contracts';
import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

/** The signatures waiting for the user. Read again whenever `stamp` changes, which is how the notice shows up. */
export function useSignatures(base: string, stamp: unknown) {
  const [state, setState] = useState<{ items: LawPendingSignature[] | null; failed: boolean }>({ items: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    lawGet<LawPendingSignature[]>(`${base}/signatures`).then(
      (items) => { if (active) setState({ items, failed: false }); },
      () => { if (active) setState((current) => ({ ...current, failed: true })); },
    );
    return () => { active = false; };
  }, [base, stamp, attempt]);
  return { ...state, reload: () => setAttempt((current) => current + 1) };
}
