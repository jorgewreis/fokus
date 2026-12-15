import { KpiNumber } from '@fokus/ui';
import type { CSSProperties } from 'react';
import './chart-basics.css';

// Ajudantes de gráfico que outras telas usam sem desenhar gráfico. Ficam fora de charts.tsx para que importá-los não
// carregue o CSS dos gráficos (REI-777).

/** Atraso escalonado da entrada: o CSS lê `--i` e multiplica por `--law-motion-stagger`. */
export const stagger = (index: number): CSSProperties => ({ '--i': index } as CSSProperties);
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Número animado do módulo (NumberFlow via @fokus/ui), com o valor real em texto acessível. */
export function Count({ value }: { value: number }) {
  return <KpiNumber value={value} className="analytics__count" />;
}
