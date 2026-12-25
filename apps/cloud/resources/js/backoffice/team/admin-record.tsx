import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { Alert, Empty, LoadError, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { RoleField } from './admins';
import { eventName, isView, roleName, situation, SITUATIONS } from './format';
import { LawSupportPanel } from './law-support';
import type { Admin, AdminDetail, SecurityEvent } from './types';
import { useAction } from '../shared/use-action';

type Mode = 'edit' | 'role' | 'block' | 'unblock' | 'deactivate';

/** O botão que abre, o que acontece e o envio de cada alteração. */
const MODES: Record<Mode, { open: string; effect: string; submit: string; done: string; path: string; method?: string; danger?: boolean }> = {
    edit: { open: 'Editar dados', effect: 'O nome muda na hora. O novo e-mail só passa a valer depois de confirmado pelo link enviado a ele.', submit: 'Salvar dados', done: 'Dados alterados.', path: 'profile', method: 'PATCH' },
    role: { open: 'Alterar papel', effect: 'A pessoa sai de todas as sessões e, ao entrar de novo, já encontra o novo papel.', submit: 'Alterar papel', done: 'Papel alterado.', path: 'role', method: 'PATCH' },
    block: { open: 'Bloquear', effect: 'A pessoa sai de todas as sessões e não entra até ser desbloqueada.', submit: 'Bloquear conta', done: 'Conta bloqueada.', path: 'block', danger: true },
    unblock: { open: 'Desbloquear', effect: 'A pessoa volta a poder entrar com a senha e o autenticador que já tem.', submit: 'Desbloquear conta', done: 'Conta desbloqueada.', path: 'unblock' },
    deactivate: { open: 'Desativar', effect: 'A pessoa sai de todas as sessões e perde o acesso. Não há como reativar a conta por esta tela.', submit: 'Desativar conta', done: 'Conta desativada.', path: 'deactivate', danger: true },
};

const modesFor = ({ status, is_self: self, awaiting_activation: awaiting }: Admin): Mode[] => {
    if (status === 'desativado') return [];
    if (self) return ['edit'];
    if (awaiting) return ['edit', 'role', 'deactivate'];
    return ['edit', 'role', status === 'ativo' ? 'block' : 'unblock', 'deactivate'];
};

export function AdminRecord({ context, admin, onChange }: { context: PageContext; admin: Admin; onChange: () => void }) {
    const path = `/backoffice/admins/${encodeURIComponent(admin.id)}`;
    const detail = useRequest<AdminDetail>(context, `/backoffice/directory/users/plataforma/${encodeURIComponent(admin.id)}`, 'Não foi possível carregar a conta.');
    const events = useRequest<{ events: SecurityEvent[] }>(context, `${path}/security-events`, 'Não foi possível carregar os eventos.');
    const refresh = () => {
        onChange();
        detail.retry();
        events.retry();
    };
    const { busy, notice, run, clear } = useAction(context, refresh);
    const [mode, setMode] = useState<Mode | null>(null);
    const toggle = (next: Mode) => {
        clear();
        setMode(next === mode ? null : next);
    };
    const cancel = () => {
        document.getElementById(`team-action-${mode}`)?.focus();
        clear();
        setMode(null);
    };
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!mode) return;
        const { path: action, method, done } = MODES[mode];
        if (!await run(`${path}/${action}`, { method, body: Object.fromEntries(new FormData(event.currentTarget)), done })) return;
        setMode(null);
        document.getElementById('team-admin-title')?.focus();
    };
    const active = mode && MODES[mode];
    const shown = detail.data;

    return (
        <>
            <Panel id="team-admin-title" title={admin.name} subtitle={roleName(admin.role)} action={<Status value={situation(admin)} labels={SITUATIONS} />}>
                {notice && <Alert {...notice} />}
                {detail.error ? <LoadError message={detail.error} onRetry={detail.retry} /> : (
                    <dl className="backoffice-facts team-facts">
                        <div><dt>E-mail</dt><dd>{shown?.email ?? admin.email}{shown?.pending_email && <span>Aguarda confirmação: {shown.pending_email}</span>}</dd></div>
                        <div><dt>Autenticador</dt><dd>{admin.mfa_enabled ? 'Cadastrado' : 'Cadastra no próximo acesso'}</dd></div>
                        <div><dt>Último acesso</dt><dd>{admin.last_login_at ? moment(admin.last_login_at) : 'Nunca entrou'}</dd></div>
                        {admin.awaiting_activation && <div><dt>Convite</dt><dd>{admin.invitation_expires_at ? `${situation(admin) === 'convite_enviado' ? 'Vale até' : 'Venceu em'} ${moment(admin.invitation_expires_at)}` : 'Vencido'}</dd></div>}
                    </dl>
                )}
                <div className="team-actions">
                    {admin.awaiting_activation && <button className="fs-btn fs-btn-primary" type="button" disabled={busy} onClick={() => void run(`${path}/invitation`, { done: 'Convite enviado.' })}>Reenviar convite</button>}
                    {modesFor(admin).map((item) => (
                        <button key={item} className="fs-btn fs-btn-outline-primary" id={`team-action-${item}`} type="button" aria-expanded={item === mode} disabled={item === 'edit' && !shown} onClick={() => toggle(item)}>{MODES[item].open}</button>
                    ))}
                    {admin.is_self && <p>O papel, o bloqueio e a desativação da sua conta ficam com outro superadministrador.</p>}
                </div>
                {mode && active && (
                    <form key={mode} className="team-form" aria-label={active.open} onSubmit={(event) => void submit(event)}>
                        <p>{active.effect}</p>
                        {mode === 'edit' && shown && (
                            <>
                                <label className="backoffice-field" htmlFor="team-edit-name"><span>Nome</span><input className="fs-form-control" id="team-edit-name" name="name" maxLength={255} defaultValue={shown.name} autoFocus required /></label>
                                <label className="backoffice-field" htmlFor="team-edit-email"><span>E-mail</span><input className="fs-form-control" id="team-edit-email" name="email" type="email" maxLength={255} defaultValue={shown.pending_email ?? shown.email} required /></label>
                            </>
                        )}
                        {mode === 'role' && <RoleField id="team-edit-role" value={admin.role ?? ''} autoFocus />}
                        {mode !== 'edit' && (
                            <label className="backoffice-field" htmlFor="team-reason"><span>Motivo</span><textarea className="fs-form-control" id="team-reason" name="reason" rows={3} maxLength={1000} placeholder="Fica registrado na auditoria" autoFocus={mode !== 'role'} required /></label>
                        )}
                        <div className="team-actions">
                            <button className={`fs-btn ${active.danger ? 'fs-btn-danger' : 'fs-btn-primary'}`} type="submit" disabled={busy}>{busy ? 'Enviando…' : active.submit}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={cancel}>Cancelar</button>
                        </div>
                    </form>
                )}
            </Panel>
            <div className="backoffice-columns">
                <Events {...events} />
                {shown && admin.status !== 'desativado' && !admin.awaiting_activation && <LawSupportPanel context={context} adminId={admin.id} support={shown.law_support} onChange={refresh} />}
            </div>
        </>
    );
}

function Events({ data, error, retry }: { data: { events: SecurityEvent[] } | null; error: string | null; retry: () => void }) {
    const [all, setAll] = useState(false);
    const events = data?.events.filter(({ action }) => !isView(action)) ?? [];
    const visible = all ? events : events.slice(0, 10);
    return (
        <Panel id="team-events-title" title="Eventos de segurança" subtitle="Entradas, recusas e alterações desta conta.">
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                    : events.length === 0 ? <Empty>Nenhum evento registrado.</Empty> : (
                        <ul className="backoffice-timeline">
                            {visible.map(({ id, action, created_at: at, actor_name: actor, reason }) => (
                                <li key={id}>
                                    <time dateTime={utc(at)}>{moment(utc(at))}</time>
                                    <div><strong>{eventName(action)}</strong>{actor && <span>Por {actor}</span>}{reason && <span>{reason}</span>}</div>
                                </li>
                            ))}
                        </ul>
                    )}
            {events.length > visible.length && <div className="team-actions"><button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => setAll(true)}>Ver mais {events.length - visible.length}</button></div>}
        </Panel>
    );
}

/** O banco guarda o horário em UTC, sem dizer o fuso. */
const utc = (value: string) => (/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`);
