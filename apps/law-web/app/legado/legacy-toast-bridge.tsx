'use client';

import { useEffect } from 'react';
import { legacyOrigin, readLegacyMessage } from '../legacy';
import { useToast } from '../toaster';

/** Mostra no Fokus os avisos que as telas do site da Vara mandam à janela de cima (APP_TOAST), na fila de avisos. */
export function LegacyToastBridge() {
  const toast = useToast();
  useEffect(() => {
    if (!legacyOrigin) return undefined;
    const onMessage = (event: MessageEvent) => {
      const next = readLegacyMessage(legacyOrigin, event);
      if (next) toast({ message: next.message, tone: next.kind === 'error' ? 'alert' : 'status' });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [toast]);
  return null;
}
