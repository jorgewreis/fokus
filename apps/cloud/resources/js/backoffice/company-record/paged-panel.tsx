import { type ReactNode, useState } from 'react';
import type { PageContext } from '../page-context';
import { count } from '../shared/format';
import { type Page, Pagination } from '../shared/pagination';
import { Empty, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';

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

    return (
        <Panel id={id} title={title} subtitle={subtitle} action={action}>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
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
                                <Pagination label={`Paginação: ${title}`} meta={data.meta} loading={loading} onPage={(next) => setPosition({ query, page: next })} />
                            </div>
                        </>
                    )}
        </Panel>
    );
}
