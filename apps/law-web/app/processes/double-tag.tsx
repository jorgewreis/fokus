import type { ReactNode } from 'react';
import { tipProps } from '../hint-layer';
import './double-tag.css';

/** Tom do alerta: sem pressa, atenção, além do limite e o mais grave, que ganha o fundo cheio. */
export type DoubleTagTone = 'calm' | 'warn' | 'late' | 'critical';

/** Etiqueta dupla dos alertas do processo: `fact` diz o que aconteceu; `mark`, o prazo a que se refere. */
export function DoubleTag({ tone, fact, mark, tip }: { tone: DoubleTagTone; fact: ReactNode; mark: string; tip?: string }) {
  return <span className="double-tag" data-tone={tone} {...tipProps(tip)}><span>{fact}</span>{' '}<span>{mark}</span></span>;
}
