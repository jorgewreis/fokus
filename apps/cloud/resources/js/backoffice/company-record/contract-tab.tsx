import type { PageContext } from '../page-context';
import { day, moment, money } from '../shared/format';
import { activityLabel, billingCycle, changeStatus, subscriptionStatus } from './format';
import { Empty, LoadError, PageLink, Panel, Status } from '../shared/parts';
import type { CompanyRecord, Contract, Subscription } from './types';
import { useRequest } from '../shared/use-request';

function ContractDetail({ context, subscription }: { context: PageContext; subscription: Subscription }) {
    const { data, error, retry } = useRequest<Contract>(context, `/backoffice/subscriptions/${encodeURIComponent(subscription.id)}`, 'Não foi possível carregar este contrato.');
    if (error) return <LoadError message={error} onRetry={retry} />;
    if (!data) return <p className="backoffice-list-note" role="status">Carregando…</p>;

    const discount = (data.base_monthly_amount ?? 0) - (data.monthly_amount ?? 0);
    const facts: [string, string][] = [
        ['Plano', data.plan_name ?? 'Plano sem nome'],
        ['Ciclo', billingCycle[data.billing_cycle ?? ''] ?? 'Não informado'],
        ['Mensalidade', data.monthly_amount === null ? 'Não informada' : money(data.monthly_amount)],
        ['Desconto', data.monthly_amount !== null && discount > 0 ? `${money(discount)} por mês` : 'Nenhum'],
        ['Período atual', data.current_period_starts_at && data.current_period_ends_at ? `${day(data.current_period_starts_at)} a ${day(data.current_period_ends_at)}` : 'Não informado'],
        ...(data.cancel_at ? [['Encerra em', day(data.cancel_at)] as [string, string]] : []),
    ];
    return (
        <div className="company-record-contract">
            <dl className="company-record-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <div>
                <h3>Itens contratados</h3>
                {data.items.length === 0 ? <Empty>Nenhum item informado.</Empty> : (
                    <ul className="company-record-contracts">
                        {data.items.map((item) => <li key={item.id}><div><strong>{item.name}</strong></div><span>{item.quantity} × {money(item.unit_price)}</span></li>)}
                    </ul>
                )}
            </div>
            <div>
                <h3>Mudanças do contrato</h3>
                {data.history.length === 0 ? <Empty>Nenhuma mudança registrada.</Empty> : (
                    <ul className="company-record-contracts">
                        {data.history.map((change) => (
                            <li key={change.id}>
                                <div><strong>{activityLabel(change.type)}</strong><span>{moment(change.created_at)}{change.reason && `, ${change.reason}`}</span></div>
                                <Status value={change.status} labels={changeStatus} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

export function ContractTab({ context, record }: { context: PageContext; record: CompanyRecord }) {
    const { subscriptions, company } = record;
    if (subscriptions.length === 0) return <Panel id="company-record-contracts" title="Contratos"><Empty>Esta empresa ainda não tem assinatura.</Empty></Panel>;
    const search = `?${new URLSearchParams({ q: company.legal_name })}`;
    return (
        <>
            {subscriptions.map((subscription) => (
                <Panel key={subscription.id} id={`company-record-contract-${subscription.id}`} title={subscription.product_name} action={<Status value={subscription.status} labels={subscriptionStatus} />}>
                    <ContractDetail context={context} subscription={subscription} />
                </Panel>
            ))}
            <PageLink context={context} page="subscriptions" href="/backoffice/assinaturas" search={search} className="fs-btn fs-btn-outline-primary company-record-more">Abrir em Assinaturas</PageLink>
        </>
    );
}
