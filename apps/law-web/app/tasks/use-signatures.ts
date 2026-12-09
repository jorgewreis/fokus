'use client';

import { useEffect, useState } from 'react';
import { LawApiError, lawGet } from '../../lib/law-api';
import type { SignatureListSource } from './signature-stage-model';

/** The signatures waiting for the user. Read again whenever `stamp` changes, which is how the notice shows up. */
export function useSignatures(base: string, stamp: unknown) {
  const [state, setState] = useState<{ items: SignatureListSource[] | null; failed: boolean }>({ items: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    lawGet<SignatureListSource[]>(`${base}/signatures`).then(
      (items) => { if (active) setState({ items, failed: false }); },
      // What was read before is kept through a passing failure, never after access is refused.
      (error: unknown) => {
        const refused = error instanceof LawApiError && error.status === 403;
        if (active) setState((current) => ({ items: refused ? null : current.items, failed: true }));
      },
    );
    return () => { active = false; };
  }, [base, stamp, attempt]);
  return { ...state, reload: () => setAttempt((current) => current + 1) };
}
