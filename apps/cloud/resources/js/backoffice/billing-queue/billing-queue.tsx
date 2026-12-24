import { type FormEvent, type MouseEvent, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, day, money, type Label } from '../shared/format';
import { Pagination } from '../shared/pagination';
import { Empty, LoadError, Metric, PageLink, Panel, plainClick, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { Kind, QueueItem, QueueResponse } from './types';

// Na ordem de urgência da fila. Cada tipo pede a permissão da lista que ele resume, como no servidor.
const KINDS: { id: Kind; label: Label; permission: string }[] = [
    { id: 'atraso', label: ['Atraso', 'danger'], permission: 'platform.subscriptions.manage' },
    { id: 'divergencia', label: ['Divergência', 'warning'], permission: 'platform.reconciliation.view' },
    { id: 'reembolso', label: ['Reembolso', 'info'], permission: 'platform.refunds.request' },
    { id: 'pendente', label: ['Pendente', 'secondary'], permission: 'platform.subscriptions.manage' },
];
const KIND_LABELS = Object.fromEntries(KINDS.map(({ id, label }) => [id, label]));

interface Filters { kind: Kind | null; term: string; page: number }

export function BillingQueue({ context }: { context: PageContext }) {
    const kinds = KINDS.filter(({ permission }) => context.permissions.has(permission));
    const [filters, setFilters] = useState<Filters>(() => {
        const params = new URLSearchParams(location.search);
        return {
            kind: kinds.find(({ id }) => id === params.get('tipo'))?.id ?? null,
            term: params.get('q')?.trim() ?? '',
            page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
        };
    });
    const searchRef = useRef<HTMLInputElement>(null);
    const { kind, term, page } = filters;
    const query = new URLSearchParams({ ...(kind && { kind }), ...(term && { q: term }) });
    const { data, error, loading, retry } = useRequest<QueueResponse>(context, `/backoffice/billing/queue?${new URLSearchParams([...query, ['page', String(page)]])}`, 'Não foi possível carregar a fila.');

    // Os filtros ficam no endereço: recarregar a página ou mandar o link mostra a mesma fila.
    const apply = (changes: Partial<Filters>) => {
        const next = { ...filters, page: 1, ...changes };
        const params = new URLSearchParams({ ...(next.kind && { tipo: next.kind }), ...(next.term && { q: next.term }), ...(next.page > 1 && { page: String(next.page) }) });
        history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
        setFilters(next);
    };
    const search = (event: FormEvent) => {
        event.preventDefault();
        apply({ term: searchRef.current?.value.trim() ?? '' });
    };
    const clear = () => {
        if (searchRef.current) searchRef.current.value = '';
        searchRef.current?.focus();
        apply({ kind: null, term: '' });
    };

    const create = window.BackofficeCommands.find('nova-assinatura');
    const openCreate = (event: MouseEvent) => {
        if (!create || !plainClick(event)) return;
        event.preventDefault();
        void window.BackofficeCommands.run(create);
    };
    const total = Object.values(data?.counts ?? {}).reduce((sum, value) => sum + value, 0);

    return (
        <>
            <header className="fs-page-layout backoffice-list-header">
                <div className="fs-page-header-display">
                    <span>Cobrança</span>
                    <h1 id="billing-queue-title">Fila de trabalho</h1>
                    <p>O que está atrasado, pendente ou divergente, em uma só fila.</p>
                </div>
                <div className="billing-queue-actions">
                    <a className="fs-btn fs-btn-outline-primary" href={`/api/backoffice/billing/queue/export${query.size ? `?${query}` : ''}`} download><img src="/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png" alt="" />Exportar</a>
                    {create && <a className="fs-btn fs-btn-primary" href={create.href} onClick={openCreate}><img src="/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png" alt="" />{create.label}</a>}
                </div>
            </header>

            <div className="billing-queue-tabs" dangerouslySetInnerHTML={{ __html: context.areaTabs }} />

            {data && <Totals summary={data.summary} />}

            <Panel id="billing-queue-list" title={data ? `${count(data.meta.total, 'item', 'itens')} na fila` : 'Itens na fila'} subtitle="Do mais urgente ao menos urgente.">
                <form className="fs-filter-form backoffice-list-toolbar" role="search" aria-label="Filtrar a fila" onSubmit={search}>
                    {kinds.length > 1 && (
                        <div className="billing-queue-kinds" role="group" aria-label="Tipo de item">
                            <KindButton label="Tudo" total={data ? total : null} pressed={kind === null} onClick={() => apply({ kind: null })} />
                            {kinds.map(({ id, label }) => <KindButton key={id} label={label[0]} total={data?.counts[id] ?? null} pressed={kind === id} onClick={() => apply({ kind: id })} />)}
                        </div>
                    )}
                    <label className="fs-form-label backoffice-list-field backoffice-list-field--search" htmlFor="billing-queue-search">
                        <span>Empresa</span>
                        <span className="fs-input-group fs-input-group-subtle">
                            <span className="fs-input-group-text" aria-hidden="true"><img className="fs-input-group-icon" src="/backoffice/assets/icons/Search-Bar--Streamline-Ultimate.png" alt="" /></span>
                            <input ref={searchRef} className="fs-form-control" id="billing-queue-search" type="search" placeholder="Nome da empresa" maxLength={150} autoComplete="off" defaultValue={term} />
                        </span>
                    </label>
                    <div className="backoffice-list-toolbar__actions">
                        <button className="fs-btn fs-btn-outline-primary" type="submit">Filtrar</button>
                        {(kind || term) && <button className="fs-btn backoffice-btn-ghost" type="button" onClick={clear}>Limpar filtros</button>}
                    </div>
                </form>
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>{emptyText(kinds.length > 0, Boolean(kind || term))}</Empty> : (
                            <>
                                <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                    <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="billing-queue-list">
                                        <thead>
                                            <tr>
                                                <th className="backoffice-col--primary" scope="col">Empresa</th>
                                                <th scope="col">O que houve</th>
                                                <th scope="col">Data</th>
                                                <th className="backoffice-col--number" scope="col">Valor</th>
                                                <th scope="col">Efeito no Law</th>
                                                <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>{data.data.map((item) => <Row key={`${item.kind}:${item.id}`} context={context} item={item} />)}</tbody>
                                    </table>
                                </div>
                                <div className="backoffice-list-panel__footer">
                                    <span>{count(data.meta.total, 'item', 'itens')}</span>
                                    <Pagination label="Paginação da fila" meta={data.meta} loading={loading} onPage={(next) => apply({ page: next })} />
                                </div>
                            </>
                        )}
            </Panel>
        </>
    );
}

