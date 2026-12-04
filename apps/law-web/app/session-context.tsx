'use client';

import { createContext, useContext } from 'react';
import type { LawAuthorizationView, LawSessionView } from '../lib/law-api';

export type LawSessionContextValue = {
  session: LawSessionView;
  /** Null when the identity has no profile in the unit. */
  authorization: LawAuthorizationView | null;
};

export const LawSessionContext = createContext<LawSessionContextValue | null>(null);

export function useLawSession(): LawSessionContextValue {
  const value = useContext(LawSessionContext);
  if (!value) throw new Error('useLawSession só pode ser usado dentro de uma sessão carregada.');
  return value;
}
