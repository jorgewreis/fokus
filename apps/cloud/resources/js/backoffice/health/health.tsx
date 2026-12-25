import type { PageContext } from '../page-context';
import { count, type Label, recent, STATES } from '../shared/format';
import { Alert, AreaHeader, Empty, LoadError, type Notice, PageLink, Panel, Status } from '../shared/parts';
import { useAction } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { actorName, SERVICES, waitingFor } from './format';
import type { HealthResponse, LawResponse, LawUnit, ResendResponse, Routine, Service, TrailResponse } from './types';

type Request<T> = ReturnType<typeof useRequest<T>>;

export function Health({ context }: { context: PageContext }) {
    const health = useRequest<HealthResponse>(context, '/backoffice/health', 'Não foi possível carregar a situação dos serviços.');
    const law = useRequest<LawResponse>(context, '/backoffice/health/law', 'Não foi possível consultar o Fokus Law.');
    const trail = useRequest<TrailResponse>(context, '/backoffice/audit?per_page=5', 'Não foi possível carregar a trilha.');
    const check = () => { health.retry(); law.retry(); trail.retry(); };
    const action = useAction(context, check, 'a situação dos envios ao Law');
    const checking = health.loading || law.loading;
    const { data } = health;

    const resend = async () => {
        const confirmed = await window.BackofficeDialog.confirm({
            title: 'Reenviar tudo ao Law?',
            message: 'Plano, módulos e lotações de todas as unidades ligadas são enviados de novo, começando pelas que pararam. O Law só atualiza os dados, sem duplicar nada.',
            confirmText: 'Reenviar tudo',
        });
        if (confirmed) await action.run<ResendResponse>('/backoffice/health/law-units/resend', { done: resendNotice });
    };

    return (
        <>
            <AreaHeader context={context} area="Auditoria e saúde" title="Saúde" description="Os serviços ligados à plataforma e o que parou.">
                <button className="fs-btn fs-btn-primary" type="button" disabled={checking} onClick={check}>{checking ? 'Verificando…' : 'Verificar agora'}</button>
            </AreaHeader>
            {action.notice && <Alert {...action.notice} />}
            {data?.scheduler.state === 'parado' && data.scheduler.last_run_at && (
                <Alert tone="danger" text={`O agendador do servidor parou: nenhuma rotina roda desde ${recent(data.scheduler.last_run_at)}. Envios ao Law, conciliação e prazos ficam sem atualização até ele voltar.`} />
            )}
            <Panel
                id="health-services-title" title="Serviços" subtitle={data ? `${summary(data.services)} Verificado: ${recent(data.checked_at)}.` : undefined}
                action={data?.can_resend && <button className="fs-btn fs-btn-outline-primary" type="button" disabled={action.busy} onClick={() => void resend()}>{action.busy ? 'Reenviando…' : 'Reenviar tudo ao Law'}</button>}
            >
                {health.error ? <LoadError message={health.error} onRetry={health.retry} />
                    : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                        <div className="fs-table-responsive backoffice-data-table" aria-busy={health.loading}>
                            <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="health-services-title">
                                <StatusHead first="Serviço" action />
                                <tbody>
                                    <LawSystem law={law} />
                                    {data.services.map((service) => <ServiceRow key={service.code} context={context} service={service} />)}
                                </tbody>
                            </table>
                        </div>
                    )}
            </Panel>
            <Consultations context={context} law={law} />
            {data && <Routines routines={data.routines} loading={health.loading} />}
            <RecentTrail context={context} trail={trail} />
        </>
    );
}

const resendNotice = ({ accepted, refused, remaining }: ResendResponse): Notice => {
    const text = [
        `${count(accepted, 'unidade atualizada', 'unidades atualizadas')} no Law.`,
        refused > 0 && `${count(refused, 'não foi aceita', 'não foram aceitas')}: veja quais na tabela abaixo.`,
        remaining > 0 && `${count(remaining, 'ficou', 'ficaram')} para a próxima vez, porque o Law demorou a responder.`,
    ].filter(Boolean).join(' ');
    return { tone: refused || remaining ? 'danger' : 'success', text };
};

const summary = (items: { state: string }[]) => {
    const total = items.filter(({ state }) => state === 'atencao').length;
    return total === 0 ? 'Nenhum pede atenção.' : `${count(total, 'pede atenção', 'pedem atenção')}.`;
};

