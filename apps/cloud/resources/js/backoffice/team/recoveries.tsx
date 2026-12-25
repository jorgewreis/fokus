import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { Alert, Empty, LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { Recovery } from './types';
import { useAction } from '../shared/use-action';

/** Pedidos de quem perdeu o autenticador. O administrador da empresa também pode aprovar, pelo portal. */
export function Recoveries({ context }: { context: PageContext }) {
    const { data, error, retry } = useRequest<{ data: Recovery[] }>(context, '/backoffice/mfa-recuperacao', 'Não foi possível carregar os pedidos.');
    const { busy, notice, run, clear } = useAction(context, retry, 'se o pedido ainda está na lista');
    const [selected, setSelected] = useState<number | null>(null);
    const request = data?.data.find(({ id }) => id === selected);

    const cancel = () => {
        document.getElementById(`team-recovery-${selected}`)?.focus();
        clear();
        setSelected(null);
    };
    const decide = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();
        const approve = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'aprovar';
        void run(`/backoffice/mfa-recuperacao/${selected}/${approve ? 'aprovar' : 'recusar'}`, {
            body: approve ? { identity_check: note } : { reason: note }, done: approve ? 'Recuperação aprovada.' : 'Pedido recusado.',
            onDone: () => {
                setSelected(null);
                document.getElementById('team-recoveries-title')?.focus();
            },
        });
    };

    return (
        <Panel id="team-recoveries-title" title="Pedidos de recuperação do segundo fator" subtitle="Pessoas que perderam o autenticador. Confira a identidade por um contato que você já conhecia, nunca pelo que veio no pedido.">
            {notice && <Alert {...notice} />}
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p>
                    : data.data.length === 0 ? <Empty>Nenhum pedido aguarda avaliação.</Empty> : (
                        <div className="fs-table-responsive backoffice-data-table">
                            <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="team-recoveries-title">
                                <thead>
                                    <tr>
                                        <th className="backoffice-col--primary" scope="col">Pessoa</th>
                                        <th scope="col">Empresa</th>
                                        <th scope="col">Pedido</th>
                                        <th scope="col">Vence em</th>
                                        <th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.data.map(({ id, person, company, requested_at: asked, deadline_at: deadline }) => (
                                        <tr key={id} data-selected={id === selected || undefined}>
                                            <th className="backoffice-col--primary" scope="row" data-label="Pessoa"><strong>{person.name}</strong><small>{person.email}</small></th>
                                            <td data-label="Empresa">{company.name}</td>
                                            <td data-label="Pedido">{moment(asked)}</td>
                                            <td data-label="Vence em">{moment(deadline)}</td>
                                            <td className="backoffice-col--action" data-label="Ações"><button className="backoffice-link" id={`team-recovery-${id}`} type="button" aria-label={`Avaliar o pedido de ${person.name}`} aria-expanded={id === selected} onClick={() => { clear(); setSelected(id === selected ? null : id); }}>Avaliar</button></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
            {request && (
                <form key={request.id} className="team-form team-form--after-table" aria-label={`Avaliar o pedido de ${request.person.name}`} onSubmit={decide}>
                    <p>Ao aprovar, {request.person.name} perde o autenticador atual e os códigos de recuperação, e cadastra outro no próximo acesso. Ao recusar, nada muda na conta.</p>
                    <label className="backoffice-field" htmlFor="team-recovery-note"><span>Como a identidade foi conferida, ou por que recusar</span><textarea className="fs-form-control" id="team-recovery-note" name="note" rows={3} minLength={10} maxLength={500} placeholder="Fica registrado na auditoria" autoFocus required /></label>
                    <div className="team-actions">
                        <button className="fs-btn fs-btn-primary" type="submit" value="aprovar" disabled={busy}>Aprovar</button>
                        <button className="fs-btn fs-btn-danger" type="submit" value="recusar" disabled={busy}>Recusar</button>
                        <button className="fs-btn fs-btn-outline-primary" type="button" onClick={cancel}>Cancelar</button>
                    </div>
                </form>
            )}
        </Panel>
    );
}
