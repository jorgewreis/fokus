'use client';

import { useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createDialogStack, tabTarget } from './dialog-focus';

const stack = createDialogStack();

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function focusablesIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((element) => element.getClientRects().length > 0 && element.getAttribute('aria-hidden') !== 'true');
}

/**
 * Comportamento de janela modal (REI-770): leva o foco para dentro ao abrir, fecha com Escape, prende o Tab
 * dentro da janela e devolve o foco ao elemento que a abriu quando ela sai da tela. O hook vale enquanto o
 * componente que o usa está montado; com uma janela sobre a outra, só a de cima reage.
 *
 * Efeitos de layout, não passivos: numa transição de visão (Etapa 4b) o React só roda os efeitos passivos quando a
 * animação termina, e a janela ficaria esse tempo sem foco e sem ouvir o Escape.
 */
export function useModalDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const ref = useRef<T | null>(null);
  const closeRef = useRef(onClose);
  // Atualizado depois de cada renderização (não durante): o listener sempre chama o onClose mais recente.
  useLayoutEffect(() => { closeRef.current = onClose; });
  // Lido na renderização, antes de o autoFocus da janela mover o foco: é o gatilho que a abriu.
  const [trigger] = useState<HTMLElement | null>(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null));

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const id = Symbol('dialog');
    stack.push(id);
    if (!dialog.contains(document.activeElement)) (focusablesIn(dialog)[0] ?? dialog).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (!stack.isTop(id) || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
      } else if (event.key === 'Tab') {
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const target = tabTarget(focusablesIn(dialog), active, dialog, event.shiftKey);
        if (target) { event.preventDefault(); target.focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      stack.remove(id);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [trigger]);

  return { ref: ref as RefObject<T | null>, role: 'dialog' as const, 'aria-modal': true as const, tabIndex: -1 };
}

type DialogTag = 'div' | 'section' | 'aside';
export type ModalDialogProps = Omit<HTMLAttributes<HTMLElement>, 'role' | 'onKeyDown'> & {
  onClose: () => void;
  as?: DialogTag;
  /** Se informado, a janela vem dentro de um fundo que fecha ao ser clicado. */
  backdropClassName?: string;
  children: ReactNode;
};

/** Janela modal pronta: o fundo (opcional) e a caixa com role, aria-modal, foco e Escape. */
export function ModalDialog({ onClose, as: Tag = 'div', backdropClassName, children, ...rest }: ModalDialogProps) {
  const { ref, ...dialogProps } = useModalDialog<HTMLElement>(onClose);
  const box = <Tag {...rest} {...dialogProps} ref={ref as RefObject<HTMLDivElement>}>{children}</Tag>;
  if (backdropClassName === undefined) return box;
  return <div className={backdropClassName} role="presentation"
    onMouseDown={(event: MouseEvent<HTMLDivElement>) => { if (event.target === event.currentTarget) onClose(); }}>{box}</div>;
}
