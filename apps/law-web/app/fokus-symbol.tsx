import type { CSSProperties } from 'react';
import './fokus-symbol.css';

/**
 * Símbolo oficial do Fokus (REI-890), em metal ametista; com o mouse em cima, vira a aurora (Jorge, 24/12/2026).
 * As imagens de public/ saem de fokus-law-symbol.png, o original. Decorativo ao lado do nome; sozinho, use alt="Fokus".
 */
export function FokusSymbol({ height, alt = '' }: { height: number; alt?: '' | 'Fokus' }) {
  return <span className="fokus-symbol" style={{ '--symbol-h': `${height}px` } as CSSProperties} {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })} />;
}
