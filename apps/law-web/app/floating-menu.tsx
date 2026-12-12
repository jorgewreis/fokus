'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './floating-menu.css';

type Anchor = { top: number; bottom: number; left: number; right: number };
type Placement = { top: number; left: number };

type FloatingMenuProps = {
  /** Texto acessível do botão de disparo. */
  label: string;
  triggerClassName: string;
  triggerContent: ReactNode;
  menuClassName: string;
  /** `menu` para listas de ações; `dialog` para painéis com campos. */
  menuRole?: 'menu' | 'dialog';
  menuWidth?: number;
  /** Nome acessível do painel, quando ele é uma lista de ações. */
  panelLabel?: string;
  /** Conteúdo do menu. Recebe `close` para fechar após uma ação. */
  children: ReactNode | ((api: { close: () => void }) => ReactNode);
};

/**
 * Menu flutuante para botões "⋯" e similares. O painel é levado para o fim do body (ou do <dialog> modal que contém o botão, que ficaria por cima dele) e posicionado
 * com `position: fixed` sobre o botão, para não ser cortado por cards ou tabelas com overflow ou contain.
 * Fecha com Escape ou clique fora, e acompanha o botão ao rolar ou redimensionar; o foco volta ao botão no Escape.
 */
export function FloatingMenu({ label, triggerClassName, triggerContent, menuClassName, menuRole = 'menu', menuWidth = 200, panelLabel, children }: FloatingMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Espelho em estado do botão: o foco devolvido ao ativar um item lê o elemento sem tocar em ref durante a renderização.
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);
  const attachTrigger = useCallback((node: HTMLButtonElement | null) => { trigger.current = node; setTriggerEl(node); }, []);
  const panel = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const [host, setHost] = useState<Element | null>(null);
  const open = anchor !== null;

  const close = useCallback(() => {
    setAnchor(null);
    setPlace(null);
    setHost(null);
  }, []);

  // Posiciona com a altura real do painel: abre para cima quando não cabe embaixo.
  useLayoutEffect(() => {
    if (!anchor || !panel.current) return;
    const height = panel.current.getBoundingClientRect().height;
    const left = Math.max(8, Math.min(anchor.right - menuWidth, window.innerWidth - menuWidth - 8));
    const below = anchor.bottom + 4;
    const flipUp = below + height > window.innerHeight - 8;
    setPlace({ top: flipUp ? Math.max(8, anchor.top - height - 4) : below, left });
  }, [anchor, menuWidth]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      trigger.current?.focus();
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && (trigger.current?.contains(target) || panel.current?.contains(target))) return;
      close();
    };
    // Rolagem ou redimensionamento reposicionam o painel sobre o botão, sem fechá-lo.
    const onMove = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (rect) setAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, close]);

  function toggle() {
    if (open) return close();
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return undefined;
    setHost(trigger.current?.closest('dialog') ?? document.body);
    setAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
    return undefined;
  }

  // Ao ativar um item o painel some e levaria o foco junto: ele volta ao botão do menu (padrão WAI-ARIA), de onde
  // uma janela aberta pelo item o devolve ao fechar. Se o item abrir algo com autoFocus, isso ainda prevalece.
  const closeFromItem = useCallback(() => {
    close();
    triggerEl?.focus();
  }, [close, triggerEl]);
  const content = typeof children === 'function' ? children({ close: closeFromItem }) : children;

  return (
    <>
      <button ref={attachTrigger} type="button" className={triggerClassName} aria-label={label} aria-haspopup={menuRole} aria-expanded={open} onClick={toggle}>
        {triggerContent}
      </button>
      {open && host && createPortal(
        <div ref={panel} className={`${menuClassName} floating-menu`} role={menuRole} aria-label={panelLabel}
          style={place ? { top: place.top, left: place.left, width: menuWidth } : { top: -9999, left: -9999, width: menuWidth }}>
          {content}
        </div>,
        host,
      )}
    </>
  );
}
