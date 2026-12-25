import { useState } from 'react';
import type { PageContext } from '../page-context';
import { billingTarget, type Target } from '../shared/billing-target';
import { count, type Label, money, recent, STATES } from '../shared/format';
import { AreaHeader, Empty, FilterButton, LoadError, Metric, PageLink, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { Area, Decision, TodayResponse } from './types';

/** Na ordem do menu, com a página em que está a lista inteira de cada área. */
const AREAS: { id: Area; label: string; list: Target & { permission: string } }[] = [
    { id: 'cobranca', label: 'Cobrança', list: { page: 'billing-queue', href: '/backoffice/cobranca', text: 'Ver a fila de cobrança', permission: 'platform.payments.view' } },
    { id: 'law', label: 'Law', list: { page: 'health', href: '/backoffice/saude', text: 'Ver a situação dos envios', permission: 'platform.audit.view_all' } },
    { id: 'acessos', label: 'Acessos', list: { page: 'team-support', href: '/backoffice/suporte', text: 'Ver o suporte', permission: 'platform.companies.manage' } },
];

const longDay = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia', weekday: 'long', day: 'numeric', month: 'long' });

export function Today({ context }: { context: PageContext }) {
    const { data, error, loading, retry } = useRequest<TodayResponse>(context, '/backoffice/dashboard', 'Não foi possível carregar os assuntos do dia.');

    return (
        <>
            <AreaHeader context={context} area={longDay()} title="Hoje" description={data ? headline(data.decisions) : 'O que espera uma decisão e os números do dia.'} />
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">{loading ? 'Carregando…' : ''}</p> : (
                    <>
                        <Numbers metrics={data.metrics} />
                        <Decisions context={context} decisions={data.decisions} />
                        <div className="backoffice-columns today-columns">
                            <Upcoming context={context} upcoming={data.upcoming} />
                            {data.services && <Services context={context} services={data.services} />}
                        </div>
                    </>
                )}
        </>
    );
}

const WORDS = ['Nenhum', 'Um', 'Dois', 'Três', 'Quatro', 'Cinco', 'Seis', 'Sete', 'Oito', 'Nove', 'Dez'];
const inWords = (value: number) => WORDS[value] ?? value.toLocaleString('pt-BR');
const sum = (counts: TodayResponse['decisions']['counts']) => Object.values(counts).reduce((total, value) => total + value, 0);

function headline({ counts, overdue }: TodayResponse['decisions']) {
    const total = sum(counts);
    if (Object.keys(counts).length === 0) return 'Os números do dia.';
    if (total === 0) return 'Nada espera uma decisão sua agora.';
    if (total === 1) return `Um assunto espera uma decisão sua.${overdue ? ' Já passou do prazo.' : ''}`;
    return `${inWords(total)} assuntos esperam uma decisão sua. ${inWords(overdue)} ${overdue === 0 ? 'passou' : overdue === 1 ? 'já passou' : 'já passaram'} do prazo.`;
}

function Numbers({ metrics }: { metrics: TodayResponse['metrics'] }) {
    const { overdue, units } = metrics;
    return (
        <dl className="backoffice-metrics">
            <Metric label="Receita recorrente" value={money(metrics.mrr)} note={metrics.mrr_new > 0 ? `${money(metrics.mrr_new)} de assinaturas novas neste mês` : 'Nenhuma assinatura nova neste mês'} />
            <Metric label="Assinaturas ativas" value={metrics.active_subscriptions.toLocaleString('pt-BR')} note={metrics.new_subscriptions > 0 ? `${count(metrics.new_subscriptions, 'nova', 'novas')} neste mês` : 'Nenhuma nova neste mês'} />
            {overdue && <Metric label="Em atraso" value={money(overdue.amount)} note={count(overdue.count, 'assinatura', 'assinaturas')} />}
            {units && <Metric label="Unidades ligadas ao Law" value={units.linked.toLocaleString('pt-BR')} note={unitsNote(units)} />}
        </dl>
    );
}

const unitsNote = ({ total, stopped }: NonNullable<TodayResponse['metrics']['units']>) =>
    total === 0 ? 'Nenhuma cadastrada' : `de ${count(total, 'cadastrada', 'cadastradas')}; ${stopped === 0 ? 'nenhuma parada' : count(stopped, 'parada', 'paradas')}`;

function Decisions({ context, decisions: { counts, items } }: { context: PageContext; decisions: TodayResponse['decisions'] }) {
    const areas = AREAS.filter(({ id }) => counts[id] !== undefined);
    const [area, setArea] = useState<Area | null>(() => areas.find(({ id }) => id === new URLSearchParams(location.search).get('area'))?.id ?? null);
    if (areas.length === 0) return null;

    // O filtro fica no endereço: recarregar a página ou mandar o link mostra a mesma lista.
    const choose = (next: Area | null) => {
        history.replaceState(history.state, '', `${location.pathname}${next ? `?area=${next}` : ''}`);
        setArea(next);
    };
    const shown = items.filter((item) => !area || item.area === area);
    const cut = areas.filter(({ id }) => (!area || id === area) && items.filter((item) => item.area === id).length < (counts[id] ?? 0));

    return (
        <Panel id="today-decisions" title="Precisa de decisão">
            {areas.length > 1 && (
                <div className="backoffice-filters today-filters" role="group" aria-label="Área">
                    <FilterButton label="Tudo" total={sum(counts)} pressed={area === null} onClick={() => choose(null)} />
                    {areas.map(({ id, label }) => <FilterButton key={id} label={label} total={counts[id] ?? 0} pressed={area === id} onClick={() => choose(id)} />)}
                </div>
            )}
            {shown.length === 0 ? <Empty>{area ? 'Nenhum assunto pendente nesta área.' : 'Nenhum assunto pendente.'}</Empty> : (
                <div className="fs-table-responsive backoffice-data-table">
                    <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="today-decisions">
                        <thead>
                            <tr>
                                <th className="backoffice-col--primary" scope="col">Assunto</th>
                                <th scope="col">Empresa</th>
                                <th scope="col">Desde</th>
                                <th scope="col">Prazo</th>
                                <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                            </tr>
                        </thead>
                        <tbody>{shown.map((item) => <Row key={`${item.kind}:${item.id}`} context={context} item={item} />)}</tbody>
                    </table>
                </div>
            )}
            {cut.length > 0 && (
                <div className="backoffice-list-panel__footer today-footer">
                    {cut.map(({ id, label, list }) => (
                        <span key={id}>
                            {items.filter((item) => item.area === id).length} de {counts[id]?.toLocaleString('pt-BR')} em {label}.{' '}
                            {context.permissions.has(list.permission) && <PageLink className="backoffice-link" context={context} page={list.page} href={list.href}>{list.text}</PageLink>}
                        </span>
                    ))}
                </div>
            )}
        </Panel>
    );
}

