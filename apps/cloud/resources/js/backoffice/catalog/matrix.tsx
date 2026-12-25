import type { PageContext } from '../page-context';
import { count, day, money } from '../shared/format';
import { Empty, LoadError, Metric, PageLink, Panel, Status } from '../shared/parts';
import { Header, KEEPS, reach, SITUATIONS, useReview } from './parts';
import type { CatalogModule, LawAlert, Review } from './types';

export function Matrix({ context }: { context: PageContext }) {
    const { data, error, loading, retry, choose } = useReview(context);
    const search = data ? `?produto=${encodeURIComponent(data.product.code)}` : '';
    const version = data?.product.version;
    return (
        <>
            <Header context={context} title="Módulos por plano" description="O que cada plano vende e o que ele libera no produto." review={data} onProduct={choose}>
                {version && <PageLink context={context} className="fs-btn fs-btn-outline-primary" page="catalog-publications" href="/backoffice/publicacoes" search={`${search}&de=${version}&para=rascunho`}>Comparar versões</PageLink>}
                <PageLink context={context} className="fs-btn fs-btn-primary" page="catalog-publications" href="/backoffice/publicacoes" search={search}>Revisar e publicar</PageLink>
            </Header>
            {error ? <LoadError message={error} onRetry={retry} />
                : !data ? <p className="backoffice-list-note" role="status">Carregando…</p> : (
                    <>
                        <Notice review={data} />
                        <Totals review={data} />
                        <Panel id="catalog-matrix-title" title={`${data.product.name}: módulos por plano`} subtitle="Como está no rascunho, com o que ainda não foi publicado.">
                            {data.modules.length === 0 ? <Empty>Nenhum módulo cadastrado neste produto.</Empty> : <ModulesTable review={data} loading={loading} />}
                        </Panel>
                        {data.law_alerts.length > 0 && (
                            <Panel id="catalog-law-title" title="Conferência com o Law" subtitle="Não impede a publicação, mas a unidade não recebe o que o plano promete.">
                                <ul className="catalog-alerts">{alertLines(data.law_alerts)}</ul>
                            </Panel>
                        )}
                    </>
                )}
        </>
    );
}

/** Uma linha por código que o Law não conhece, com os módulos que o usam, e uma por dependência que falta num plano. */
function alertLines(alerts: LawAlert[]) {
    const unknown = new Map<string, string[]>();
    for (const alert of alerts) {
        if (alert.kind === 'sem_correspondencia') unknown.set(alert.code, [...(unknown.get(alert.code) ?? []), alert.module]);
    }
    return [
        ...[...unknown].map(([code, modules]) => <li key={code}>O código <code>{code}</code> não corresponde a nenhum módulo do Law, e quem contrata não recebe nada dele lá: {modules.join(', ')}.</li>),
        ...alerts.filter((alert) => alert.kind === 'falta_dependencia').map(({ plan, module, requires }) => <li key={`${plan}:${module}:${requires}`}>No plano {plan}, falta {requires}: sem ele, o Law bloqueia {module}.</li>),
    ];
}

/** Só aparece quando há o que fazer: catálogo publicado e sem alterações não tem aviso. */
function Notice({ review: { product, changes, impact } }: { review: Review }) {
    const state = {
        abertas: null,
        bloqueadas: 'Enquanto a nova versão não for publicada, novas contratações ficam bloqueadas.',
        sem_versao: 'Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.',
        produto_inativo: 'O produto está pausado: ninguém consegue contratá-lo.',
    }[product.sales];
    if (!state && changes.length === 0) return null;
    return (
        <div className="fs-alert fs-alert-warning catalog-notice">
            <p>
                {changes.length > 0 && <><strong>Rascunho com {count(changes.length, 'alteração', 'alterações')}.</strong> {reach(impact)} </>}
                {state}
                {changes.length > 0 && ` ${KEEPS}`}
            </p>
        </div>
    );
}

function Totals({ review: { product, changes, impact, law_alerts: alerts, modules } }: { review: Review }) {
    return (
        <dl className="backoffice-metrics">
            <Metric label="Versão publicada" value={product.release_version ?? (product.version ? `v${product.version}` : 'Nenhuma')} note={product.published_at ? `em ${day(product.published_at)}` : 'ainda não publicada'} />
            <Metric label="Alterações no rascunho" value={changes.length.toLocaleString('pt-BR')} note={impact.price_changes ? `${count(impact.price_changes, 'plano muda', 'planos mudam')} de preço` : 'nenhum plano muda de preço'} />
            <Metric label="Empresas afetadas" value={impact.companies.toLocaleString('pt-BR')} note={modules.some(({ law }) => law) ? count(impact.law_units, 'unidade do Law', 'unidades do Law') : 'com contrato do que muda'} />
            {modules.some(({ law }) => law) && <Metric label="Alertas do Law" value={alerts.length.toLocaleString('pt-BR')} note="códigos e dependências" />}
        </dl>
    );
}

function ModulesTable({ review: { plans, modules }, loading }: { review: Review; loading: boolean }) {
    const withLaw = modules.some(({ law }) => law);
    return (
        <div className="fs-table-responsive backoffice-data-table" aria-busy={loading}>
            <table className="fs-table fs-table-records fs-table-hover backoffice-matrix" aria-labelledby="catalog-matrix-title">
                <thead>
                    <tr>
                        <th className="backoffice-col--primary" scope="col">Módulo</th>
                        {plans.map((plan) => (
                            <th key={plan.id} className="backoffice-matrix__cell" scope="col">
                                <span>{plan.name}</span>
                                <small>{plan.status === 'ativo' ? money(plan.monthly_amount) : 'Pausado'}</small>
                            </th>
                        ))}
                        {withLaw && <th scope="col">O que libera no Law</th>}
                        <th className="backoffice-col--status" scope="col">Situação</th>
                    </tr>
                </thead>
                <tbody>{modules.map((module) => (
                    <tr key={module.id}>
                        <th className="backoffice-col--primary" scope="row" data-label="Módulo">
                            <strong>{module.name}</strong>
                            <small className="backoffice-mono">{module.code}</small>
                            {module.requires.length > 0 && <small>Depende de {module.requires.join(', ')}</small>}
                        </th>
                        {plans.map((plan) => {
                            const included = module.plan_ids.includes(plan.id);
                            return <td key={plan.id} className="backoffice-matrix__cell" data-label={plan.name} data-included={included}>{included ? 'Incluído' : <>Não<span className="fs-u-visually-hidden"> incluído</span></>}</td>;
                        })}
                        {withLaw && <td data-label="O que libera no Law">{module.law && <LawModule law={module.law} />}</td>}
                        <td className="backoffice-col--status" data-label="Situação"><Status value={module.situation} labels={SITUATIONS} /></td>
                    </tr>
                ))}</tbody>
            </table>
        </div>
    );
}

function LawModule({ law }: { law: NonNullable<CatalogModule['law']> }) {
    if (law.status === 'sem_correspondencia') return <Status value={law.status} labels={{ sem_correspondencia: ['Sem correspondência', 'danger'] }} />;
    if (law.status === 'portal') return <span className="catalog-muted">Law de advocacia, no portal</span>;
    return <div><strong>{law.name}</strong>{law.requires.length > 0 && <small>Exige {law.requires.join(', ')}</small>}</div>;
}
