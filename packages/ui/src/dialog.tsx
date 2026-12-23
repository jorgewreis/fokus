'use client';

import { useIsPresent } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode, type Ref } from 'react';
import { focusablesIn, tabTarget } from './dialog-focus';

const placements = {
  // Lateral: entra e sai pela direita.
  side: {
    initial: { x: '100%' },
    animate: { x: 0, transition: { duration: 0.22, ease: [0.2, 0, 0, 1] } },
    exit: { x: '100%', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } },
  },
  // Centralizada (diálogos curtos): surge e some no lugar.
  center: {
    initial: { opacity: 0, y: 8, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: [0.2, 0, 0, 1] } },
    exit: { opacity: 0, y: 4, scale: 0.98, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } },
  },
  // Painel do celular: sobe da base da tela e desce ao sair.
  bottom: {
    initial: { y: '100%' },
    animate: { y: 0, transition: { duration: 0.22, ease: [0.2, 0, 0, 1] } },
    exit: { y: '100%', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } },
  },
  // Sem movimento próprio: quem anima é o CSS ou um <ViewTransition> em volta (o card do processo).
  none: { initial: undefined, animate: undefined, exit: undefined },
} as const;

export type DialogPlacement = keyof typeof placements;

export type DialogProps = Omit<ComponentProps<typeof m.dialog>, 'onCancel' | 'onClose' | 'initial' | 'animate' | 'exit' | 'ref'> & {
  placement?: DialogPlacement;
  /**
   * Modal (padrão): `showModal`, a página atrás fica inerte e o Tab não sai da janela. Não modal: `show`, a página
   * continua clicável com o mouse (o card do processo, que troca de processo com um clique na lista); o foco entra no
   * card e o Escape fecha. Somente o modal mantém o Tab dentro da janela.
   */
  modal?: boolean;
  /** Um clique no fundo (fora da caixa) pede para fechar, como o Escape. Só vale para janela modal. */
  dismissOnBackdrop?: boolean;
  /** Escape asks to close. The parent closes by no longer rendering the dialog (inside an AnimatePresence). */
  onDismiss: () => void;
  /** Whether Escape may close now: not while saving, nor when the user keeps unsaved edits. May ask first (a promise). */
  canDismiss?: () => boolean | Promise<boolean>;
  ref?: Ref<HTMLDialogElement>;
  children: ReactNode;
};

/**
 * A janela do Fokus (Etapa 3b): todo diálogo, painel lateral e confirmação é um `<dialog>` nativo, com entrada e saída
 * animadas (Etapa 4d). O pai a mostra dentro de um `AnimatePresence`; ao deixar de renderizá-la, ela sai animada e só
 * então deixa a página. O `<dialog>` modal dá de graça a camada de cima, a página inerte e o foco preso; o antigo
 * `ModalDialog` (uma `div` que imitava isso em JavaScript) saiu.
 *
 * - Abre com `showModal`/`show` num efeito de layout: numa troca de visão os efeitos passivos esperam a animação (Etapa 4b).
 * - O Escape não fecha o `<dialog>` direto: pede ao pai, para que a saída seja animada como pelo botão Fechar.
 * - Ao sair, fecha o `<dialog>` (o navegador devolve o foco a quem o abriu) e, se o foco ficou perdido no corpo da
 *   página, leva-o de volta ao gatilho.
 * - Durante a saída a janela continua aberta (~160 ms) e a Motion a marca como `inert`.
 */
export function Dialog({ placement = 'side', modal = true, dismissOnBackdrop = false, onDismiss, canDismiss, ref, onMouseDown, children, ...props }: DialogProps) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const present = useIsPresent();
  const presentRef = useRef(present);
  useLayoutEffect(() => { presentRef.current = present; });
  // Read during the first render, before the dialog takes the focus: it is the control that opened it.
  const [trigger] = useState<HTMLElement | null>(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const dismissRef = useRef({ onDismiss, canDismiss });
  useLayoutEffect(() => { dismissRef.current = { onDismiss, canDismiss }; });

  const requestDismiss = useCallback(() => {
    if (!presentRef.current) return;
    void Promise.resolve(dismissRef.current.canDismiss?.() ?? true).then((may) => {
      // The answer may come after the dialog already left (closed by other means while asking).
      if (may && presentRef.current) dismissRef.current.onDismiss();
    });
  }, []);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      if (modal) element.showModal();
      else element.show();
    }
    if (element && !modal && !element.contains(document.activeElement)) (focusablesIn(element)[0] ?? element).focus();
    // Só as teclas da própria janela (não as de outra aberta dentro dela, que cuida de si). O Tab circula dentro dela
    // também na modal: o `<dialog>` nativo deixa o foco sair da última posição para a barra do navegador (REI-770).
    // A não modal não recebe `cancel`: o Escape vem por aqui.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !element) return;
      if (!(event.target instanceof Element) || event.target.closest('dialog') !== element) return;
      if (event.key === 'Escape' && !modal) {
        event.preventDefault();
        requestDismiss();
      } else if (event.key === 'Tab' && modal) {
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const target = tabTarget(focusablesIn(element), active, element, event.shiftKey);
        if (target) { event.preventDefault(); target.focus(); }
      }
    };
    element?.addEventListener('keydown', onKeyDown);
    return () => {
      element?.removeEventListener('keydown', onKeyDown);
      if (element?.open) element.close();
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [trigger, modal, requestDismiss]);

  const motion = placements[placement];
  return (
    <m.dialog
      {...props}
      ref={(node: HTMLDialogElement | null) => {
        dialog.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      aria-modal={modal ? true : undefined}
      tabIndex={modal ? undefined : -1}
      data-leaving={present ? undefined : ''}
      initial={motion.initial}
      animate={motion.animate}
      exit={motion.exit}
      onMouseDown={(event: MouseEvent<HTMLDialogElement>) => {
        onMouseDown?.(event);
        // O fundo de uma janela modal é o próprio <dialog>: o clique cai nele, mas fora da caixa desenhada.
        if (!dismissOnBackdrop || !modal || event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        if (inside) return;
        // Sem o foco padrão do clique: ele cairia no corpo da página depois que a janela devolveu o foco ao gatilho.
        event.preventDefault();
        requestDismiss();
      }}
      // `cancel` e `close` não borbulham no DOM, mas o React os repassa pela árvore de componentes: o de uma janela aberta
      // dentro desta chegaria aqui e fecharia as duas. Só valem os da própria janela.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestDismiss();
      }}
      // Chrome closes a dialog without asking (no cancel event) when Escape is pressed again with no user activation
      // in between; the parent still has to know the dialog is gone.
      onClose={(event) => { if (event.target === event.currentTarget && present) dismissRef.current.onDismiss(); }}
    >
      {children}
    </m.dialog>
  );
}
