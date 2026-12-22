import type { CSSProperties } from 'react';

/** Larguras das linhas de texto simulado, em ordem fixa: o esqueleto não muda de forma entre renderizações. */
const LINE_WIDTHS = [92, 74, 86, 62, 80, 68] as const;

export type SkeletonVariant = 'lines' | 'list' | 'cards' | 'kpis' | 'dashboard' | 'page';

export interface LoadingStateProps {
  /** O que está carregando, lido pelo leitor de tela: "Carregando tarefas…". */
  label: string;
  /** Forma da tela que vai aparecer: linhas de texto, lista, cartões, indicadores ou painel (indicadores e cartões). */
  variant?: SkeletonVariant;
  /** Quantas linhas, itens ou cartões desenhar. Cada forma tem um padrão próprio. */
  count?: number;
  className?: string;
}

const DEFAULT_COUNT: Record<SkeletonVariant, number> = { lines: 3, list: 6, cards: 3, kpis: 4, dashboard: 3, page: 3 };

/** Um bloco cinza com brilho. Decorativo: quem anuncia o carregamento é o `LoadingState` em volta. */
export function Skeleton({ width, height, radius, className }: { width?: number | string; height?: number | string; radius?: number | string; className?: string }) {
  const style: CSSProperties = {};
  if (width !== undefined) style.width = typeof width === 'number' ? `${width}%` : width;
  if (height !== undefined) style.height = height;
  if (radius !== undefined) style.borderRadius = radius;
  return <span className={['law-skeleton__bone', className].filter(Boolean).join(' ')} style={style} aria-hidden="true" />;
}

export function SkeletonLines({ count = 3 }: { count?: number }) {
  return (
    <span className="law-skeleton__lines" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <Skeleton key={index} width={LINE_WIDTHS[index % LINE_WIDTHS.length]} />)}
    </span>
  );
}

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

function ListShape({ count }: { count: number }) {
  return (
    <span className="law-skeleton__list law-glass" aria-hidden="true">
      {range(count).map((index) => (
        <span key={index} className="law-skeleton__row">
          <Skeleton className="law-skeleton__mark" />
          <Skeleton width={LINE_WIDTHS[index % LINE_WIDTHS.length] / 2 + 20} />
          <Skeleton className="law-skeleton__tag" />
        </span>
      ))}
    </span>
  );
}

function CardsShape({ count }: { count: number }) {
  return (
    <span className="law-skeleton__cards" aria-hidden="true">
      {range(count).map((index) => (
        <span key={index} className="law-skeleton__card law-glass">
          <Skeleton className="law-skeleton__title" width={48} />
          <SkeletonLines count={3} />
        </span>
      ))}
    </span>
  );
}

function KpisShape({ count }: { count: number }) {
  return (
    <span className="law-skeleton__kpis" aria-hidden="true">
      {range(count).map((index) => (
        <span key={index} className="law-skeleton__kpi law-glass">
          <Skeleton width={58} />
          <Skeleton className="law-skeleton__number" />
          <Skeleton width={44} />
        </span>
      ))}
    </span>
  );
}

function Shape({ variant, count }: { variant: SkeletonVariant; count: number }) {
  switch (variant) {
    case 'lines': return <SkeletonLines count={count} />;
    case 'list': return <ListShape count={count} />;
    case 'cards': return <CardsShape count={count} />;
    case 'kpis': return <KpisShape count={count} />;
    case 'dashboard': return <><KpisShape count={4} /><CardsShape count={count} /></>;
    case 'page': return <><Skeleton className="law-skeleton__heading" width={36} /><CardsShape count={count} /></>;
  }
}

/**
 * Estado de carregamento com o desenho da tela que vai chegar. A região é `role="status"` e diz em texto o
 * que está carregando; os blocos são decorativos e ficam fora da árvore de acessibilidade. Não depende do
 * cliente: serve também nos `loading.tsx` de servidor.
 */
export function LoadingState({ label, variant = 'lines', count, className }: LoadingStateProps) {
  return (
    <div className={['law-skeleton', `law-skeleton--${variant}`, className].filter(Boolean).join(' ')} role="status">
      <span className="visually-hidden">{label}</span>
      <Shape variant={variant} count={count ?? DEFAULT_COUNT[variant]} />
    </div>
  );
}