const emptyText = (allowed: boolean, filtered: boolean) => {
    if (!allowed) return 'O seu perfil não consulta assinaturas, reembolsos nem divergências, que formam a fila.';
    return filtered ? 'Nenhum item encontrado com estes filtros.' : 'Nada atrasado, pendente ou divergente.';
};

function Totals({ summary: { overdue, upcoming, refunds, divergences } }: { summary: QueueResponse['summary'] }) {
    if (!overdue && !upcoming && !refunds && divergences === null) return null;
    return (
        <dl className="backoffice-metrics">
            {overdue && <Metric label="Em atraso" value={money(overdue.amount)} note={count(overdue.count, 'assinatura', 'assinaturas')} />}
            {upcoming && <Metric label="A receber em 7 dias" value={money(upcoming.amount)} note={count(upcoming.count, 'renovação', 'renovações')} />}
            {refunds && <Metric label="Reembolsos a decidir" value={money(refunds.amount)} note={count(refunds.count, 'pedido', 'pedidos')} />}
            {divergences !== null && <Metric label="Divergências" value={divergences.toLocaleString('pt-BR')} note="entre o Cloud e o Mercado Pago" />}
        </dl>
    );
}

function KindButton({ label, total, pressed, onClick }: { label: string; total: number | null; pressed: boolean; onClick: () => void }) {
    return <button className="billing-queue-kind" type="button" aria-pressed={pressed} onClick={onClick}>{label}{total !== null && <span>{total.toLocaleString('pt-BR')}</span>}</button>;
}

function Row({ context, item }: { context: PageContext; item: QueueItem }) {
    const { law } = item;
    const contract = [item.product_name, item.plan_name].filter(Boolean).join(', ');
    return (
        <tr>
            <th className="backoffice-col--primary" scope="row" data-label="Empresa"><strong>{item.company_name}</strong>{contract && <small>{contract}</small>}</th>
            <td data-label="O que houve"><div className="billing-queue-event"><Status value={item.kind} labels={KIND_LABELS} /><div><strong>{item.title}</strong>{item.note && <small>{item.note}</small>}</div></div></td>
            <td data-label="Data">{item.at ? day(item.at) : 'Não informada'}</td>
            <td className="backoffice-col--number" data-label="Valor">{item.amount === null ? 'Não informado' : money(item.amount)}</td>
            <td data-label="Efeito no Law">{law ? <div><strong>{law.effect}</strong><small>{lawReach(law)}</small></div> : 'Nenhum'}</td>
            <td className="backoffice-col--action" data-label="Ações"><ItemLink context={context} item={item} /></td>
        </tr>
    );
}

const lawReach = ({ until, units }: NonNullable<QueueItem['law']>) => {
    const reach = units ? count(units, 'unidade', 'unidades') : null;
    if (!until) return reach ? `Em ${reach}` : 'Nenhuma unidade ligada';
    return `Até ${day(until)}, ${reach ? `em ${reach}` : 'nenhuma unidade ligada'}`;
};

/** Leva ao lugar em que o item se resolve, já aberto no registro dele. */
function ItemLink({ context, item }: { context: PageContext; item: QueueItem }) {
    const id = encodeURIComponent(item.id);
    const target = item.kind === 'reembolso' ? { page: 'refunds', href: '/backoffice/reembolsos', search: `?id=${id}`, text: 'Abrir reembolso' }
        : item.kind === 'divergencia' ? { page: 'reconciliation', href: '/backoffice/conciliacao', search: `?id=${id}`, text: 'Analisar divergência' }
            : context.permissions.has('platform.companies.view') ? { page: 'company-record', href: '/backoffice/empresa', search: `?id=${encodeURIComponent(item.company_id)}&aba=contrato`, text: 'Abrir contrato' }
                : { page: 'subscriptions', href: '/backoffice/assinaturas', search: `?q=${encodeURIComponent(item.company_name)}`, text: 'Abrir contrato' };
    return <PageLink className="billing-queue-open" context={context} page={target.page} href={target.href} search={target.search}>{target.text}<span className="fs-u-visually-hidden"> de {item.company_name}</span></PageLink>;
}
