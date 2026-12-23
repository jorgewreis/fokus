import { confidentialityLabel, type WorkItemConfidentialityLevel } from '@fokus/contracts';
import type { ReactNode } from 'react';
import { EmptyIllustration, type EmptyIllustrationKind } from './illustrations';

export { Button, Checkbox, buttonClassName, BUTTON_GROUPS, type ButtonAction, type ButtonProps, type CheckboxProps } from './button';
export { Card, Spinner, StateCard, type CardProps, type StateCardProps, type StateCardTone } from './card';
export { fieldErrors } from './field';
export { Field, type FieldControlProps, type FieldProps } from './field-control';
export { DataTable, type DataColumn, type DataTableProps } from './data-table';
export { Dialog, type DialogPlacement, type DialogProps } from './dialog';
export { ConfirmProvider, useConfirm, type AskConfirm, type ConfirmOptions } from './confirm-dialog';
export { TOAST_MS, ToastProvider, VISIBLE_TOASTS, useToast, type ToastInput } from './toaster';
export { EmptyIllustration, type EmptyIllustrationKind } from './illustrations';
export { LoadingState, Skeleton, SkeletonLines, type LoadingStateProps, type SkeletonVariant } from './skeleton';
import { Icon } from './icons';
export { Icon, iconNames, type IconName, type IconTone } from './icons';
export { KpiChange, KpiNumber, KpiTile, Sparkline, kpiChangeText, kpiChangeTone, smoothPath, sparklineArea, sparklinePath, type KpiChangeTone, type KpiChangeValue, type KpiTileProps } from './kpi';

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

/** `illustration` escolhe o desenho pelo tipo de vazio; sem ele, os cartões genéricos. */
export function EmptyState({ title, children, action, illustration = 'cards' }: { title: string; children: ReactNode; action?: ReactNode; illustration?: EmptyIllustrationKind }) {
  // role=status announces the empty/no-results copy the same way loading notices do.
  return (
    <section className="fs-empty-state fs-card" role="status" aria-label={title}>
      <div className="fs-empty-state-art"><EmptyIllustration kind={illustration} /></div>
      <h2 className="fs-empty-state-title">{title}</h2>
      <div className="fs-empty-state-text">{children}</div>
      {action && <div className="fs-empty-state-action">{action}</div>}
    </section>
  );
}

export function WorkStatusBadge({ name, category }: { name: string; category: 'open' | 'active' | 'completed' | 'cancelled' }) {
  const appearance = category === 'active' ? ' fs-badge-primary'
    : category === 'open' ? '' : ' fs-badge-success';
  return <span className={`fs-badge${appearance}`}>{name}</span>;
}

/** `compact` shows only the padlock, named for screen readers and on hover. Rótulos = LAW_CONFIDENTIALITY_LABELS (REI-855). */
export function ConfidentialityBadge({ level, compact }: { level: WorkItemConfidentialityLevel; compact?: boolean }) {
  const name = confidentialityLabel(level);
  if (compact) {
    const label = `Sigilo ${level} · ${name}`;
    return (
      <span className="confidentiality-lock" role="img" aria-label={label} data-tip={label}>
        <Icon name="lock" tone="warning" size={12} className="confidentiality-lock__icon" />
      </span>
    );
  }
  return (
    <span className="confidentiality-badge" aria-label={`Grau de sigilo ${level}: ${name}`}>
      <span aria-hidden="true">▣</span> Sigilo {level} · {name}
    </span>
  );
}
