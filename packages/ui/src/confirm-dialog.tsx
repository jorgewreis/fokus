'use client';

import { AnimatePresence } from 'motion/react';
import { createContext, useCallback, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';
import { Dialog } from './dialog';

export type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Destructive choices paint the confirm button in the delete colors. */
  tone?: 'danger' | 'default';
};
export type AskConfirm = (options: ConfirmOptions) => Promise<boolean>;

// Outside the provider (isolated component tests) the browser's own confirm still answers.
const ConfirmContext = createContext<AskConfirm>((options) => Promise.resolve(globalThis.confirm(`${options.title}\n\n${options.message}`)));

/** Pergunta de confirmação da aplicação (Etapa 4e), no lugar do `confirm()` nativo. Devolve a resposta como promessa. */
export function useConfirm(): AskConfirm {
  return useContext(ConfirmContext);
}

type Pending = ConfirmOptions & { id: number; answer: (value: boolean) => void };

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  const next = useRef(0);

  const ask = useCallback<AskConfirm>((options) => new Promise<boolean>((resolve) => {
    // A second question replaces the first, which counts as declined.
    current.current?.answer(false);
    const entry: Pending = { ...options, id: ++next.current, answer: resolve };
    current.current = entry;
    setPending(entry);
  }), []);

  const settle = useCallback((value: boolean) => {
    const entry = current.current;
    if (!entry) return;
    current.current = null;
    setPending(null);
    entry.answer(value);
  }, []);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <AnimatePresence>
        {pending && <ConfirmDialog key={pending.id} {...pending} onAnswer={settle} />}
      </AnimatePresence>
    </ConfirmContext.Provider>
  );
}

function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancelar', tone = 'default', onAnswer }: ConfirmOptions & { onAnswer: (value: boolean) => void }) {
  const id = useId();
  return (
    // A <dialog> of its own: opened with showModal it stacks above the panel that asked, in the top layer.
    <Dialog placement="center" role="alertdialog" className="confirm-dialog law-panel" aria-labelledby={`${id}-title`} aria-describedby={`${id}-message`}
      onDismiss={() => onAnswer(false)}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p id={`${id}-message`}>{message}</p>
      <div className="confirm-dialog__actions">
        {/* The safe answer takes the focus, so Enter right away keeps what the user has. */}
        <Button action="cancel" autoFocus onClick={() => onAnswer(false)}>{cancelLabel}</Button>
        <Button action={tone === 'danger' ? 'delete-final' : 'confirm'} onClick={() => onAnswer(true)}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}
