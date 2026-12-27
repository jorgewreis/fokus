import { type FormEvent, type MouseEvent, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { type Label, readable } from './format';

export function Status({ value, labels }: { value: string; labels: Record<string, Label> }) {
    const [text, tone] = labels[value] ?? [readable(value), 'secondary'];
    return <span className={`fs-badge fs-badge-soft-${tone} backoffice-status`} data-tone={tone}>{text}</span>;
}

/** Cabeçalho da página, com as ações à direita e as abas da área logo abaixo. */
export function AreaHeader({ context, title, description, children }: { context: PageContext; title: string; description: string; children?: ReactNode }) {
    const tabs = useRef<HTMLDivElement>(null);
    // No celular as abas deslizam: a página aberta fica à vista.
    useEffect(() => {
        const nav = tabs.current?.querySelector('nav');
        const current = nav?.querySelector<HTMLElement>('.is-active');
        if (nav && current) nav.scrollLeft = current.offsetLeft - nav.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    }, []);
    return (
        <>
            <header className="fs-page-layout backoffice-list-header">
                <div className="fs-page-header-display">
                    <h1>{title}</h1>
                    <p>{description}</p>
                </div>
                {children && <div className="backoffice-list-actions">{children}</div>}
            </header>
            <div ref={tabs} className="backoffice-area-tabs" dangerouslySetInnerHTML={{ __html: context.areaTabs }} />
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

interface ListToolbarProps {
    id: string;
    /** Muda quando os filtros são aplicados: o formulário volta com os valores aplicados. */
    formKey?: string;
    label: string;
    search: { name?: string; label: string; placeholder: string; maxLength: number; value: string };
    searchRef?: Ref<HTMLInputElement>;
    /** Filtros aplicados além da busca: o número do botão "Filtros". */
    applied?: number;
    filtered: boolean;
    onSubmit: (event: FormEvent<HTMLFormElement>) => void;
    onClear: () => void;
    children?: ReactNode;
}

/** Barra da lista: busca à vista e os demais filtros no botão "Filtros", como em list-filters.js. */
export function ListToolbar({ id, formKey, label, search, searchRef, applied = 0, filtered, onSubmit, onClear, children }: ListToolbarProps) {
    const [open, setOpen] = useState(false);
    return (
        <form key={formKey} className="fs-filter-form backoffice-list-toolbar" role="search" aria-label={label} onSubmit={onSubmit} onInvalidCapture={() => setOpen(true)}>
            <label className="fs-form-label backoffice-list-field backoffice-list-field--search" htmlFor={id}>
                <span>{search.label}</span>
                <span className="fs-input-group fs-input-group-subtle">
                    <span className="fs-input-group-text" aria-hidden="true"><img className="fs-input-group-icon" src="/backoffice/assets/icons/Search-Bar--Streamline-Ultimate.png" alt="" /></span>
                    <input ref={searchRef} className="fs-form-control" id={id} name={search.name} type="search" placeholder={search.placeholder} maxLength={search.maxLength} autoComplete="off" defaultValue={search.value} />
                </span>
            </label>
            {children ? (
                <button className="fs-btn backoffice-filters-toggle" type="button" aria-expanded={open} aria-controls={`${id}-filters`} aria-label={applied ? `Filtros, ${applied} ${applied === 1 ? 'aplicado' : 'aplicados'}` : undefined} onClick={() => setOpen(!open)}>
                    <span>Filtros</span>{applied > 0 && <span className="backoffice-filters-toggle__count" aria-hidden="true">{applied}</span>}
                </button>
            ) : <button className="fs-btn fs-btn-outline-primary" type="submit">Buscar</button>}
            {filtered && <button className="fs-btn backoffice-btn-ghost" type="button" onClick={onClear}>Limpar filtros</button>}
            {children && (
                <div className="backoffice-list-filters" id={`${id}-filters`} hidden={!open}>
                    {children}
                    <button className="fs-btn fs-btn-outline-primary" type="submit">Aplicar</button>
                </div>
            )}
        </form>
    );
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
