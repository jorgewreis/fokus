'use client';

import { useEffect, useState } from 'react';
import { legacyOrigin, readLegacyMessage, type LegacyToast } from '../legacy';

const VISIBLE_MS = 5000;

/** Mostra no Fokus os avisos que as telas do site da Vara mandam à janela de cima (APP_TOAST). */
export function LegacyToastBridge() {
  const [toast, setToast] = useState<(LegacyToast & { id: number }) | null>(null);
  useEffect(() => {
    if (!legacyOrigin) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMessage = (event: MessageEvent) => {
      const next = readLegacyMessage(legacyOrigin, event);
      if (!next) return;
      setToast({ ...next, id: Date.now() });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), VISIBLE_MS);
    };
    window.addEventListener('message', onMessage);
    return () => { window.removeEventListener('message', onMessage); clearTimeout(timer); };
  }, []);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`legacy-toast legacy-toast--${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      {toast.message}
      <button type="button" aria-label="Fechar aviso" onClick={() => setToast(null)}>×</button>
    </div>
  );
}