const StatusHead = ({ first, action = false }: { first: string; action?: boolean }) => (
    <thead>
        <tr>
            <th className="backoffice-col--primary" scope="col">{first}</th>
            <th scope="col">Situação</th>
            <th scope="col">Último sucesso</th>
            <th scope="col">Falhas em 24 h</th>
            {action && <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>}
        </tr>
    </thead>
);

const LAW_ANSWERS: Record<LawResponse['state'], Label> = {
    normal: ['Normal', 'success'], sem_resposta: ['Sem resposta', 'danger'], recusado: ['Recusou a consulta', 'danger'], sem_configuracao: ['Sem configuração', 'secondary'], sem_unidade: ['Sem uso', 'secondary'],
};

/** O próprio Law, perguntado na hora: não há histórico, só a resposta desta verificação. */
function LawSystem({ law: { data, error, loading } }: { law: Request<LawResponse> }) {
    return (
        <tr>
            <th className="backoffice-col--primary" scope="row" data-label="Serviço"><strong>Fokus Law: sistema</strong><small>Perguntado nesta verificação</small></th>
            <td data-label="Situação">{loading ? 'Verificando…' : error || !data ? 'Não verificado' : <Status value={data.state} labels={LAW_ANSWERS} />}</td>
            <td data-label="Último sucesso">{!loading && data?.state === 'normal' ? 'Agora' : 'Não medido'}</td>
            <td data-label="Falhas em 24 h">Não medido</td>
            <td className="backoffice-col--action" data-label="Ações" />
        </tr>
    );
}

function ServiceRow({ context, service }: { context: PageContext; service: Service }) {
    const [name, note] = SERVICES[service.code] ?? [service.code, ''];
    const { units } = service;
    return (
        <tr>
            <th className="backoffice-col--primary" scope="row" data-label="Serviço"><strong>{name}</strong><small>{note}</small></th>
            <td data-label="Situação"><Status value={service.state} labels={STATES} /></td>
            <td data-label="Último sucesso">{service.last_success_at ? recent(service.last_success_at) : 'Nenhum'}</td>
            <td data-label="Falhas em 24 h">
                {service.failures.toLocaleString('pt-BR')}
                {units && units.total > 0 && <small>{units.first.map((unit) => unit.name).join(', ')}{units.total > units.first.length && ` e mais ${units.total - units.first.length}`}</small>}
            </td>
            <td className="backoffice-col--action" data-label="Ações"><ServiceLink context={context} service={service} name={name} /></td>
        </tr>
    );
}

/** Leva aonde se vê o problema: a unidade que parou ou os eventos daquele serviço. */
function ServiceLink({ context, service: { code, units }, name }: { context: PageContext; service: Service; name: string }) {
    const [unit] = units?.first ?? [];
    if (unit && context.permissions.has('platform.companies.view')) {
        return <PageLink className="backoffice-link" context={context} page="company-record" href="/backoffice/empresa" search={`?id=${encodeURIComponent(unit.company_id)}&aba=unidades&unidade=${encodeURIComponent(unit.id)}`}>Ver unidade<span className="fs-u-visually-hidden"> {unit.name}</span></PageLink>;
    }
    const search = { mercado_pago: '?origem=gateway', lead_uso: '?q=uso' }[code];
    return search ? <PageLink className="backoffice-link" context={context} page="health-events" href="/backoffice/eventos-do-sistema" search={search}>Ver eventos<span className="fs-u-visually-hidden"> de {name}</span></PageLink> : null;
}

const LAW_PROBLEMS: Partial<Record<LawResponse['state'], string>> = {
    sem_unidade: 'Nenhuma unidade está ligada ao Law.',
    sem_configuracao: 'A ligação com o Law não está configurada neste ambiente.',
    sem_resposta: 'O Law não respondeu. Tente verificar de novo em alguns minutos.',
    recusado: 'O Law recusou a consulta. A versão dele pode ser anterior a este quadro, ou a chave entre os dois sistemas pode estar diferente.',
};

