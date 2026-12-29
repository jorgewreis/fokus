import { type FormEvent, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { civilDay, count, type Label, moment } from '../shared/format';
import { Pagination } from '../shared/pagination';
import { Alert, AreaHeader, Empty, LoadError, Panel, Status } from '../shared/parts';
import { type Action, useAction } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { RATINGS } from './format';
import type { BetaResponse, Participant } from './types';

const STATES: Record<Participant['state'], Label> = { ativo: ['No beta', 'success'], agendado: ['Agendado', 'info'], encerrado: ['Encerrado', 'secondary'] };

/** Empresas no beta do Law e as opiniões delas. No Law, a participação vira o destaque no menu e o lembrete quinzenal. */
export function Beta({ context }: { context: PageContext }) {
    const [page, setPage] = useState(1);
    const [adding, setAdding] = useState(false);
    const addRef = useRef<HTMLButtonElement>(null);
    const { data, error, loading, retry } = useRequest<BetaResponse>(context, `/backoffice/law-suggestions/beta?page=${page}`, 'Não foi possível carregar o beta.');
    const action = useAction(context, retry, 'a lista de participantes');
    const close = () => {
        setAdding(false);
        addRef.current?.focus();
    };
    const end = async ({ id, company }: Participant) => {
        if (!await window.BackofficeDialog.confirm({ title: 'Encerrar a participação?', message: `${company.name} perde o destaque do beta e os lembretes. O acesso ao Law e a assinatura não mudam.`, confirmText: 'Encerrar participação' })) return;
        await action.run(`/backoffice/law-suggestions/beta/${id}/end`, { done: 'Participação encerrada.' });
    };

    return (
        <>
            <AreaHeader context={context} title="Beta do Law" description="Quem está no período de teste e o que está achando. Incluir aqui não libera acesso nem muda a assinatura.">
                <button ref={addRef} className="fs-btn fs-btn-primary" id="beta-add" type="button" aria-expanded={adding} onClick={() => { action.clear(); setAdding(true); }}>
                    <img src="/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png" alt="" />Incluir empresa
                </button>
            </AreaHeader>
            {action.notice && <Alert {...action.notice} />}
            {error ? <Panel id="beta-title" title="Participantes"><LoadError message={error} onRetry={retry} /></Panel>
                : !data ? <Panel id="beta-title" title="Participantes"><p className="backoffice-list-note" role="status">Carregando…</p></Panel> : (
                    <>
                        {adding && <AddForm companies={data.companies} action={action} onDone={close} onCancel={close} />}
                        <Panel id="beta-title" title="Participantes" subtitle="No Law, a empresa vê o destaque do beta e recebe um lembrete a cada quinzena para dizer o que está achando.">
                            {data.participants.length === 0 ? <Empty>Nenhuma empresa no beta ainda.</Empty> : (
                                <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
                                    <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="beta-title">
                                        <thead><tr><th className="backoffice-col--primary" scope="col">Empresa</th><th scope="col">Início</th><th scope="col">Fim</th><th scope="col">Situação</th><th className="backoffice-col--action" scope="col"><span className="fs-u-visually-hidden">Ações</span></th></tr></thead>
                                        <tbody>
                                            {data.participants.map((participant) => (
                                                <tr key={participant.id}>
                                                    <th className="backoffice-col--primary" scope="row" data-label="Empresa"><strong>{participant.company.name}</strong></th>
                                                    <td data-label="Início">{civilDay(participant.starts_on)}</td>
                                                    <td data-label="Fim">{civilDay(participant.ends_on)}</td>
                                                    <td data-label="Situação"><Status value={participant.state} labels={STATES} /></td>
                                                    <td className="backoffice-col--action" data-label="Ações">{participant.state !== 'encerrado' && <button className="backoffice-link" type="button" disabled={action.busy} aria-label={`Encerrar a participação de ${participant.company.name}`} onClick={() => void end(participant)}>Encerrar</button>}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </Panel>
                        <Panel id="beta-opinions" title={count(data.meta.total, 'opinião', 'opiniões')} subtitle="Da mais recente à mais antiga.">
                            {data.data.length === 0 ? <Empty>Nenhuma opinião recebida ainda.</Empty> : (
                                <ul className="backoffice-timeline">
                                    {data.data.map((opinion) => (
                                        <li key={opinion.id}>
                                            <time dateTime={opinion.created_at}>{moment(opinion.created_at)}</time>
                                            <div><strong><Status value={opinion.rating} labels={RATINGS} /></strong><span>{opinion.author ?? 'Conta removida'}, {opinion.company.name}</span>{opinion.comment && <span>{opinion.comment}</span>}</div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <Pagination label="Páginas de opiniões" meta={data.meta} loading={loading} onPage={setPage} />
                        </Panel>
                    </>
                )}
        </>
    );
}

function AddForm({ companies, action: { busy, run }, onDone, onCancel }: { companies: BetaResponse['companies']; action: Action; onDone: () => void; onCancel: () => void }) {
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void run('/backoffice/law-suggestions/beta', { body: Object.fromEntries(new FormData(event.currentTarget)), done: 'Empresa incluída no beta.', onDone });
    };
    return (
        <Panel id="beta-form-title" title="Incluir empresa no beta">
            {companies.length === 0 ? <Empty>Nenhuma empresa tem unidade ligada ao Law.</Empty> : (
                <form className="team-form" aria-labelledby="beta-form-title" onSubmit={submit}>
                    <label className="backoffice-field" htmlFor="beta-company">
                        <span>Empresa</span>
                        <select className="fs-form-select" id="beta-company" name="company_id" autoFocus required>
                            {companies.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                        </select>
                    </label>
                    <label className="backoffice-field" htmlFor="beta-start"><span>Início</span><input className="fs-form-control" id="beta-start" name="starts_on" type="date" required /></label>
                    <label className="backoffice-field" htmlFor="beta-end"><span>Fim do período gratuito</span><input className="fs-form-control" id="beta-end" name="ends_on" type="date" required /></label>
                    <div className="team-actions">
                        <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Incluir'}</button>
                        <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onCancel}>Cancelar</button>
                    </div>
                </form>
            )}
        </Panel>
    );
}
