import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { moment } from '../shared/format';
import { LoadError, PageLink, Panel, Status } from '../shared/parts';
import type { Action } from '../shared/use-action';
import { useRequest } from '../shared/use-request';
import { CHOICES, KINDS, MODULES, STATUSES } from './format';
import type { Suggestion } from './types';

interface Props { context: PageContext; id: number; action: Action }

export function SuggestionRecord({ context, id, action }: Props) {
    const { data, error, loading, retry } = useRequest<{ suggestion: Suggestion }>(context, `/backoffice/law-suggestions/${id}`, 'Não foi possível abrir a sugestão.');
    const focused = useRef(false);
    useEffect(() => {
        if (!data || focused.current) return;
        focused.current = true;
        document.getElementById('suggestion-title')?.focus();
    }, [data]);
    if (error) return <Panel id="suggestion-title" title="Sugestão"><LoadError message={error} onRetry={retry} /></Panel>;
    if (!data) return <Panel id="suggestion-title" title="Sugestão"><p className="backoffice-list-note" role="status">Carregando…</p></Panel>;
    const { suggestion } = data;

    return (
        <Panel id="suggestion-title" title={suggestion.code} subtitle={suggestion.original.title} action={<Status value={suggestion.status} labels={STATUSES} />}>
            <dl className="backoffice-facts team-facts">
                <div><dt>Tipo</dt><dd>{KINDS[suggestion.kind]}<span>{MODULES[suggestion.module] ?? suggestion.module}</span></dd></div>
                <div><dt>Autor</dt><dd>{suggestion.author ?? 'Conta removida'}<span>{suggestion.unit ?? 'Unidade desligada'}</span></dd></div>
                <div><dt>Empresa</dt><dd><PageLink context={context} page="company-record" href="/backoffice/empresa" search={`?id=${encodeURIComponent(suggestion.company.id)}`} className="backoffice-link">{suggestion.company.name}</PageLink></dd></div>
                <div><dt>Enviada</dt><dd>{moment(suggestion.created_at)}</dd></div>
                <div><dt>Pessoas que precisam</dt><dd>{suggestion.votes}</dd></div>
                {suggestion.page_path && <div><dt>Tela</dt><dd>{suggestion.page_path}{suggestion.app_version && <span>Versão {suggestion.app_version}</span>}</dd></div>}
                {suggestion.handled_by && <div><dt>Última avaliação</dt><dd>{moment(suggestion.status_at)}<span>Por {suggestion.handled_by}</span></dd></div>}
            </dl>
            <p className="team-text"><strong>Texto original</strong>{`\n${suggestion.original.text}`}</p>
            {suggestion.merged_into && <p className="team-text">Unida à {suggestion.merged_into}. Salvar outra situação abaixo desfaz a união.</p>}
            <DecisionForm key={`${suggestion.status}|${suggestion.status_at}`} suggestion={suggestion} action={action} busy={action.busy || loading} onDone={retry} />
            {suggestion.status !== 'repetida' && <MergeForm suggestion={suggestion} action={action} onDone={retry} />}
        </Panel>
    );
}

