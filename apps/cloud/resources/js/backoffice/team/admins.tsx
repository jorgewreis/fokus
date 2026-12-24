import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { Alert, AreaHeader, LoadError, Panel, Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { AdminRecord } from './admin-record';
import { ROLES, roleName, situation, SITUATIONS } from './format';
import type { Admin } from './types';
import { useAction } from '../shared/use-action';

export function Admins({ context }: { context: PageContext }) {
    const { data, error, loading, retry } = useRequest<{ admins: Admin[] }>(context, '/backoffice/admins', 'Não foi possível carregar os administradores.');
    const { busy, notice, run, clear } = useAction(context, retry);
    const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('conta'));
    const [inviting, setInviting] = useState(false);
    const inviteRef = useRef<HTMLButtonElement>(null);

    // Quem abre uma conta pela lista vai para ela; ao recarregar a página pelo endereço, o foco não se move.
    const focusRecord = useRef(false);
    useEffect(() => {
        if (focusRecord.current) document.getElementById('team-admin-title')?.focus();
        focusRecord.current = false;
    }, [selected]);
    const select = (id: string) => {
        history.replaceState(history.state, '', `${location.pathname}?${new URLSearchParams({ conta: id })}`);
        focusRecord.current = true;
        clear();
        setSelected(id);
        if (id === selected) document.getElementById('team-admin-title')?.focus();
    };
    const closeInvite = () => {
        setInviting(false);
        inviteRef.current?.focus();
    };
    const invite = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        if (await run('/backoffice/admins/invitations', { body, done: 'Convite enviado.' })) closeInvite();
    };
    const admin = data?.admins.find(({ id }) => id === selected);

    return (
        <>
            <AreaHeader context={context} area="Equipe e acessos" title="Administradores" description="Quem da equipe entra no backoffice, com que papel e com quais proteções.">
                <button ref={inviteRef} className="fs-btn fs-btn-primary" id="admin-invite" type="button" aria-expanded={inviting} onClick={() => { clear(); setInviting(true); }}>
                    <img src="/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png" alt="" />Convidar administrador
                </button>
            </AreaHeader>
            {notice && <Alert {...notice} />}
            {inviting && (
                <Panel id="team-invite-title" title="Convidar administrador" subtitle="A pessoa recebe um link válido por 24 horas para criar a senha. No primeiro acesso, cadastra o autenticador.">
                    <form className="team-form" aria-labelledby="team-invite-title" onSubmit={(event) => void invite(event)}>
                        <label className="backoffice-field" htmlFor="team-invite-name"><span>Nome</span><input className="fs-form-control" id="team-invite-name" name="name" maxLength={255} autoComplete="off" autoFocus required /></label>
                        <label className="backoffice-field" htmlFor="team-invite-email"><span>E-mail</span><input className="fs-form-control" id="team-invite-email" name="email" type="email" maxLength={255} autoComplete="off" required /></label>
                        <RoleField id="team-invite-role" value="administrador_comercial" />
                        <div className="team-actions">
                            <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Enviar convite'}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={closeInvite}>Cancelar</button>
                        </div>
                    </form>
                </Panel>
            )}
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <>
                        <AdminList admins={data.admins} loading={loading} selected={selected} onSelect={select} />
                        {admin && <AdminRecord key={admin.id} context={context} admin={admin} onChange={retry} />}
                    </>
                )}
        </>
    );
}

export function RoleField({ id, value, autoFocus }: { id: string; value: string; autoFocus?: boolean }) {
    return (
        <label className="backoffice-field" htmlFor={id}>
            <span>Papel</span>
            <select className="fs-form-select" id={id} name="role" defaultValue={value} autoFocus={autoFocus}>
                {Object.entries(ROLES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
        </label>
    );
}

function AdminList({ admins, loading, selected, onSelect }: { admins: Admin[]; loading: boolean; selected: string | null; onSelect: (id: string) => void }) {
    return (
        <Panel id="team-admins-title" title="Contas da equipe" subtitle="Abra uma conta para ver os eventos de segurança e alterar o acesso.">
            <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="team-admins-title">
                    <thead>
                        <tr>
                            <th className="backoffice-col--primary" scope="col">Pessoa</th>
                            <th scope="col">Papel</th>
                            <th scope="col">Autenticador</th>
                            <th scope="col">Suporte no Law</th>
                            <th scope="col">Último acesso</th>
                            <th className="backoffice-col--status" scope="col">Situação</th>
                        </tr>
                    </thead>
                    <tbody>
                        {admins.map((admin) => (
                            <tr key={admin.id} data-selected={admin.id === selected || undefined}>
                                <th className="backoffice-col--primary" scope="row" data-label="Pessoa">
                                    <button className="backoffice-link" type="button" aria-pressed={admin.id === selected} onClick={() => onSelect(admin.id)}>{admin.name}</button>
                                    <small>{admin.is_self ? 'Você' : admin.email}</small>
                                </th>
                                <td data-label="Papel">{roleName(admin.role)}</td>
                                <td data-label="Autenticador">{admin.mfa_enabled ? 'Cadastrado' : <span className="team-muted">Não cadastrado</span>}</td>
                                <td data-label="Suporte no Law">{admin.law_support ? 'Vinculada' : <span className="team-muted">Sem conta</span>}</td>
                                <td data-label="Último acesso">{admin.last_login_at ? moment(admin.last_login_at) : <span className="team-muted">Nunca entrou</span>}</td>
                                <td className="backoffice-col--status" data-label="Situação"><Status value={situation(admin)} labels={SITUATIONS} /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Panel>
    );
}
