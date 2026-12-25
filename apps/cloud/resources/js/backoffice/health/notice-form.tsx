import { type FormEvent, useState } from 'react';
import type { PageContext } from '../page-context';
import { civilDay, count } from '../shared/format';
import { LoadError, Panel } from '../shared/parts';
import type { Action } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { NOTICE_KINDS } from './format';
import type { LawNotice, NoticeCompany } from './types';

const LIMIT = 240;
/** O campo dá AAAA-MM-DDTHH:MM no horário de Brasília, que é também o do servidor: sem conta de fuso. */
const when = (value: string) => `${civilDay(value.slice(0, 10))}, ${value.slice(11, 16)}`;

interface Props { context: PageContext; action: Action; awaiting: string; onPublished: () => void; onCancel: () => void }

export function NoticeForm({ context, action: { busy, run }, awaiting, onPublished, onCancel }: Props) {
    const { data, error, retry } = useRequest<{ data: NoticeCompany[] }>(context, '/backoffice/law-notices/companies', 'Não foi possível carregar as empresas.');
    const [kind, setKind] = useState('manutencao');
    const [message, setMessage] = useState('');

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const value = (name: string) => String(form.get(name) ?? '');
        const [companyId, startsAt, endsAt] = [value('company_id'), value('starts_at'), value('ends_at')];
        const audience = data?.data.find(({ id }) => id === companyId)?.name ?? 'todas as empresas';
        const confirmed = await window.BackofficeDialog.confirm({
            title: 'Publicar este aviso no Law?', confirmText: 'Publicar aviso',
            message: `Quem usa o Law em ${audience} verá o aviso ${startsAt ? `de ${when(startsAt)}` : 'a partir de agora'} até ${when(endsAt)}. O texto não pode ser alterado depois; para corrigir, encerre e publique outro.`,
        });
        if (!confirmed) return;
        await run<{ notice: LawNotice }>('/backoffice/law-notices', {
            body: { kind, message, company_id: companyId || null, starts_at: startsAt || null, ends_at: endsAt },
            done: ({ notice }) => ({ tone: 'success', text: notice.awaiting_law ? `Aviso publicado no Cloud. ${awaiting}` : notice.state === 'agendado' ? 'Aviso agendado.' : 'Aviso publicado. Aparece no Law em até um minuto.' }),
            onDone: onPublished,
        });
    };

    return (
        <Panel id="health-notice-form-title" title="Novo aviso" subtitle="Escreva no texto o dia, a hora e o que muda para quem usa. Não inclua nome de pessoa nem dado de processo.">
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <form className="health-form" aria-labelledby="health-notice-form-title" onSubmit={(event) => void submit(event)}>
                        <label className="backoffice-field" htmlFor="health-notice-kind">
                            <span>Tipo</span>
                            <select className="fs-form-select" id="health-notice-kind" value={kind} onChange={(event) => setKind(event.target.value)} autoFocus>
                                {Object.entries(NOTICE_KINDS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                            </select>
                        </label>
                        <label className="backoffice-field" htmlFor="health-notice-company">
                            <span>Destino</span>
                            <select className="fs-form-select" id="health-notice-company" name="company_id">
                                <option value="">Todas as empresas</option>
                                {data.data.map(({ id, name, units }) => <option key={id} value={id}>{`${name} (${count(units, 'unidade', 'unidades')})`}</option>)}
                            </select>
                        </label>
                        <div className="backoffice-field health-form__wide">
                            <label htmlFor="health-notice-message">Texto</label>
                            <textarea className="fs-form-control" id="health-notice-message" rows={3} minLength={10} maxLength={LIMIT} value={message} onChange={(event) => setMessage(event.target.value)} aria-describedby="health-notice-count" required />
                            <small id="health-notice-count">{message.length} de {LIMIT} caracteres</small>
                        </div>
                        <div className="backoffice-field">
                            <label htmlFor="health-notice-start">Início (opcional)</label>
                            <input className="fs-form-control" id="health-notice-start" name="starts_at" type="datetime-local" aria-describedby="health-notice-start-hint" />
                            <small id="health-notice-start-hint">Em branco, começa ao publicar.</small>
                        </div>
                        <div className="backoffice-field">
                            <label htmlFor="health-notice-end">Fim</label>
                            <input className="fs-form-control" id="health-notice-end" name="ends_at" type="datetime-local" aria-describedby="health-notice-end-hint" required />
                            <small id="health-notice-end-hint">Horário de Brasília. Até 30 dias depois do início.</small>
                        </div>
                        <figure className="backoffice-field health-form__wide">
                            <figcaption>Como aparece no Law</figcaption>
                            <p className="health-band" data-kind={kind}><strong>{NOTICE_KINDS[kind]}.</strong> {message.trim() || 'O texto do aviso aparece aqui.'}</p>
                        </figure>
                        <div className="health-form__actions">
                            <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Publicar aviso'}</button>
                            <button className="fs-btn fs-btn-outline-primary" type="button" onClick={onCancel}>Cancelar</button>
                        </div>
                    </form>
                )}
        </Panel>
    );
}