function DecisionForm({ suggestion, action: { run }, busy, onDone }: { suggestion: Suggestion; action: Action; busy: boolean; onDone: () => void }) {
    const [status, setStatus] = useState(suggestion.status === 'repetida' ? 'recebida' : suggestion.status);
    const [published, setPublished] = useState(suggestion.published);
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? '').trim() || null;
        if (published && !suggestion.published && !await window.BackofficeDialog.confirm({
            title: 'Mostrar a todas as unidades?', confirmText: 'Mostrar a todos',
            message: 'O título e o texto públicos passam a aparecer para quem usa o Law em qualquer unidade. Confira se não citam pessoa, unidade ou processo.',
        })) return;
        await run(`/backoffice/law-suggestions/${suggestion.id}/decide`, {
            body: { status, published, public_title: text('public_title'), public_text: text('public_text'), reply: text('reply'), tracker_url: text('tracker_url') },
            done: 'Sugestão salva. O autor recebe o aviso no Law em até cinco minutos, quando a situação ou a resposta mudou.', onDone,
        });
    };

    return (
        <form className="team-form" aria-label={`Avaliar ${suggestion.code}`} onSubmit={(event) => void submit(event)}>
            <label className="backoffice-field" htmlFor="suggestion-status">
                <span>Situação</span>
                <select className="fs-form-select" id="suggestion-status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
                    {CHOICES.map((code) => <option key={code} value={code}>{STATUSES[code][0]}</option>)}
                </select>
            </label>
            <label className="backoffice-field" htmlFor="suggestion-public-title">
                <span>Título público</span>
                <input className="fs-form-control" id="suggestion-public-title" name="public_title" minLength={5} maxLength={120} defaultValue={suggestion.public_title ?? suggestion.original.title} required={published} />
            </label>
            <div className="backoffice-field">
                <label htmlFor="suggestion-public-text">Texto público</label>
                <textarea className="fs-form-control" id="suggestion-public-text" name="public_text" rows={5} minLength={10} maxLength={1000} defaultValue={suggestion.public_text ?? suggestion.original.text.slice(0, 1000)} required={published} aria-describedby="suggestion-public-hint" />
                <small id="suggestion-public-hint">Começa com o texto do autor. Retire nome de pessoa, unidade, processo e o que for reservado.</small>
            </div>
            <label className="fs-form-check" htmlFor="suggestion-published">
                <input className="fs-form-check-input" id="suggestion-published" type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} />
                <span className="fs-form-check-label">Mostrar a todas as unidades, sem o nome do autor</span>
            </label>
            <div className="backoffice-field">
                <label htmlFor="suggestion-reply">{status === 'rejeitada' ? 'Motivo da rejeição' : 'Resposta (opcional)'}</label>
                <textarea className="fs-form-control" id="suggestion-reply" name="reply" rows={3} minLength={10} maxLength={1000} defaultValue={suggestion.reply ?? ''} required={status === 'rejeitada'} aria-describedby="suggestion-reply-hint" />
                <small id="suggestion-reply-hint">Aparece junto da sugestão: para o autor e, se ela estiver visível a todos, para os demais.</small>
            </div>
            <label className="backoffice-field" htmlFor="suggestion-tracker">
                <span>Tarefa no Linear (opcional, só a equipe vê)</span>
                <input className="fs-form-control" id="suggestion-tracker" name="tracker_url" type="url" maxLength={300} placeholder="https://linear.app/…" defaultValue={suggestion.tracker_url ?? ''} />
            </label>
            <div className="team-actions"><button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Salvar avaliação'}</button></div>
        </form>
    );
}

function MergeForm({ suggestion, action: { busy, run }, onDone }: { suggestion: Suggestion; action: Action; onDone: () => void }) {
    const [open, setOpen] = useState(false);
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void run(`/backoffice/law-suggestions/${suggestion.id}/merge`, {
            body: { into: String(new FormData(event.currentTarget).get('into') ?? '').trim() }, done: 'Sugestões unidas. O autor passa a contar na sugestão principal.', onDone,
        });
    };
    if (!open) return <div className="team-actions"><button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => setOpen(true)}>Unir a outra igual</button></div>;
    return (
        <form className="team-form" aria-label={`Unir ${suggestion.code} a outra`} onSubmit={submit}>
            <div className="backoffice-field">
                <label htmlFor="suggestion-into">Código da sugestão principal</label>
                <input className="fs-form-control" id="suggestion-into" name="into" pattern="(SG-|sg-)?[0-9]{1,9}" placeholder="SG-0012" autoFocus required aria-describedby="suggestion-into-hint" />
                <small id="suggestion-into-hint">Esta sai da lista pública, e quem a pediu passa a contar na principal.</small>
            </div>
            <div className="team-actions">
                <button className="fs-btn fs-btn-primary" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Unir'}</button>
                <button className="fs-btn fs-btn-outline-primary" type="button" onClick={() => setOpen(false)}>Cancelar</button>
            </div>
        </form>
    );
}