function Row({ context, item }: { context: PageContext; item: Decision }) {
    const { page, href, search, text } = targetOf(context, item);
    return (
        <tr>
            <th className="backoffice-col--primary" scope="row" data-label="Assunto"><strong>{item.title}</strong><small>{detail(item)}</small></th>
            <td data-label="Empresa">{item.company.name}</td>
            <td data-label="Desde">{item.since ? recent(item.since) : 'Sem registro'}</td>
            <td data-label="Prazo">{item.overdue || item.due_at ? <Status value="prazo" labels={{ prazo: deadline(item) }} /> : 'Sem prazo'}</td>
            <td className="backoffice-col--action" data-label="Ações"><PageLink className="backoffice-link" context={context} page={page} href={href} search={search}>{text}<span className="fs-u-visually-hidden"> de {item.company.name}</span></PageLink></td>
        </tr>
    );
}

const detail = ({ amount, note }: Decision) => amount === null ? note : [money(amount), note && note.charAt(0).toLowerCase() + note.slice(1)].filter(Boolean).join(', ');

const civil = (value: Date) => Date.parse(value.toLocaleDateString('en-CA', { timeZone: 'America/Bahia' }));

function deadline({ overdue, due_at: due }: Decision): Label {
    if (overdue || !due) return ['Vencido', 'danger'];
    const days = Math.round((civil(new Date(due)) - civil(new Date())) / 86_400_000);
    if (days <= 0) return ['Vence hoje', 'warning'];
    return days === 1 ? ['Vence amanhã', 'warning'] : [`Em ${days} dias`, 'secondary'];
}

function targetOf(context: PageContext, { kind, id, company }: Decision): Target {
    if (kind === 'unidade') return { page: 'company-record', href: '/backoffice/empresa', search: `?id=${encodeURIComponent(company.id)}&aba=unidades&unidade=${encodeURIComponent(id)}`, text: 'Ver unidade' };
    if (kind === 'recuperacao') return { page: 'team-support', href: '/backoffice/suporte', text: 'Avaliar pedido' };
    if (kind === 'chamado') return { page: 'team-support', href: '/backoffice/suporte', search: `?chamado=${encodeURIComponent(id)}`, text: 'Atender chamado' };
    return billingTarget(context, kind, id, company);
}

const UPCOMING: { id: keyof TodayResponse['upcoming']; label: string; page: string; href: string }[] = [
    { id: 'renewals', label: 'Renovações de assinatura', page: 'subscriptions', href: '/backoffice/assinaturas' },
    { id: 'vouchers', label: 'Vouchers que expiram', page: 'vouchers', href: '/backoffice/vouchers' },
    { id: 'company_invitations', label: 'Convites de empresas sem aceite', page: 'users', href: '/backoffice/usuarios' },
    { id: 'admin_invitations', label: 'Convites de administradores sem aceite', page: 'team-admins', href: '/backoffice/administradores' },
];

function Upcoming({ context, upcoming }: { context: PageContext; upcoming: TodayResponse['upcoming'] }) {
    const shown = UPCOMING.filter(({ id }) => upcoming[id] !== null);
    if (shown.length === 0) return null;
    return (
        <Panel id="today-upcoming" title="Vencem nos próximos 7 dias">
            <dl className="backoffice-facts">
                {shown.map(({ id, label, page, href }) => (
                    <div key={id}><dt><PageLink className="backoffice-link" context={context} page={page} href={href}>{label}</PageLink></dt><dd>{upcoming[id]?.toLocaleString('pt-BR')}</dd></div>
                ))}
            </dl>
        </Panel>
    );
}

const SERVICES: Record<string, string> = { law: 'Fokus Law', mercado_pago: 'Mercado Pago', email: 'E-mail', lead_uso: 'Uso do Fokus Lead', rotinas: 'Rotinas agendadas' };

function Services({ context, services }: { context: PageContext; services: NonNullable<TodayResponse['services']> }) {
    return (
        <Panel id="today-services" title="Situação dos serviços" action={<PageLink className="backoffice-link" context={context} page="health" href="/backoffice/saude">Ver saúde</PageLink>}>
            <dl className="backoffice-facts">
                {services.map(({ code, state }) => <div key={code}><dt>{SERVICES[code] ?? code}</dt><dd><Status value={state} labels={STATES} /></dd></div>)}
            </dl>
        </Panel>
    );
}
