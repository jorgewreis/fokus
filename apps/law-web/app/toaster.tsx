'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export type ToastInput = {
  message: string;
  /** `alert` interrupts the screen reader; `status` (default) waits for a pause. */
  tone?: 'status' | 'alert';
  /** A single follow-up, such as undoing what was just done. Running it closes the notice. */
  action?: { label: string; run: () => void };
};
type Toast = ToastInput & { id: number };
type ShowToast = (toast: ToastInput) => void;

// Outside the provider (isolated component tests) notices are dropped: the screen still works without them.
const ToastContext = createContext<ShowToast>(() => {});

/** Avisos curtos depois de uma ação (Etapa 4e): `toast({ message, action })`. */
export function useToast(): ShowToast {
  return useContext(ToastContext);
}

/** How many notices show at once; the others wait their turn. */
export const VISIBLE_TOASTS = 3;
/** A notice with a follow-up stays longer, to give time to reach it. Hovering or focusing it holds it. */
export const TOAST_MS = { plain: 6000, action: 10000 } as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback<ShowToast>((toast) => {
    setToasts((list) => [...list, { ...toast, id: ++next.current }]);
  }, []);
  const close = useCallback((id: number) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);
  const visible = toasts.slice(0, VISIBLE_TOASTS);
  const byTone = (tone: 'status' | 'alert') => visible.filter((toast) => (toast.tone ?? 'status') === tone);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Both live regions exist from the start: a region that appears together with its text is often not read. */}
      {/* Not a labelled region: "Avisos" already names the notifications inbox, and the two lists speak for themselves. */}
      <div className="law-toaster">
        {(['alert', 'status'] as const).map((tone) => (
          <div key={tone} className="law-toaster__list" role={tone} aria-live={tone === 'alert' ? 'assertive' : 'polite'}>
            <AnimatePresence initial={false} mode="popLayout">
              {byTone(tone).map((toast) => <ToastItem key={toast.id} toast={toast} onClose={() => close(toast.id)} />)}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  const duration = toast.action ? TOAST_MS.action : TOAST_MS.plain;
  // Time left is kept across holds, so hovering does not restart the count. A layout effect, not a passive one: during
  // a view transition React holds passive effects until the animation ends, and the count would start late (Etapa 4b).
  const left = useRef<number>(duration);
  useLayoutEffect(() => {
    if (held) return undefined;
    const started = Date.now();
    const timer = setTimeout(() => closeRef.current(), left.current);
    return () => { clearTimeout(timer); left.current = Math.max(0, left.current - (Date.now() - started)); };
  }, [held]);
  const alert = toast.tone === 'alert';

  return (
    <m.div
      layout="position"
      className={`law-toast${alert ? ' law-toast--alert' : ''}`}
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: [0.2, 0, 0, 1] } }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false); }}
    >
      <p className="law-toast__message">{toast.message}</p>
      {toast.action && (
        <button type="button" className="law-toast__action" onClick={() => { toast.action?.run(); onClose(); }}>{toast.action.label}</button>
      )}
      <button type="button" className="law-toast__close" aria-label="Fechar aviso" onClick={onClose}>×</button>
    </m.div>
  );
}

