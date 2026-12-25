import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { Empty, LoadError, PageLink, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { TICKET_STATUS, ticketEventName } from './format';
import type { TicketDetail } from './types';
import type { Action } from '../shared/use-action';

interface Props { context: PageContext; id: number; action: Action; canEnter: boolean; entering: boolean; onEntering: (entering: boolean) => void }

export function TicketRecord({ context, id, action: { busy, run, clear }, canEnter, entering, onEntering }: Props) {
    const path = `/backoffice/support/tickets/${id}`;
    const { data, error, retry } = useRequest<TicketDetail>(context, path, 'Não foi possível carregar o chamado.');
    const [moving, setMoving] = useState(false);
    if (error) return <Panel id="team-ticket-title" title="Chamado"><LoadError message={error} onRetry={retry} /></Panel>;
    if (!data) return <Panel id="team-ticket-title" title="Chamado"><p className="backoffice-list-note" role="status">Carregando…</p></Panel>;

    const { ticket, history } = data;
    const open = ticket.status === 'aberto';
    const enterable = open && canEnter && Boolean(ticket.unit?.linked) && context.permissions.has('platform.law_support');
    // Resolver e reabrir pedem o mesmo formulário: um texto que fica no histórico.
    const move = open
        ? { open: 'Resolver', label: 'O que resolveu', name: 'resolution', submit: 'Resolver chamado', path: 'resolve', done: 'Chamado resolvido.' }
        : { open: 'Reabrir', label: 'Por que reabrir', name: 'reason', submit: 'Reabrir chamado', path: 'reopen', done: 'Chamado reaberto.' };
    const settle = () => {
        setMoving(false);
        onEntering(false);
        retry();
        document.getElementById('team-ticket-title')?.focus();
    };
    const show = (form: 'enter' | 'move') => {
        clear();
        onEntering(form === 'enter' && !entering);
        setMoving(form === 'move' && !moving);
    };
    const cancel = (button: string) => {
        clear();
        setMoving(false);
        onEntering(false);
        document.getElementById(button)?.focus();
    };
    const submitMove = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void run(`${path}/${move.path}`, { body: Object.fromEntries(new FormData(event.currentTarget)), done: move.done, onDone: settle });
    };
    const enter = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        // A aba precisa abrir no próprio clique, ou o navegador a bloqueia; ela recebe o endereço depois.
        const tab = window.open('', '_blank');
        if (tab) tab.opener = null;
        const entered = await run<{ url: string }>(`${path}/law-entry`, {
            body, done: 'Entrada registrada. Continue na aba do Fokus Law.',
            onDone: ({ url }) => { if (tab) tab.location.replace(url); else location.assign(url); },
        });
        if (entered) settle(); else tab?.close();
    };

    return (
        <>
            <Panel id="team-ticket-title" title={ticket.code} subtitle={ticket.subject} action={<Status value={ticket.status} labels={TICKET_STATUS} />}>
                <dl className="backoffice-facts team-facts">
                    <div><dt>Empresa</dt><dd><PageLink context={context} page="company-record" href="/backoffice/empresa" search={`?id=${encodeURIComponent(ticket.company.id)}`} className="backoffice-link">{ticket.company.name}</PageLink></dd></div>
                    <div><dt>Unidade</dt><dd>{ticket.unit?.name ?? 'Nenhuma'}{ticket.unit && !ticket.unit.linked && <span>Sem ligação com o Law</span>}</dd></div>
                    <div><dt>Aberto</dt><dd>{moment(ticket.opened_at)}{ticket.opened_by && <span>Por {ticket.opened_by}</span>}</dd></div>
                    {ticket.resolved_at && <div><dt>Resolvido</dt><dd>{moment(ticket.resolved_at)}{ticket.resolved_by && <span>Por {ticket.resolved_by}</span>}</dd></div>}
                </dl>
                {ticket.details && <p className="team-text">{ticket.details}</p>}
                {ticket.resolution && <p className="team-text"><strong>Solução:</strong> {ticket.resolution}</p>}
                <div className="team-actions">
                    {enterable && <button className="fs-btn fs-btn-primary" id="team-ticket-enter" type="button" aria-expanded={entering} onClick={() => show('enter')}>Entrar no Law</button>}
                    <button className="fs-btn fs-btn-outline-primary" id="team-ticket-move" type="button" aria-expanded={moving} onClick={() => show('move')}>{move.open}</button>
                </div>
                {enterable && entering && (
                    <form className="team-form" aria-label={`Entrar no Law pelo ${ticket.code}`} onSubmit={(event) => void enter(event)}>
                        <p>Você entra em {ticket.unit?.name} por 30 minutos, sem renovar, só para tarefas e modelos. Processos sigilosos não ficam visíveis. O Law pede sua senha e o segundo fator, e a entrada fica registrada nos dois sistemas.</p>
                        <label className="backoffice-field" htmlFor="team-ticket-reason"><span>Motivo</span><textarea className="fs-form-control" id="team-ticket-reason" name="reason" rows={3} minLength={10} maxLength={500} placeholder="O que você vai conferir ou corrigir" autoFocus required /></label>
                        <div className="team-actions">
                            <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Confirmar e entrar'}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => cancel('team-ticket-enter')}>Cancelar</button>
                        </div>
                    </form>
                )}
                {moving && (
                    <form className="team-form" aria-label={move.open} onSubmit={submitMove}>
                        <label className="backoffice-field" htmlFor="team-ticket-note"><span>{move.label}</span><textarea className="fs-form-control" id="team-ticket-note" name={move.name} rows={3} minLength={5} maxLength={1000} placeholder="Fica no histórico do chamado" autoFocus required /></label>
                        <div className="team-actions">
                            <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : move.submit}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => cancel('team-ticket-move')}>Cancelar</button>
                        </div>
                    </form>
                )}
            </Panel>
            <Panel id="team-ticket-history" title="Histórico do chamado">
                {history.length === 0 ? <Empty>Nada registrado ainda.</Empty> : (
                    <ul className="backoffice-timeline">
                        {history.map(({ id: event, action, actor_name: actor, reason, created_at: at }) => (
                            <li key={event}>
                                <time dateTime={at}>{moment(at)}</time>
                                <div><strong>{ticketEventName(action)}</strong>{actor && <span>Por {actor}</span>}{reason && <span>{reason}</span>}</div>
                            </li>
                        ))}
                    </ul>
                )}
            </Panel>
        </>
    );
}
