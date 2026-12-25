import { useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { day } from '../shared/format';
import { Pagination } from '../shared/pagination';
import { Alert, AreaHeader, Empty, LoadError, PageLink, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { Recoveries } from './recoveries';
import { TicketForm } from './ticket-form';
import { TicketRecord } from './ticket-record';
import type { TicketRow, TicketsResponse } from './types';
import { useAction } from '../shared/use-action';

/** Entradas: "1 de 5". O limite é por pessoa em cada chamado, e quem conta e recusa é o Law. */
const entries = ({ unit, law_entries: used }: TicketRow, { account, limit }: TicketsResponse['law']) => {
    if (!unit) return 'Sem unidade';
    if (!unit.linked) return 'Sem ligação com o Law';
    if (!account) return 'Sem conta no Law';
    return used === null || limit === null ? 'O Law não informou' : `${used} de ${limit}`;
};
const canEnter = ({ status, unit, law_entries: used }: TicketRow, { account, limit }: TicketsResponse['law']) =>
    status === 'aberto' && account && Boolean(unit?.linked) && (used === null || limit === null || used < limit);

export function Support({ context }: { context: PageContext }) {
    const initial = useRef(new URLSearchParams(location.search)).current;
    const [status, setStatus] = useState<'aberto' | 'resolvido'>('aberto');
    const [page, setPage] = useState(1);
    const { data, error, loading, retry } = useRequest<TicketsResponse>(context, `/backoffice/support/tickets?${new URLSearchParams({ status, page: String(page) })}`, 'Não foi possível carregar os chamados.');
    const action = useAction(context, retry, 'a lista de chamados');
    const [selected, setSelected] = useState(() => Number(initial.get('chamado')) || null);
    const [entering, setEntering] = useState(() => initial.has('chamado') && initial.has('entrar'));
    const [opening, setOpening] = useState<false | 'ticket' | 'entry'>(() => initial.has('empresa') && (initial.has('entrar') ? 'entry' : 'ticket'));
    const openRef = useRef<HTMLButtonElement>(null);

    // Quem abre um chamado pela lista vai para ele; ao recarregar a página pelo endereço, o foco não se move.
    const focusRecord = useRef(false);
    useEffect(() => {
        if (focusRecord.current && !entering) document.getElementById('team-ticket-title')?.focus();
        focusRecord.current = false;
    }, [selected, entering]);
    const select = (id: number, enter = false) => {
        history.replaceState(history.state, '', `${location.pathname}?${new URLSearchParams({ chamado: String(id) })}`);
        focusRecord.current = true;
        setSelected(id);
        setEntering(enter);
        if (id === selected && !enter) document.getElementById('team-ticket-title')?.focus();
    };
    const closeForm = () => {
        setOpening(false);
        openRef.current?.focus();
    };
    const created = (id: number) => {
        setOpening(false);
        setStatus('aberto');
        setPage(1);
        select(id, opening === 'entry');
    };
    const law = data?.law;
    const row = data?.data.find(({ id }) => id === selected);

    return (
        <>
            <AreaHeader context={context} area="Equipe e acessos" title="Suporte" description="Chamados, entradas no Law e pedidos de recuperação do segundo fator.">
                <button ref={openRef} className="fs-btn fs-btn-primary" id="ticket-open" type="button" aria-expanded={opening !== false} onClick={() => { action.clear(); setOpening('ticket'); }}>
                    <img src="/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png" alt="" />Abrir chamado
                </button>
            </AreaHeader>
            {action.notice && <Alert {...action.notice} />}
            {opening && <TicketForm context={context} companyId={initial.get('empresa') ?? ''} unitId={initial.get('unidade') ?? ''} entry={opening === 'entry'} action={action} onCreated={created} onCancel={closeForm} />}
            {law && !law.account && context.permissions.has('platform.law_support') && (
                <div className="team-notice">
                    <p>Sua conta não tem uma conta de suporte no Law. Sem ela, você registra e resolve chamados, mas não entra nas unidades.</p>
                    {context.permissions.has('platform.security.manage') && <PageLink context={context} page="team-admins" href="/backoffice/administradores" search={context.admin ? `?conta=${encodeURIComponent(context.admin.id)}` : ''} className="backoffice-link">Vincular em Administradores</PageLink>}
                </div>
            )}
            <Panel
                id="team-tickets-title" title="Chamados" subtitle="Abra um chamado para ver o que foi feito, entrar na unidade ou registrar a solução."
                action={(
                    <label className="backoffice-field team-filter" htmlFor="team-ticket-status">
                        <span>Situação</span>
                        <select className="fs-form-select" id="team-ticket-status" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }}>
                            <option value="aberto">Abertos</option>
                            <option value="resolvido">Resolvidos</option>
                        </select>
                    </label>
                )}
            >
                {error ? <LoadError message={error} onRetry={retry} />
                    : !data || !law ? <p className="backoffice-list-note" role="status">Carregando…</p>
                        : data.data.length === 0 ? <Empty>{status === 'aberto' ? 'Nenhum chamado aberto.' : 'Nenhum chamado resolvido.'}</Empty> : (
                            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="team-tickets-title">
                                    <thead>
                                        <tr>
                                            <th className="backoffice-col--primary" scope="col">Chamado</th>
                                            <th scope="col">Unidade</th>
                                            <th scope="col">{status === 'aberto' ? 'Aberto em' : 'Resolvido em'}</th>
                                            {status === 'aberto' && <th scope="col">Suas entradas no Law</th>}
                                            {status === 'aberto' && <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.data.map((ticket) => (
                                            <tr key={ticket.id} data-selected={ticket.id === selected || undefined}>
                                                <th className="backoffice-col--primary" scope="row" data-label="Chamado">
                                                    <button className="backoffice-link" type="button" aria-pressed={ticket.id === selected} onClick={() => { action.clear(); select(ticket.id); }}>{ticket.code}</button>
                                                    <small>{ticket.subject}</small>
                                                </th>
                                                <td data-label="Unidade">{ticket.unit?.name ?? 'Nenhuma'}<small>{ticket.company.name}</small></td>
                                                <td data-label={status === 'aberto' ? 'Aberto em' : 'Resolvido em'}>{day(ticket.resolved_at ?? ticket.opened_at)}</td>
                                                {status === 'aberto' && <td data-label="Suas entradas no Law">{entries(ticket, law)}</td>}
                                                {status === 'aberto' && (
                                                    <td className="backoffice-col--action" data-label="Ações">
                                                        {canEnter(ticket, law) && <button className="backoffice-link" type="button" aria-label={`Entrar no Law pelo ${ticket.code}`} onClick={() => { action.clear(); select(ticket.id, true); }}>Entrar no Law</button>}
                                                    </td>
                                                )}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                {data && <Pagination label="Páginas de chamados" meta={data.meta} loading={loading} onPage={setPage} />}
            </Panel>
            {selected && (
                <TicketRecord
                    key={selected} context={context} id={selected} action={action}
                    canEnter={Boolean(law?.account) && (!row || !law || canEnter(row, law))}
                    entering={entering} onEntering={setEntering}
                />
            )}
            <Recoveries context={context} />
        </>
    );
}
