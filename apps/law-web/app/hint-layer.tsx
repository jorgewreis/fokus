'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { showsHints } from './hint-input';
import './hint-layer.css';

type Shown = { text: string; top: number; bottom: number; left: number; right: number; beside?: number };

const WIDTH = 240;

/**
 * Dica de ferramenta única da aplicação, no lugar do `title` nativo do navegador.
 * Qualquer elemento com `data-tip="texto"` mostra a dica ao passar o mouse ou receber foco; a dica fica num portal,
 * acompanha o elemento ao rolar e fecha com Escape. O texto também vai em `aria-description` do elemento
 * (use a propriedade `tip` de `tipProps`) para continuar disponível a leitores de tela.
 * Dentro de `data-tip-beside` (o menu lateral), a dica abre à direita desse contêiner, para não cobrir os itens vizinhos.
 */
export function HintLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const target = useRef<Element | null>(null);

  useEffect(() => {
    // No toque não há o que apontar: a janela que abre leva o foco ao primeiro botão, e a dica dele cobria o conteúdo.
    let hints = showsHints(null, !window.matchMedia('(hover: none)').matches);
    const input = (event: Event) => { hints = showsHints(event, hints); };
    const show = (element: Element | null) => {
      if (!element || !hints) return;
      const text = element.getAttribute('data-tip');
      if (!text) return;
      target.current = element;
      const rect = element.getBoundingClientRect();
      const beside = element.closest('[data-tip-beside]')?.getBoundingClientRect().right;
      setPlace(null);
      setShown({ text, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, beside });
    };
    const hide = () => { target.current = null; setShown(null); setPlace(null); };
    const over = (event: Event) => show((event.target as Element | null)?.closest?.('[data-tip]') ?? null);
    const out = (event: Event) => {
      const next = (event as MouseEvent).relatedTarget as Element | null;
      if (next && target.current && target.current.contains(next)) return;
      hide();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    const move = () => {
      const element = target.current;
      if (!element || !element.isConnected) return hide();
      const rect = element.getBoundingClientRect();
      setShown((current) => current && { ...current, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
      return undefined;
    };
    document.addEventListener('pointerdown', input, true);
    document.addEventListener('pointermove', input, true);
    document.addEventListener('keydown', input, true);
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    // Depois do foco que o próprio clique dá: quem acionou o controle já não precisa da dica.
    document.addEventListener('click', hide);
    document.addEventListener('focusin', over);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', move, true);
    window.addEventListener('resize', move);
    return () => {
      document.removeEventListener('pointerdown', input, true);
      document.removeEventListener('pointermove', input, true);
      document.removeEventListener('keydown', input, true);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mouseout', out);
      document.removeEventListener('click', hide);
      document.removeEventListener('focusin', over);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', move, true);
      window.removeEventListener('resize', move);
    };
  }, []);

  useEffect(() => {
    if (!shown || !tip.current) return;
    const height = tip.current.getBoundingClientRect().height;
    if (shown.beside !== undefined && shown.beside + 12 + WIDTH < window.innerWidth) {
      setPlace({ top: (shown.top + shown.bottom - height) / 2, left: shown.beside + 12 });
      return;
    }
    const centre = shown.left + (shown.right - shown.left) / 2;
    const left = Math.max(8, Math.min(centre - WIDTH / 2, window.innerWidth - WIDTH - 8));
    const above = shown.top - height - 8;
    setPlace({ top: above >= 8 ? above : shown.bottom + 8, left });
  }, [shown]);

  if (!shown) return null;
  return createPortal(
    <div ref={tip} className="hint-tip" role="tooltip" style={{ top: place?.top ?? -9999, left: place?.left ?? -9999, ...(shown.beside === undefined ? { width: WIDTH } : { maxWidth: WIDTH }) }}>{shown.text}</div>,
    document.body,
  );
}

/** Props de um elemento com dica: o texto aparece na dica e também como descrição acessível. */
export function tipProps(text: string | undefined): { 'data-tip'?: string; 'aria-description'?: string } {
  return text ? { 'data-tip': text, 'aria-description': text } : {};
}
