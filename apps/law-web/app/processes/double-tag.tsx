import type { ReactNode } from 'react';
import { tipProps } from '../hint-layer';
import './double-tag.css';

/** Tom do alerta: sem pressa, atenção, além do limite e o mais grave, que ganha o fundo cheio. */
export type DoubleTagTone = 'calm' | 'warn' | 'late' | 'critical';

/** Etiqueta dos alertas do processo: `fact` diz o que aconteceu; `mark`, quando houver, o que isso significa ou quanto falta. */
export function DoubleTag({ tone, fact, mark, tip }: { tone: DoubleTagTone; fact: ReactNode; mark: string | null; tip?: string }) {
  return <span className="double-tag" data-tone={tone} {...tipProps(tip)}><span>{fact}</span>{mark && <>{' '}<span>{mark}</span></>}</span>;
}
