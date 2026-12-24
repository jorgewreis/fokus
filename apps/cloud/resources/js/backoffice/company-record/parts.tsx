import type { ReactNode } from 'react';
import { readable } from './format';
import type { Tone } from './types';

export function Status({ value, labels }: { value: string; labels: Record<string, readonly [string, Tone]> }) {
    const [text, tone] = labels[value] ?? [readable(value), 'secondary'];
    return <span className={`fs-badge fs-badge-soft-${tone} backoffice-status`} data-tone={tone}>{text}</span>;
}

export function Panel({ id, title, subtitle, action, children }: { id: string; title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="backoffice-list-panel" aria-labelledby={id}>
            <div className="backoffice-list-panel__head">
                <div>
                    <h2 className="backoffice-list-panel__title" id={id} tabIndex={-1}>{title}</h2>
                    {subtitle && <p className="backoffice-list-panel__subtitle">{subtitle}</p>}
                </div>
                {action}
            </div>
            {children}
        </section>
    );
}

export function Metric({ label, value, note }: { label: string; value: string; note: string }) {
    return (
        <div className="company-record-metric">
            <dt>{label}</dt>
            <dd><strong>{value}</strong><span>{note}</span></dd>
        </div>
    );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="company-record-empty">{children}</p>;
