import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { LoadError, Panel } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { Ticket, TicketCompany } from './types';
import type { Action } from '../shared/use-action';

interface Props { context: PageContext; companyId: string; unitId: string; entry: boolean; action: Action; onCreated: (id: number) => void; onCancel: () => void }

export function TicketForm({ context, companyId, unitId, entry, action: { busy, run }, onCreated, onCancel }: Props) {
    const { data, error, retry } = useRequest<{ data: TicketCompany[] }>(context, '/backoffice/support/companies', 'Não foi possível carregar as empresas.');
    const [company, setCompany] = useState(companyId);
    const units = data?.data.find(({ id }) => id === company)?.units ?? [];

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? '').trim();
        void run<{ ticket: Ticket }>('/backoffice/support/tickets', {
            body: { company_id: company, law_unit_id: text('law_unit_id') || null, subject: text('subject'), details: text('details') || null },
            done: 'Chamado aberto.', onDone: ({ ticket }) => onCreated(ticket.id),
        });
    };

    return (
        <Panel id="team-ticket-form-title" title="Abrir chamado" subtitle={`${entry ? 'O Law só abre com um chamado. Registre o que vai atender e, em seguida, confirme a entrada.' : 'Registre quem pediu ajuda e o que acontece.'} Não inclua dados de processo, senha ou documento.`}>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <form className="team-form" aria-labelledby="team-ticket-form-title" onSubmit={submit}>
                        <label className="backoffice-field" htmlFor="team-ticket-company">
                            <span>Empresa</span>
                            <select className="fs-form-select" id="team-ticket-company" name="company_id" value={company} onChange={(event) => setCompany(event.target.value)} autoFocus={!unitId} required>
                                <option value="">Escolha a empresa</option>
                                {data.data.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                            </select>
                        </label>
                        <label className="backoffice-field" htmlFor="team-ticket-unit">
                            <span>Unidade</span>
                            <select key={company} className="fs-form-select" id="team-ticket-unit" name="law_unit_id" defaultValue={company === companyId ? unitId : ''} disabled={units.length === 0}>
                                <option value="">{company && units.length === 0 ? 'Sem unidades cadastradas' : 'Nenhuma unidade específica'}</option>
                                {units.map(({ id, name, linked }) => <option key={id} value={id}>{linked ? name : `${name} (sem ligação com o Law)`}</option>)}
                            </select>
                        </label>
                        <label className="backoffice-field" htmlFor="team-ticket-subject"><span>Assunto</span><input className="fs-form-control" id="team-ticket-subject" name="subject" minLength={5} maxLength={160} autoComplete="off" autoFocus={Boolean(unitId)} required /></label>
                        <label className="backoffice-field" htmlFor="team-ticket-details"><span>Descrição (opcional)</span><textarea className="fs-form-control" id="team-ticket-details" name="details" rows={4} maxLength={2000} /></label>
                        <div className="team-actions">
                            <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : entry ? 'Abrir chamado e continuar' : 'Abrir chamado'}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onCancel}>Cancelar</button>
                        </div>
                    </form>
                )}
        </Panel>
    );
}
