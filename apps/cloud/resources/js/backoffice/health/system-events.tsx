import { type FormEvent, useRef } from 'react';
import type { PageContext } from '../page-context';
import { count, type Label, moment } from '../shared/format';
import { type Page, Pagination } from '../shared/pagination';
import { AreaHeader, Empty, LoadError, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { EventTable, type Fact } from './event-table';
import { CHANNELS } from './format';
import { CompanyLink, DateField, record } from './trail';
import type { SystemEvent } from './types';
import { query, useFilters } from './use-filters';

const ORIGINS: Record<string, Label> = { system: ['Rotina', 'secondary'], gateway: ['Mercado Pago', 'info'] };
const FILTERS = ['q', 'origem', 'de', 'ate'] as const;

export function SystemEvents({ context }: { context: PageContext }) {
    const { filters, page, filtered, apply } = useFilters(FILTERS);
    const formRef = useRef<HTMLFormElement>(null);
    const search = query({ action: filters.q, actor_type: filters.origem, from: filters.de, to: filters.ate, page });
    const { data, error, loading, retry } = useRequest<Page<SystemEvent>>(context, `/backoffice/audit/system-events?${search}`, 'Não foi possível carregar os eventos.');
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        apply(Object.fromEntries(FILTERS.map((name) => [name, String(values.get(name) ?? '').trim()])) as typeof filters);
    };
    const clear = () => {
        formRef.current?.querySelector('input')?.focus();
        apply({ q: '', origem: '', de: '', ate: '' });
    };

    return (
        <>
            <AreaHeader context={context} area="Auditoria e saúde" title="Eventos do sistema" description="O que as rotinas agendadas e o Mercado Pago mudaram, sem ação da equipe." />
            <Panel id="health-events-title" title={data ? count(data.meta.total, 'evento', 'eventos') : 'Eventos'} subtitle="Do mais recente ao mais antigo.">
                <form ref={formRef} key={JSON.stringify(filters)} className="fs-filter-form backoffice-list-toolbar" role="search" aria-label="Filtrar os eventos" onSubmit={submit}>
                    <label className="fs-form-label backoffice-list-field backoffice-list-field--search" htmlFor="health-events-q">
                        <span>Busca</span>
                        <input className="fs-form-control" id="health-events-q" name="q" type="search" placeholder="O que aconteceu" maxLength={100} autoComplete="off" defaultValue={filters.q} />
                    </label>
                    <label className="fs-form-label backoffice-list-field" htmlFor="health-events-origin">
                        <span>Origem</span>
                        <select className="fs-form-select" id="health-events-origin" name="origem" defaultValue={filters.origem}>
                            <option value="">Todas</option>
                            <option value="system">Rotina</option>
                            <option value="gateway">Mercado Pago</option>
                        </select>
                    </label>
                    <DateField id="health-events-from" name="de" label="De" value={filters.de} />
                    <DateField id="health-events-to" name="ate" label="Até" value={filters.ate} />
                    <div className="backoffice-list-toolbar__actions">
                        <button className="fs-btn fs-btn-outline-primary" type="submit">Filtrar</button>
                        {filtered && <button className="fs-btn backoffice-btn-ghost" type="button" onClick={clear}>Limpar filtros</button>}
                    </div>
                </form>
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>{filtered ? 'Nenhum evento encontrado com estes filtros.' : 'Nenhum evento registrado ainda.'}</Empty> : (
                            <>
                                <EventTable<SystemEvent>
                                    labelledBy="health-events-title" loading={loading} events={data.data}
                                    columns={['O que aconteceu', 'Origem', 'Empresa', 'Quando']}
                                    cells={(event) => [event.title, <Status value={event.actor_type} labels={ORIGINS} />, event.company_name ?? 'Nenhuma', <time dateTime={event.created_at}>{moment(event.created_at)}</time>]}
                                    facts={(event) => [
                                        ['Motivo', event.reason ?? 'Não informado'],
                                        ...(event.company_id && event.company_name ? [['Empresa', <CompanyLink context={context} id={event.company_id} name={event.company_name} />] as Fact] : []),
                                        ...record(event.entity_type, event.entity_id),
                                        ['Canal', <>{CHANNELS[event.origin_channel ?? ''] ?? 'Não informado'}{event.origin_context && <span className="backoffice-mono">{event.origin_context}</span>}</>],
                                        ...(event.correlation_id ? [['Código da requisição', <span className="backoffice-mono">{event.correlation_id}</span>] as Fact] : []),
                                    ]}
                                />
                                <div className="backoffice-list-panel__footer">
                                    <span>{count(data.meta.total, 'evento', 'eventos')}</span>
                                    <Pagination label="Páginas de eventos" meta={data.meta} loading={loading} onPage={(next) => apply(filters, next)} />
                                </div>
                            </>
                        )}
            </Panel>
        </>
    );
}
