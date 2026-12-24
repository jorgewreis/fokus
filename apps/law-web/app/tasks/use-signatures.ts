'use client';

import { useQuery } from '@tanstack/react-query';
import { LawApiError } from '../../lib/law-api';
import { lawQuery, useRefetchWhenChanged } from '../../lib/law-query';
import type { SignatureListSource } from './signature-stage-model';

/** The signatures waiting for the user; with `everyone`, whoever leads the unit gets those of every signer (REI-896). Read again whenever `stamp` changes, which is how the notice shows up. */
export function useSignatures(base: string, stamp: unknown, everyone = false) {
  const signatures = useQuery(lawQuery<SignatureListSource[]>(`${base}/signatures${everyone ? '?all=true' : ''}`));
  useRefetchWhenChanged(stamp, signatures.refetch);
  // What was read before is kept through a passing failure, never after access is refused.
  const refused = signatures.error instanceof LawApiError && signatures.error.status === 403;
  return { items: refused ? null : signatures.data ?? null, failed: signatures.isError, reload: () => void signatures.refetch() };
}
