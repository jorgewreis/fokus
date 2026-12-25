import { type FormEvent, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, device, type Label, moment } from '../shared/format';
import { Pagination } from '../shared/pagination';
import { AreaHeader, Empty, LoadError, PageLink, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { EventTable, type Fact } from './event-table';
import { actorName, entityName, fieldName, fieldValue } from './format';
import type { TrailEvent, TrailResponse } from './types';
import { query, useFilters } from './use-filters';

const RESULTS: Record<string, Label> = { true: ['Falha', 'danger'], false: ['Sucesso', 'success'] };
const FILTERS = ['q', 'tipo', 'resultado', 'de', 'ate', 'consultas'] as const;

export function Trail({ context }: { context: PageContext }) {
    // Os acessos são só do superadministrador; o servidor confere de novo.
    const seesAccess = context.admin?.role === 'superadministrador';
    const { filters, page, filtered, apply } = useFilters(FILTERS);
    const [kind, setKind] = useState(filters.tipo);
    const formRef = useRef<HTMLFormElement>(null);
    const search = query({
        q: filters.q, kind: seesAccess && filters.tipo, result: seesAccess && filters.tipo === 'acessos' && filters.resultado, from: filters.de, to: filters.ate, views: filters.consultas && 1,
    });
    const { data, error, loading, retry } = useRequest<TrailResponse>(context, `/backoffice/audit?${new URLSearchParams([...search, ['page', String(page)]])}`, 'Não foi possível carregar a trilha.');

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        apply(Object.fromEntries(FILTERS.map((name) => [name, String(values.get(name) ?? '').trim()])) as typeof filters);
    };
    const clear = () => {
        formRef.current?.querySelector('input')?.focus();
        setKind('');
        apply({ q: '', tipo: '', resultado: '', de: '', ate: '', consultas: '' });
    };

    return (
        <>
            <AreaHeader context={context} area="Auditoria e saúde" title="Trilha de auditoria" description={seesAccess ? 'O que a equipe e as pessoas fizeram, e quem entrou.' : 'O que a equipe e as pessoas fizeram.'}>
                <a className="fs-btn fs-btn-outline-primary" href={`/api/backoffice/audit/export${search.size ? `?${search}` : ''}`} download><img src="/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png" alt="" />Exportar</a>
            </AreaHeader>
            <Panel id="health-trail-title" title={data ? count(data.meta.total, 'registro', 'registros') : 'Registros'} subtitle="Do mais recente ao mais antigo. As ações ficam guardadas por 180 dias, e a exportação traz até 5.000 registros.">
                <form ref={formRef} key={JSON.stringify(filters)} className="fs-filter-form backoffice-list-toolbar" role="search" aria-label="Filtrar a trilha" onSubmit={submit}>
                    <label className="fs-form-label backoffice-list-field backoffice-list-field--search" htmlFor="health-trail-q">
                        <span>Busca</span>
                        <input className="fs-form-control" id="health-trail-q" name="q" type="search" placeholder="Pessoa, empresa ou ação" maxLength={150} autoComplete="off" defaultValue={filters.q} />
                    </label>
                    {seesAccess && (
                        <label className="fs-form-label backoffice-list-field" htmlFor="health-trail-kind">
                            <span>Tipo</span>
                            <select className="fs-form-select" id="health-trail-kind" name="tipo" value={kind} onChange={(event) => setKind(event.target.value)}>
                                <option value="">Ações e acessos</option>
                                <option value="acoes">Só ações</option>
                                <option value="acessos">Só acessos</option>
                            </select>
                        </label>
                    )}
                    {seesAccess && kind === 'acessos' && (
                        <label className="fs-form-label backoffice-list-field" htmlFor="health-trail-result">
                            <span>Resultado</span>
                            <select className="fs-form-select" id="health-trail-result" name="resultado" defaultValue={filters.resultado}>
                                <option value="">Todos</option>
                                <option value="sucesso">Sucesso</option>
                                <option value="falha">Falha</option>
                            </select>
                        </label>
                    )}
                    <DateField id="health-trail-from" name="de" label="De" value={filters.de} />
                    <DateField id="health-trail-to" name="ate" label="Até" value={filters.ate} />
                    <label className="fs-check health-views">
                        <input className="fs-check-input" type="checkbox" name="consultas" value="1" defaultChecked={Boolean(filters.consultas)} />
                        <span className="fs-check-label">Mostrar consultas</span>
                    </label>
                    <div className="backoffice-list-toolbar__actions">
                        <button className="fs-btn fs-btn-outline-primary" type="submit">Filtrar</button>
                        {filtered && <button className="fs-btn backoffice-btn-ghost" type="button" onClick={clear}>Limpar filtros</button>}
                    </div>
                </form>
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>{filtered ? 'Nenhum registro encontrado com estes filtros.' : 'Nenhuma ação registrada ainda.'}</Empty> : (
                            <>
                                <EventTable<TrailEvent>
                                    labelledBy="health-trail-title" loading={loading} events={data.data}
                                    columns={['O que aconteceu', 'Quem', 'Empresa', 'Quando']}
                                    cells={(event) => [
                                        <>{event.title}{event.failed && <> <Status value="true" labels={RESULTS} /></>}</>,
                                        actorName(event), event.company?.name ?? 'Nenhuma', <time dateTime={event.created_at}>{moment(event.created_at)}</time>,
                                    ]}
                                    facts={(event) => trailFacts(context, event)}
                                />
                                <div className="backoffice-list-panel__footer">
                                    <span>{count(data.meta.total, 'registro', 'registros')}</span>
                                    <Pagination label="Páginas da trilha" meta={data.meta} loading={loading} onPage={(next) => apply(filters, next)} />
                                </div>
                            </>
                        )}
            </Panel>
        </>
    );
}

