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
  return (
    <section className="empty-state fs-card" aria-label={title}>
      <div className="empty-state__icon" aria-hidden="true">○</div>
      <h2>{title}</h2>
      <div className="empty-state__description">{children}</div>
      {action && <div className="empty-state__action">{action}</div>}
    </section>
  );
}

export function WorkStatusBadge({ status }: { status: 'Aguardando confirmação' | 'Em andamento' | 'Concluída' }) {
  const appearance = status === 'Aguardando confirmação' ? 'fs-badge-warning'
    : status === 'Concluída' ? 'fs-badge-success' : 'fs-badge-primary';
  return <span className={`fs-badge ${appearance}`}>{status}</span>;
}

export function ConfidentialityBadge({ level }: { level: 0 | 1 | 2 | 3 | 4 | 5 }) {
  const names = ['Público', 'Reservado', 'Restrito', 'Sigiloso', 'Sigilo elevado', 'Sigilo máximo'] as const;
  return (
    <span className="confidentiality-badge" aria-label={`Grau de sigilo ${level}: ${names[level]}`}>
      <span aria-hidden="true">▣</span> Sigilo {level} · {names[level]}
    </span>
  );
}
