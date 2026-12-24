import type { MouseEvent, ReactNode } from 'react';
import type { PageContext } from '../page-context';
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

/** Clique com tecla modificadora ou outro botão continua abrindo o endereço, como em qualquer link. */
export const plainClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export function PageLink({ context, page, href, search = '', className, children }: { context: PageContext; page: string; href: string; search?: string; className?: string; children: ReactNode }) {
    const go = (event: MouseEvent) => {
        if (!plainClick(event)) return;
        event.preventDefault();
        void context.router.navigate(page, { search });
    };
    return <a className={className} href={`${href}${search}`} onClick={go}>{children}</a>;
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
    return (
        <div className="company-record-failure">
            <div className="fs-alert fs-alert-danger" role="alert"><p>{message}</p></div>
            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onRetry}>Tentar novamente</button>
        </div>
    );
}