export const DateField = ({ id, name, label, value }: { id: string; name: string; label: string; value: string }) => (
    <label className="fs-form-label backoffice-list-field backoffice-list-field--date" htmlFor={id}>
        <span>{label}</span>
        <input className="fs-form-control" id={id} name={name} type="date" defaultValue={value} />
    </label>
);

/** Chamado registrado no Cloud abre por aqui; número de outro sistema aparece só como texto. */
function Ticket({ context, code }: { context: PageContext; code: string }) {
    const id = /^CH-0*(\d+)$/.exec(code)?.[1];
    if (!id || !context.permissions.has('platform.companies.manage')) return code;
    return <PageLink className="backoffice-link" context={context} page="team-support" href="/backoffice/suporte" search={`?chamado=${id}`}>{code}</PageLink>;
}

export function CompanyLink({ context, id, name }: { context: PageContext; id: string; name: string }) {
    if (!context.permissions.has('platform.companies.view')) return name;
    return <PageLink className="backoffice-link" context={context} page="company-record" href="/backoffice/empresa" search={`?id=${encodeURIComponent(id)}`}>{name}</PageLink>;
}

export const record = (type: string | null, id: string | null): Fact[] => (type || id ? [['Registro', <>{type && entityName(type)}{id && <span className="backoffice-mono">{id}</span>}</>]] : []);

const trailFacts = (context: PageContext, event: TrailEvent): Fact[] => [
    ...(event.failed === null ? [] : [['Resultado', event.failed ? 'Falha' : 'Sucesso'] as Fact]),
    ['Motivo', event.reason ?? 'Não informado'],
    ...(event.ticket ? [['Chamado', <Ticket context={context} code={event.ticket} />] as Fact] : []),
    ...(event.company ? [['Empresa', <CompanyLink context={context} {...event.company} />] as Fact] : []),
    ...record(event.entity_type, event.entity_id),
    ...event.changes.map(({ field, before, after }): Fact => [fieldName(field), <>{fieldValue(field, after)}{before !== null && <span>Antes: {fieldValue(field, before)}</span>}</>]),
    ...(event.email ? [['E-mail', event.email] as Fact] : []),
    ...(event.ip_address ? [['Endereço IP', event.ip_address] as Fact] : []),
    ...(event.user_agent ? [['Aparelho', device(event.user_agent)] as Fact] : []),
];
