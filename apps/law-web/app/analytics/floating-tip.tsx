'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type TipRect = { top: number; bottom: number; left: number; right: number };

/**
 * Tooltip de gráfico levado para o fim do body e posicionado sobre o ponto ou a coluna medida,
 * para não ser cortado pela borda do card nem gerar rolagem horizontal. `measure` lê a posição atual
 * do alvo; o tooltip acompanha o alvo ao rolar ou redimensionar, sem fechar.
 */
export function FloatingTip({ measure, width, children }: { measure: () => TipRect | null; width: number; children: ReactNode }) {
  const tip = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const position = () => {
      const target = measure();
      if (!target) return;
      const height = tip.current?.getBoundingClientRect().height ?? 96;
      const centre = target.left + (target.right - target.left) / 2;
      const left = Math.max(8, Math.min(centre - width / 2, window.innerWidth - width - 8));
      const above = target.top - height - 8;
      setPlace({ top: above >= 8 ? above : target.bottom + 8, left });
    };
    position();
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [measure, width]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div ref={tip} className="analytics__tooltip analytics__tooltip--floating" role="tooltip"
      style={{ top: place?.top ?? -9999, left: place?.left ?? -9999, width }}>
      {children}
    </div>,
    document.body,
  );
}
