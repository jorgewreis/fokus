import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count } from './format';
import { Empty, LoadError, Panel } from './parts';
import type { Page } from './types';
import { useRequest } from './use-request';

interface Props<T> {
    context: PageContext;
    id: string;
    title: string;
    subtitle: string;
    action?: ReactNode;
    /** Endereço da consulta com os filtros, sem a página. Mudar o filtro volta à primeira página. */
    query: string;
    columns: { label: string; className?: string }[];
    row: (item: T) => ReactNode;
    empty: string;
    noun: readonly [one: string, many: string];
}

/** Lista paginada de uma aba da ficha. */
export function PagedPanel<T extends { id: string }>({ context, id, title, subtitle, action, query, columns, row, empty, noun }: Props<T>) {
    const [position, setPosition] = useState({ query, page: 1 });
    const page = position.query === query ? position.page : 1;
    const { data, error, loading, retry } = useRequest<Page<T>>(context, `${query}&page=${page}`, 'Não foi possível carregar esta lista.');
    const navRef = useRef<HTMLElement>(null);
    const paging = useRef(false);

    // A paginação é redesenhada a cada resposta: o foco volta ao número da página atual.
    useEffect(() => {
        if (loading || !paging.current) return;
        paging.current = false;
        navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    }, [loading]);

    const changePage = (event: MouseEvent) => {
        const target = (event.target as Element).closest<HTMLElement>('[data-company-record-page]');
        if (!target || loading) return;
        paging.current = true;
        setPosition({ query, page: Number(target.dataset.companyRecordPage) });
    };

    return (
        <Panel id={id} title={title} subtitle={subtitle} action={action}>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="company-record-empty" role="status">Carregando…</p>
                    : data.data.length === 0 ? <Empty>{empty}</Empty> : (
                        <>
                            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby={id}>
                                    <thead><tr>{columns.map(({ label, className }) => <th key={label} className={className} scope="col">{label}</th>)}</tr></thead>
                                    <tbody>{data.data.map((item) => <tr key={item.id}>{row(item)}</tr>)}</tbody>
                                </table>
                            </div>
                            <div className="backoffice-list-panel__footer">
                                <span>{count(data.meta.total, ...noun)}</span>
                                {data.meta.last_page > 1 && (
                                    <nav ref={navRef} aria-label={`Paginação: ${title}`} onClick={changePage} dangerouslySetInnerHTML={{ __html: window.BackofficePagination.compact({ attribute: 'data-company-record-page', current: data.meta.current_page, last: data.meta.last_page }) }} />
                                )}
                            </div>
                        </>
                    )}
        </Panel>
    );
}
