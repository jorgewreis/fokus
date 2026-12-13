'use client';

import { useIsPresent } from 'motion/react';
import * as m from 'motion/react-m';
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react';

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
} as const;

type SidePanelProps = Omit<ComponentProps<typeof m.dialog>, 'onCancel' | 'onClose' | 'initial' | 'animate' | 'exit' | 'ref'> & {
  placement?: keyof typeof placements;
  /** Escape asks to close. The parent closes by no longer rendering the panel (inside an AnimatePresence). */
  onDismiss: () => void;
  /** Whether Escape may close now: not while saving, nor when the user keeps unsaved edits. May ask first (a promise). */
  canDismiss?: () => boolean | Promise<boolean>;
  ref?: Ref<HTMLDialogElement>;
  children: ReactNode;
};

/**
 * Painel modal com entrada e saída animadas (Etapa 4d). O pai o mostra dentro de um `AnimatePresence`; ao deixar de
 * renderizá-lo, o painel sai animado e só então deixa a página.
 *
 * - Abre com `showModal` num efeito de layout: numa troca de visão os efeitos passivos esperam a animação (Etapa 4b).
 * - O Escape não fecha o `<dialog>` direto: pede ao pai, para que a saída seja animada como pelo botão Fechar.
 * - Ao sair, fecha o `<dialog>` (o navegador devolve o foco a quem o abriu) e, se o foco ficou perdido no corpo da
 *   página, leva-o de volta ao gatilho. Antes, o botão Fechar desmontava o painel e o foco caía no corpo.
 * - Durante a saída o painel continua modal (~160 ms) e a Motion o marca como `inert`.
 */
export function SidePanel({ placement = 'side', onDismiss, canDismiss, ref, children, ...props }: SidePanelProps) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const present = useIsPresent();
  const presentRef = useRef(present);
  useLayoutEffect(() => { presentRef.current = present; });
  // Read during the first render, before the panel takes the focus: it is the control that opened the panel.
  const [trigger] = useState<HTMLElement | null>(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const dismissRef = useRef({ onDismiss, canDismiss });
  useLayoutEffect(() => { dismissRef.current = { onDismiss, canDismiss }; });

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => {
      if (element?.open) element.close();
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  const motion = placements[placement];
  return (
    <m.dialog
      {...props}
      ref={(node: HTMLDialogElement | null) => {
        dialog.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      data-leaving={present ? undefined : ''}
      initial={motion.initial}
      animate={motion.animate}
      exit={motion.exit}
      onCancel={(event) => {
        event.preventDefault();
        if (!present) return;
        void Promise.resolve(dismissRef.current.canDismiss?.() ?? true).then((may) => {
          // The answer may come after the panel already left (closed by other means while asking).
          if (may && presentRef.current) dismissRef.current.onDismiss();
        });
      }}
      // Chrome closes a dialog without asking (no cancel event) when Escape is pressed again with no user activation
      // in between; the parent still has to know the panel is gone.
      onClose={() => { if (present) dismissRef.current.onDismiss(); }}
    >
      {children}
    </m.dialog>
  );
}
