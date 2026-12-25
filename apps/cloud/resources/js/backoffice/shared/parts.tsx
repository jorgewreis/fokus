import type { MouseEvent, ReactNode } from 'react';
import type { PageContext } from '../page-context';
import { type Label, readable } from './format';

export function Status({ value, labels }: { value: string; labels: Record<string, Label> }) {
    const [text, tone] = labels[value] ?? [readable(value), 'secondary'];
    return <span className={`fs-badge fs-badge-soft-${tone} backoffice-status`} data-tone={tone}>{text}</span>;
}

/** Cabeçalho da página, com as ações à direita e as abas da área logo abaixo. */
export function AreaHeader({ context, area, title, description, children }: { context: PageContext; area: string; title: string; description: string; children?: ReactNode }) {
    return (
        <>
            <header className="fs-page-layout backoffice-list-header">
                <div className="fs-page-header-display">
                    <span>{area}</span>
                    <h1>{title}</h1>
                    <p>{description}</p>
                </div>
                {children && <div className="backoffice-list-actions">{children}</div>}
            </header>
            <div className="backoffice-area-tabs" dangerouslySetInnerHTML={{ __html: context.areaTabs }} />
        </>
    );
}

export interface Notice { tone: 'success' | 'danger'; text: string }

export const Alert = ({ tone, text }: Notice) => <div className={`fs-alert fs-alert-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}><p>{text}</p></div>;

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
        <div className="backoffice-metric">
            <dt>{label}</dt>
            <dd><strong>{value}</strong><span>{note}</span></dd>
        </div>
    );
}

/** Filtro que fica pressionado, com a contagem ao lado do nome. */
export function FilterButton({ label, total, pressed, onClick }: { label: string; total: number | null; pressed: boolean; onClick: () => void }) {
    return <button className="backoffice-filter" type="button" aria-pressed={pressed} onClick={onClick}>{label}{total !== null && <span>{total.toLocaleString('pt-BR')}</span>}</button>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="backoffice-list-note">{children}</p>;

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
        <div className="backoffice-list-failure">
            <div className="fs-alert fs-alert-danger" role="alert"><p>{message}</p></div>
            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onRetry}>Tentar novamente</button>
        </div>
    );
}
