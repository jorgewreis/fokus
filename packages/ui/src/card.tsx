import type { HTMLAttributes, ReactNode } from 'react';

type CardTag = 'section' | 'div' | 'article' | 'main' | 'aside';

export type CardProps = HTMLAttributes<HTMLElement> & { as?: CardTag; children: ReactNode };

/** Cartão do Fokus Styles (`fs-card`): superfície com borda, raio e sombra do tema. */
export function Card({ as: Tag = 'section', className, children, ...rest }: CardProps) {
  return <Tag {...rest} className={['fs-card', className].filter(Boolean).join(' ')}>{children}</Tag>;
}

export type StateCardTone = 'status' | 'alert' | 'plain';

export type StateCardProps = {
  title: ReactNode;
  /**
   * `status` (padrão) para sem permissão, sem dados e carregando: o leitor de tela anuncia sem interromper. `alert` para
   * falha que pede ação (tentar de novo, entrar). `plain` para um estado que não precisa ser anunciado.
   */
  tone?: StateCardTone;
  /** Linha curta acima do título, em versalete (`eyebrow`). */
  eyebrow?: ReactNode;
  /** Liga o título ao cartão (`aria-labelledby`), para quem chega ao cartão pelo foco ou pela lista de regiões. */
  titleId?: string;
  as?: CardTag;
  className?: string;
  children?: ReactNode;
};

/**
 * Cartão de estado de uma tela (Etapa 3b): sem permissão, falha ao carregar, sessão ausente, nada encontrado. Junta o que
 * cada tela repetia à mão (`<section className="route-state fs-card" role=…><h2>…</h2>…</section>`).
 */
export function StateCard({ title, tone = 'status', eyebrow, titleId, as = 'section', className, children }: StateCardProps) {
  return (
    <Card as={as} className={['route-state law-glass', className].filter(Boolean).join(' ')} role={tone === 'plain' ? undefined : tone} aria-labelledby={titleId}>
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h2 id={titleId}>{title}</h2>
      {children}
    </Card>
  );
}

/** Indicador de atividade circular; decorativo (o texto ao lado diz o que está acontecendo). */
export function Spinner({ className }: { className?: string }) {
  return <span className={['law-spinner', className].filter(Boolean).join(' ')} aria-hidden="true" />;
}
