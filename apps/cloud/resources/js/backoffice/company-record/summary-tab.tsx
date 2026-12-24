import { civilDay, count, day, moment, money } from '../shared/format';
import { activityDetail, activityLabel, subscriptionStatus } from './format';
import type { PageContext } from '../page-context';
import { Empty, Metric, PageLink, Panel, Status } from '../shared/parts';
import type { CompanyRecord, LawUnit } from './types';

export function SummaryTab({ context, record, onOpenUnit, onOpenPayments }: { context: PageContext; record: CompanyRecord; onOpenUnit: (unit: LawUnit) => void; onOpenPayments: (() => void) | null }) {
    const { company, law, subscriptions, activity, support } = record;
    const current = subscriptions.filter((subscription) => subscription.status !== 'encerrada');
    const monthly = current.reduce((total, subscription) => total + (subscription.monthly_amount ?? 0), 0);
    const outdated = law.units.filter((unit) => unit.state === 'desatualizada');
    const linked = law.units.filter((unit) => unit.state !== 'sem_vinculo');
    const first = outdated[0];
    const overdue = current.filter((subscription) => subscription.status === 'inadimplente');

    return (
        <>
            {overdue.length > 0 && (
                <div className="company-record-notice">
                    <p><strong>{overdue.length === 1 ? `A assinatura do ${overdue[0]?.product_name} está inadimplente.` : `${overdue.length} assinaturas estão inadimplentes.`}</strong></p>
                    {onOpenPayments && <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onOpenPayments}>Ver pagamentos</button>}
                </div>
            )}
            {first && (
                <div className="company-record-notice">
                    <p>
                        <strong>{outdated.length === 1 ? `A ${first.name} está desatualizada no Law.` : `${outdated.length} unidades estão desatualizadas no Law.`}</strong>
                        {outdated.length === 1 && first.last_accepted_at && ` O último envio aceito foi em ${moment(first.last_accepted_at, first.time_zone)}.`}
                    </p>
                    <button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => onOpenUnit(first)}>Ver unidade</button>
                </div>
            )}

            <dl className="backoffice-metrics">
                <Metric label="Mensalidade" value={money(monthly)} note={count(current.length, 'assinatura em vigor', 'assinaturas em vigor')} />
                <Metric label="Pessoas ativas" value={record.people.toLocaleString('pt-BR')} note="Com acesso à empresa" />
                <Metric label="Módulos do Law" value={String(law.contract?.modules.length ?? 0)} note={law.contract?.plan_name ?? 'Sem plano do Law'} />
                <Metric label="Unidades ligadas" value={String(linked.length)} note={`de ${count(law.units.length, 'unidade cadastrada', 'unidades cadastradas')}`} />
            </dl>

            <div className="backoffice-columns">
                <Panel id="company-record-activity" title="O que aconteceu" subtitle="Cadastro, convites, cobranças e mudanças de contrato mais recentes.">
                    {activity.length === 0 ? <Empty>Nada registrado ainda.</Empty> : (
                        <ul className="backoffice-timeline">
                            {activity.map((item) => (
                                <li key={item.id}>
                                    <time dateTime={item.at}>{moment(item.at)}</time>
                                    <div><strong>{activityLabel(item.type)}</strong><span>{activityDetail(item)}</span></div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>

                <div className="company-record-stack">
                    {support && (
                        <Panel
                            id="company-record-support" title="Chamados" subtitle={support.open === 0 ? 'Nenhum aberto' : count(support.open, 'aberto', 'abertos')}
                            action={<PageLink context={context} page="team-support" href="/backoffice/suporte" search={`?empresa=${encodeURIComponent(company.id)}`} className="backoffice-link">Abrir chamado</PageLink>}
                        >
                            {support.tickets.length > 0 && (
                                <ul className="backoffice-entries">
                                    {support.tickets.map((ticket) => (
                                        <li key={ticket.id}>
                                            <div>
                                                <PageLink context={context} page="team-support" href="/backoffice/suporte" search={`?chamado=${ticket.id}`} className="backoffice-link">{ticket.code}</PageLink>
                                                <span>{ticket.subject}</span>
                                                <span>{ticket.unit ?? 'Nenhuma unidade específica'}, aberto em {day(ticket.opened_at)}</span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </Panel>
                    )}
                    <Panel id="company-record-contract" title="Contratos">
                        {subscriptions.length === 0 ? <Empty>Esta empresa ainda não tem assinatura.</Empty> : (
                            <ul className="backoffice-entries">
                                {subscriptions.map((subscription) => (
                                    <li key={subscription.id}>
                                        <div><strong>{subscription.plan_name ?? 'Plano sem nome'}</strong><span>{subscription.product_name}{subscription.monthly_amount !== null && `, ${money(subscription.monthly_amount)} por mês`}</span></div>
                                        <Status value={subscription.status} labels={subscriptionStatus} />
                                    </li>
                                ))}
                            </ul>
                        )}
                        {law.contract?.valid_until && <p className="company-record-footnote">Vigência do Law até {civilDay(law.contract.valid_until)}.</p>}
                    </Panel>
                    <Panel id="company-record-details" title="Cadastro">
                        <dl className="backoffice-facts">
                            <div><dt>{company.document_type === 'cpf' ? 'CPF' : 'CNPJ'}</dt><dd>{company.document_masked}</dd></div>
                            <div><dt>Administração</dt><dd>{company.admin ? <>{company.admin.name}<span>{company.admin.email_masked}</span></> : 'Sem administrador ativo'}</dd></div>
                            <div><dt>Cliente desde</dt><dd>{company.created_at ? day(company.created_at) : 'Não informado'}</dd></div>
                        </dl>
                    </Panel>
                </div>
            </div>
        </>
    );
}
