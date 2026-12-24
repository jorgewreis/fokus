import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, moment } from '../shared/format';
import { Empty, LoadError, PageLink, Panel } from '../shared/parts';
import { errorText, useRequest } from '../shared/use-request';
import { ChangesTable, Header, KEEPS, reach, replaceSearch, useReview } from './parts';
import type { CatalogChange, Review } from './types';

const DRAFT = 'rascunho';

interface Range { from: string; to: string }

export function Publications({ context }: { context: PageContext }) {
    const { data, error, loading, retry, choose } = useReview(context);
    const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
    const [range, setRange] = useState<Range | null>(() => {
        const params = new URLSearchParams(location.search);
        const [from, to] = [params.get('de'), params.get('para')];
        return from && to ? { from, to } : null;
    });

    const change = (code: string) => {
        setMessage(null);
        setRange(null);
        choose(code);
    };
    // Vindo do histórico, o foco vai para a comparação; ao trocar uma versão nela, continua no campo.
    const focusComparison = useRef(false);
    useEffect(() => {
        if (focusComparison.current) document.getElementById('catalog-compare-title')?.focus();
        focusComparison.current = false;
    }, [range]);
    const compare = (next: Range) => {
        if (data) replaceSearch({ produto: data.product.code, de: next.from, para: next.to });
        setRange(next);
    };

    return (
        <>
            <Header context={context} title="Publicações" description="O que muda na próxima versão, quem é afetado e o que as anteriores mudaram." review={data} onProduct={change} />
            {message && <div className={`fs-alert fs-alert-${message.tone}`} role={message.tone === 'danger' ? 'alert' : 'status'}><p>{message.text}</p></div>}
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <>
                        <NextPublication key={data.product.id} context={context} review={data} loading={loading} onResult={(result) => { setMessage(result); retry(); document.getElementById('catalog-next-title')?.focus(); }} />
                        {range && data.product.version && <Comparison key={data.fingerprint} context={context} review={data} range={range} onRange={compare} />}
                        <History review={data} onCompare={(next) => { focusComparison.current = true; compare(next); }} />
                    </>
                )}
        </>
    );
}

function NextPublication({ context, review, loading, onResult }: { context: PageContext; review: Review; loading: boolean; onResult: (message: { tone: 'success' | 'danger'; text: string }) => void }) {
    const { product, changes, blockers, impact, law_alerts: alerts } = review;
    const [publishing, setPublishing] = useState(false);
    const pending = changes.length > 0 || product.sales !== 'abertas';
    const canPublish = context.permissions.has('platform.catalog.publish');

    const publish = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (publishing) return;
        const form = new FormData(event.currentTarget);
        setPublishing(true);
        try {
            // A impressão digital da revisão: o servidor recusa se o catálogo mudou desde então.
            const response = await context.api.request<{ version: number; release_version: string | null }>(`/backoffice/catalog/${encodeURIComponent(product.id)}/publish`, {
                method: 'POST',
                body: { fingerprint: review.fingerprint, release_type: form.get('release_type'), reason: String(form.get('reason') ?? '').trim() },
            });
            if (!context.signal.aborted) onResult({ tone: 'success', text: `Catálogo publicado na versão ${response.release_version ?? `v${response.version}`}.` });
        } catch (reason) {
            if (!context.signal.aborted) onResult({ tone: 'danger', text: errorText(reason, 'Não foi possível publicar o catálogo.') });
        } finally {
            if (!context.signal.aborted) setPublishing(false);
        }
    };

    if (!pending) {
        return <Panel id="catalog-next-title" title="Próxima publicação"><Empty>Nada a publicar: o catálogo está igual à versão {product.release_version ?? product.version}.</Empty></Panel>;
    }
    return (
        <Panel id="catalog-next-title" title="Próxima publicação" subtitle={subtitle(review)}>
            {changes.length > 0 && <ChangesTable changes={changes} labelledBy="catalog-next-title" />}
            <div className="catalog-review">
                {changes.length > 0 && <p>{reach(impact)} {KEEPS}</p>}
                {alerts.length > 0 && <p><PageLink context={context} className="catalog-link" page="catalog-matrix" href="/backoffice/catalogo" search={`?produto=${encodeURIComponent(product.code)}`}>{count(alerts.length, 'alerta do Law', 'alertas do Law')}</PageLink> para conferir. Não {alerts.length === 1 ? 'impede' : 'impedem'} a publicação.</p>}
                {blockers.length > 0 ? (
                    <div className="fs-alert fs-alert-danger">
                        <p>Corrija antes de publicar:</p>
                        <ul>{blockers.map(({ message, item }) => <li key={`${item}:${message}`}>{item ? `${item}: ${message}` : message}</li>)}</ul>
                    </div>
                ) : !canPublish ? <p>O seu perfil consulta o catálogo, mas não publica.</p> : (
                    <form className="catalog-publish" onSubmit={(event) => void publish(event)}>
                        <fieldset className="release-choice">
                            <legend>Tipo de atualização</legend>
                            <label><input type="radio" name="release_type" value="minor" defaultChecked /><span><strong>Minor</strong><small>Compatível com o que já é vendido, como um texto ou um preço.</small></span></label>
                            <label><input type="radio" name="release_type" value="major" /><span><strong>Major</strong><small>Muda a oferta, como um plano que entra, sai ou troca de módulos.</small></span></label>
                        </fieldset>
                        <label className="catalog-field" htmlFor="catalog-reason">
                            <span>Motivo</span>
                            <textarea className="fs-form-control" id="catalog-reason" name="reason" rows={3} maxLength={1000} placeholder="Aparece no histórico de versões" />
                        </label>
                        <button className="fs-btn fs-btn-primary" type="submit" disabled={publishing || loading}>{publishing ? 'Publicando…' : `Publicar ${product.name}`}</button>
                    </form>
                )}
            </div>
        </Panel>
    );
}

