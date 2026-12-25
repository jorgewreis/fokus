import type { PageContext } from '../page-context';
import { count, device, moment } from '../shared/format';
import { Alert, AreaHeader, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import { roleName } from './format';
import type { AdminSession } from './types';
import { useAction } from '../shared/use-action';

export function Sessions({ context }: { context: PageContext }) {
    const { data, error, loading, retry } = useRequest<{ data: AdminSession[] }>(context, '/backoffice/admins/sessions', 'Não foi possível carregar as sessões.');
    const { busy, notice, run } = useAction(context, retry);

    const end = async ({ id, admin }: AdminSession) => {
        const confirmed = await window.BackofficeDialog.confirm({
            title: `Encerrar a sessão de ${admin.name}?`,
            message: 'O navegador sai do backoffice no próximo clique. Para impedir uma nova entrada, bloqueie a conta em Administradores.',
            confirmText: 'Encerrar sessão',
        });
        if (confirmed && await run(`/backoffice/admins/sessions/${encodeURIComponent(id)}/end`, { done: 'Sessão encerrada.' })) document.getElementById('team-sessions-title')?.focus();
    };
    const people = new Set(data?.data.map(({ admin }) => admin.id)).size;

    return (
        <>
            <AreaHeader context={context} area="Equipe e acessos" title="Sessões" description="Quem está conectado ao backoffice, de onde e desde quando." />
            {notice && <Alert {...notice} />}
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <Panel id="team-sessions-title" title="Sessões abertas" subtitle={`${count(data.data.length, 'sessão', 'sessões')} de ${count(people, 'pessoa', 'pessoas')}. Sem uso, a sessão se encerra sozinha.`}>
                        <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                            <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="team-sessions-title">
                                <thead>
                                    <tr>
                                        <th className="backoffice-col--primary" scope="col">Pessoa</th>
                                        <th scope="col">Aparelho</th>
                                        <th scope="col">Entrada</th>
                                        <th scope="col">Última atividade</th>
                                        <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.data.map((session) => (
                                        <tr key={session.id}>
                                            <th className="backoffice-col--primary" scope="row" data-label="Pessoa"><strong>{session.admin.name}</strong><small>{roleName(session.admin.role)}</small></th>
                                            <td data-label="Aparelho">{device(session.user_agent)}{session.ip_address && <small>IP {session.ip_address}</small>}</td>
                                            <td data-label="Entrada">{moment(session.started_at)}</td>
                                            <td data-label="Última atividade">{moment(session.last_seen_at)}</td>
                                            <td className="backoffice-col--action" data-label="Ações">
                                                {session.current ? <span className="team-muted">Esta sessão</span>
                                                    : <button className="backoffice-link" type="button" aria-label={`Encerrar a sessão de ${session.admin.name}`} disabled={busy} onClick={() => void end(session)}>Encerrar</button>}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Panel>
                )}
        </>
    );
}
