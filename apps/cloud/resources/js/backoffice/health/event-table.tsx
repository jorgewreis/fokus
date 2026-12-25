import { Fragment, type ReactNode, useState } from 'react';

export type Fact = [label: string, value: ReactNode];

interface Props<T> {
    labelledBy: string;
    loading: boolean;
    events: T[];
    columns: string[];
    /** Primeira célula (o que aconteceu) e as demais, na ordem das colunas. */
    cells: (event: T) => ReactNode[];
    facts: (event: T) => Fact[];
}

/** Tabela de eventos em que cada linha abre os seus detalhes logo abaixo. */
export function EventTable<T extends { id: string; title: string }>({ labelledBy, loading, events, columns, cells, facts }: Props<T>) {
    const [open, setOpen] = useState<string | null>(null);
    return (
        <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
            <table className="fs-table fs-table-records fs-table-hover health-events" aria-labelledby={labelledBy}>
                <thead>
                    <tr>
                        {columns.map((column, index) => <th key={column} className={index === 0 ? 'backoffice-col--primary' : undefined} scope="col">{column}</th>)}
                        <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                    </tr>
                </thead>
                <tbody>
                    {events.map((event) => {
                        const [first, ...others] = cells(event);
                        const expanded = open === event.id;
                        return (
                            <Fragment key={event.id}>
                                <tr data-selected={expanded || undefined}>
                                    <th className="backoffice-col--primary" scope="row" data-label={columns[0]}>{first}</th>
                                    {others.map((cell, index) => <td key={columns[index + 1]} data-label={columns[index + 1]}>{cell}</td>)}
                                    <td className="backoffice-col--action" data-label="Ações">
                                        <button className="backoffice-link" type="button" aria-expanded={expanded} aria-controls={expanded ? `evento-${event.id}` : undefined} aria-label={`${expanded ? 'Fechar os detalhes' : 'Detalhes'} de ${event.title}`} onClick={() => setOpen(expanded ? null : event.id)}>{expanded ? 'Fechar' : 'Detalhes'}</button>
                                    </td>
                                </tr>
                                {expanded && (
                                    <tr className="health-detail" id={`evento-${event.id}`}>
                                        <td colSpan={columns.length + 1}>
                                            <dl>{facts(event).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                                        </td>
                                    </tr>
                                )}
                            </Fragment>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