const subtitle = ({ product: { sales, release_version: release, version }, changes }: Review) => {
    if (sales === 'sem_versao') return 'Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.';
    const since = changes.length ? `${count(changes.length, 'alteração', 'alterações')} desde a versão ${release ?? version}.` : `Mesmo conteúdo da versão ${release ?? version}.`;
    return sales === 'bloqueadas' ? `${since} Novas contratações ficam bloqueadas até publicar.` : since;
};

function History({ review: { publications, publications_total: total }, onCompare }: { review: Review; onCompare: (range: Range) => void }) {
    return (
        <Panel id="catalog-history-title" title="Versões publicadas" subtitle={total > publications.length ? `As ${publications.length} mais recentes de ${total.toLocaleString('pt-BR')}.` : undefined}>
            {publications.length === 0 ? <Empty>Nenhuma versão publicada.</Empty> : (
                <div className="fs-table-responsive backoffice-data-table">
                    <table className="fs-table fs-table-records fs-table-hover" aria-labelledby="catalog-history-title">
                        <thead>
                            <tr>
                                <th scope="col">Versão</th>
                                <th scope="col">Data</th>
                                <th scope="col">Quem publicou</th>
                                <th scope="col">Motivo</th>
                                <th className="backoffice-col--actions" scope="col"><span className="fs-u-visually-hidden">Ações</span></th>
                            </tr>
                        </thead>
                        <tbody>{publications.map(({ version, release_version: release, published_at: at, published_by: by, reason }, index) => {
                            const name = release ?? `v${version}`;
                            const previous = publications[index + 1];
                            return (
                                <tr key={version}>
                                    <th scope="row" data-label="Versão">{name}</th>
                                    <td data-label="Data">{moment(at)}</td>
                                    <td data-label="Quem publicou">{by ?? 'Não informado'}</td>
                                    <td data-label="Motivo">{reason ?? 'Não informado'}</td>
                                    <td className="backoffice-col--actions" data-label={previous && 'Ações'}>
                                        {previous && <button className="catalog-link" type="button" onClick={() => onCompare({ from: String(previous.version), to: String(version) })}>O que mudou<span className="fs-u-visually-hidden"> na versão {name}</span></button>}
                                    </td>
                                </tr>
                            );
                        })}</tbody>
                    </table>
                </div>
            )}
        </Panel>
    );
}

function Comparison({ context, review: { product, publications }, range, onRange }: { context: PageContext; review: Review; range: Range; onRange: (range: Range) => void }) {
    const path = `/backoffice/catalog/${encodeURIComponent(product.id)}/compare?${new URLSearchParams({ from: range.from, to: range.to })}`;
    const { data, error, loading, retry } = useRequest<{ changes: CatalogChange[] }>(context, path, 'Não foi possível comparar as versões.');

    const versions = publications.map(({ version, release_version: release }) => <option key={version} value={version}>{release ?? `v${version}`}</option>);
    return (
        <Panel id="catalog-compare-title" title="Comparar versões" action={(
            <div className="catalog-range">
                <label className="catalog-field" htmlFor="catalog-from"><span>De</span><select className="fs-form-select" id="catalog-from" value={range.from} onChange={(event) => onRange({ ...range, from: event.target.value })}>{versions}</select></label>
                <label className="catalog-field" htmlFor="catalog-to"><span>Com</span><select className="fs-form-select" id="catalog-to" value={range.to} onChange={(event) => onRange({ ...range, to: event.target.value })}><option value={DRAFT}>Rascunho</option>{versions}</select></label>
            </div>
        )}>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Comparando…</p>
                    : data.changes.length === 0 ? <Empty>Nenhuma diferença entre as duas.</Empty>
                        : <div aria-busy={loading}><ChangesTable changes={data.changes} labelledBy="catalog-compare-title" /></div>}
        </Panel>
    );
}
