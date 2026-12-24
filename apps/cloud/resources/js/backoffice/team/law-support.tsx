import { useDeferredValue, useState } from 'react';
import type { PageContext } from '../page-context';
import { day } from '../shared/format';
import { Alert, Empty, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { Candidate, LawSupport } from './types';
import { useAction } from '../shared/use-action';

/** ADR-0003: a conta de acesso, com segundo fator, que a pessoa usa para entrar como suporte no Fokus Law. */
export function LawSupportPanel({ context, adminId, support, onChange }: { context: PageContext; adminId: string; support: LawSupport; onChange: () => void }) {
    const base = `/backoffice/directory/platform-admins/${encodeURIComponent(adminId)}/law-support`;
    const { busy, notice, run } = useAction(context, onChange);
    const [searching, setSearching] = useState(false);

    const link = async ({ id }: Candidate) => {
        if (!await run(base, { method: 'PUT', body: { user_id: id }, done: 'Conta vinculada.' })) return;
        setSearching(false);
        document.getElementById('team-law-title')?.focus();
    };
    const unlink = async () => {
        const confirmed = await window.BackofficeDialog.confirm({ title: 'Desvincular a conta do Law?', message: 'A pessoa deixa de entrar como suporte nas unidades, e a sessão de suporte aberta no Law é encerrada.', confirmText: 'Desvincular' });
        if (confirmed && await run(base, { method: 'DELETE', done: 'Vínculo removido.' })) document.getElementById('team-law-title')?.focus();
    };

    return (
        <Panel id="team-law-title" title="Suporte no Fokus Law" subtitle="A conta com que esta pessoa entra nas unidades para atender um chamado.">
            {notice && <Alert {...notice} />}
            {support.linked && support.account ? (
                <>
                    <dl className="backoffice-facts">
                        <div><dt>Conta</dt><dd>{support.account.name}<span>{support.account.email}</span></dd></div>
                        <div><dt>Segundo fator</dt><dd>{support.account.totp_enabled_at ? `Ativo desde ${day(support.account.totp_enabled_at)}` : 'Não cadastrado'}</dd></div>
                    </dl>
                    <div className="team-actions"><button className="fs-btn fs-btn-outline-primary" type="button" disabled={busy} onClick={() => void unlink()}>Desvincular</button></div>
                </>
            ) : searching ? <Search context={context} base={base} busy={busy} onChoose={(user) => void link(user)} onCancel={() => setSearching(false)} /> : (
                <>
                    <Empty>Sem conta vinculada, esta pessoa não entra como suporte nas unidades do Law.</Empty>
                    <div className="team-actions"><button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => setSearching(true)}>Vincular uma conta</button></div>
                </>
            )}
        </Panel>
    );
}

function Search({ context, base, busy, onChoose, onCancel }: { context: PageContext; base: string; busy: boolean; onChoose: (user: Candidate) => void; onCancel: () => void }) {
    const [term, setTerm] = useState('');
    const { data, error, retry } = useRequest<{ data: Candidate[] }>(context, `${base}/candidates?${new URLSearchParams({ q: useDeferredValue(term.trim()) })}`, 'Não foi possível buscar as contas.');
    return (
        <div className="team-form">
            <label className="backoffice-field" htmlFor="team-law-search"><span>Nome ou e-mail</span><input className="fs-form-control" id="team-law-search" type="search" maxLength={120} autoComplete="off" value={term} onChange={(event) => setTerm(event.target.value)} autoFocus /></label>
            {error ? <LoadError message={error} onRetry={retry} /> : data && (data.data.length === 0 ? <p>Nenhuma conta disponível. Ela precisa estar ativa, com e-mail confirmado, segundo fator cadastrado e sem outro vínculo.</p> : (
                <ul className="backoffice-entries">
                    {data.data.map((user) => (
                        <li key={user.id}>
                            <div><strong>{user.name}</strong><span>{user.email}</span></div>
                            <button className="backoffice-link" type="button" aria-label={`Vincular ${user.name}`} disabled={busy} onClick={() => onChoose(user)}>Vincular</button>
                        </li>
                    ))}
                </ul>
            ))}
            <div className="team-actions"><button className="fs-btn fs-btn-outline-primary" type="button" onClick={onCancel}>Cancelar</button></div>
        </div>
    );
}
