import type { ReactNode } from 'react';

export interface PageShellProps {
  children: ReactNode;
  className?: string;
}

export function PageShell({ children, className }: PageShellProps) {
  return <div className={['page-shell__content', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function PageHeading({ eyebrow, title, description, actions }: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-heading__description">{description}</p>}
      </div>
      {actions && <div className="page-heading__actions">{actions}</div>}
    </header>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  // role=status announces the empty/no-results copy the same way loading notices do.
  return (
    <section className="empty-state fs-card" role="status" aria-label={title}>
      <div className="empty-state__icon" aria-hidden="true">○</div>
      <h2>{title}</h2>
      <div className="empty-state__description">{children}</div>
      {action && <div className="empty-state__action">{action}</div>}
    </section>
  );
}

export function WorkStatusBadge({ name, category }: { name: string; category: 'open' | 'active' | 'completed' | 'cancelled' }) {
  const appearance = category === 'active' ? ' fs-badge-primary'
    : category === 'open' ? '' : ' fs-badge-success';
  return <span className={`fs-badge${appearance}`}>{name}</span>;
}

const confidentialityNames = ['Público', 'Reservado', 'Restrito', 'Sigiloso', 'Sigilo elevado', 'Sigilo máximo'] as const;

/** `compact` shows only the padlock, named for screen readers and on hover. */
export function ConfidentialityBadge({ level, compact }: { level: 0 | 1 | 2 | 3 | 4 | 5; compact?: boolean }) {
  if (compact) {
    const label = 'Processo sigiloso';
    return (
      <span className="confidentiality-lock" role="img" aria-label={label} title={label}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </span>
    );
  }
  return (
    <span className="confidentiality-badge" aria-label={`Grau de sigilo ${level}: ${confidentialityNames[level]}`}>
      <span aria-hidden="true">▣</span> Sigilo {level} · {confidentialityNames[level]}
    </span>
  );
}