function Consultations({ context, law: { data, error, loading, retry } }: { context: PageContext; law: Request<LawResponse> }) {
    const problem = data && LAW_PROBLEMS[data.state];
    return (
        <Panel id="health-queue-title" title="Consultas aos tribunais, por unidade" subtitle="Somente números. Os processos ficam no Law.">
            {data?.worker_enabled === false && <p className="health-notice">As consultas aos tribunais estão desligadas no Law: os pedidos esperam até serem ligadas.</p>}
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                    : problem ? <Empty>{problem}</Empty> : (
                        <>
                            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="health-queue-title">
                                    <thead>
                                        <tr>
                                            <th className="backoffice-col--primary" scope="col">Unidade</th>
                                            <th scope="col">Na fila</th>
                                            <th scope="col">Falhas</th>
                                            <th scope="col">Mais antiga na fila</th>
                                        </tr>
                                    </thead>
                                    <tbody>{data.units.map((unit) => <QueueRow key={unit.id} context={context} unit={unit} />)}</tbody>
                                </table>
                            </div>
                            {data.total > data.units.length && <div className="backoffice-list-panel__footer"><span>{data.units.length.toLocaleString('pt-BR')} de {count(data.total, 'unidade ligada', 'unidades ligadas')}.</span></div>}
                        </>
                    )}
        </Panel>
    );
}

function QueueRow({ context, unit }: { context: PageContext; unit: LawUnit }) {
    const search = `?id=${encodeURIComponent(unit.company_id)}&aba=unidades&unidade=${encodeURIComponent(unit.id)}`;
    return (
        <tr>
            <th className="backoffice-col--primary" scope="row" data-label="Unidade">
                {context.permissions.has('platform.companies.view') ? <PageLink className="backoffice-link" context={context} page="company-record" href="/backoffice/empresa" search={search}>{unit.name}</PageLink> : <strong>{unit.name}</strong>}
                <small>{unit.company_name}</small>
            </th>
            <td data-label="Na fila">{unit.waiting.toLocaleString('pt-BR')}</td>
            <td data-label="Falhas">{unit.failed > 0 ? <Status value="failed" labels={{ failed: [unit.failed.toLocaleString('pt-BR'), 'danger'] }} /> : '0'}</td>
            <td data-label="Mais antiga na fila">{unit.oldest_waiting_at ? waitingFor(unit.oldest_waiting_at) : 'Nenhuma'}</td>
        </tr>
    );
}

function Routines({ routines, loading }: { routines: Routine[]; loading: boolean }) {
    // As que pedem atenção vêm primeiro; as demais seguem a ordem do servidor.
    const sorted = [...routines].sort((a, b) => Number(b.state === 'atencao') - Number(a.state === 'atencao'));
    return (
        <Panel id="health-routines-title" title="Rotinas agendadas" subtitle={`${summary(routines)} Sem registro: a rotina ainda não rodou desde que este quadro existe.`}>
            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="health-routines-title">
                    <StatusHead first="Rotina" />
                    <tbody>
                        {sorted.map((routine) => (
                            <tr key={routine.code}>
                                <th className="backoffice-col--primary" scope="row" data-label="Rotina"><strong>{routine.name}</strong><small>{routine.schedule}</small></th>
                                <td data-label="Situação"><Status value={routine.state} labels={STATES} /></td>
                                <td data-label="Último sucesso">{routine.last_success_at ? recent(routine.last_success_at) : 'Nenhum'}</td>
                                <td data-label="Falhas em 24 h">{routine.failures.toLocaleString('pt-BR')}{routine.failures > 0 && routine.last_failure_at && <small>Última: {recent(routine.last_failure_at)}</small>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Panel>
    );
}

function RecentTrail({ context, trail: { data, error, retry } }: { context: PageContext; trail: Request<TrailResponse> }) {
    return (
        <Panel id="health-recent-title" title="Trilha recente" action={<PageLink className="backoffice-link" context={context} page="health-trail" href="/backoffice/auditoria">Ver a trilha completa</PageLink>}>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                    : data.data.length === 0 ? <Empty>Nenhuma ação registrada ainda.</Empty> : (
                        <ol className="backoffice-timeline">
                            {data.data.map((event) => (
                                <li key={event.id}>
                                    <time dateTime={event.created_at}>{recent(event.created_at)}</time>
                                    <div><strong>{event.title}</strong><span>{[actorName(event), event.company?.name, event.ticket && `chamado ${event.ticket}`].filter(Boolean).join(', ')}</span></div>
                                </li>
                            ))}
                        </ol>
                    )}
        </Panel>
    );
}
