'use client';

import type {
  LawAnalyticsCounts,
  LawAnalyticsDimension,
  LawAnalyticsLayout,
  LawAnalyticsReport,
  LawAnalyticsWidgetId,
  LawWorkSpaceSummary,
} from '@fokus/contracts';
import { LAW_ANALYTICS_DEFAULT_LAYOUT } from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { lawApiBaseUrl, lawGet, lawSend } from '../../lib/law-api';
import { useLawSession } from '../session-context';

const dimensionNames: Record<LawAnalyticsDimension, string> = {
  stage: 'Etapa',
  taskType: 'Tipo de tarefa',
  dueWindow: 'Situação do prazo',
};

const widgetNames: Record<LawAnalyticsWidgetId, string> = {
  indicators: 'Indicadores',
  breakdown: 'Barras',
  table: 'Tabela',
};

type Filters = { createdFrom: string; createdTo: string };
/** Resultado de uma leitura; `report` nulo indica falha. Vale apenas para a chave que o gerou. */
type ReportResult = { key: string; report: LawAnalyticsReport | null };

function query(dimension: LawAnalyticsDimension, filters: Filters): string {
  const params = new URLSearchParams({ dimension });
  if (filters.createdFrom) params.set('createdFrom', filters.createdFrom);
  if (filters.createdTo) params.set('createdTo', filters.createdTo);
  return params.toString();
}

export function AnalyticsWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('work.read'));
  return (
    <PageShell className="tasks analytics">
      <header className="tasks-heading">
        <h1>Central analítica</h1>
        <p>Consultas agregadas da unidade. Nenhum indicador identifica servidor ou magistrada.</p>
      </header>
      {allowed ? <Analytics /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para consultar a central analítica</h2>
          <p>Esta tela depende da permissão de leitura de trabalho do módulo.</p>
        </section>
      )}
    </PageShell>
  );
}

function Analytics() {
  const [attempt, setAttempt] = useState(0);
  const [initFailed, setInitFailed] = useState(false);
  const [spaces, setSpaces] = useState<LawWorkSpaceSummary[] | null>(null);
  const [layout, setLayout] = useState<LawAnalyticsLayout>(LAW_ANALYTICS_DEFAULT_LAYOUT);
  const [layoutReady, setLayoutReady] = useState(false);
  const [filters, setFilters] = useState<Filters>({ createdFrom: '', createdTo: '' });
  const [result, setResult] = useState<ReportResult | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // Carrega espaço e layout; "Tentar novamente" repete esta leitura pela troca de `attempt`.
  useEffect(() => {
    let active = true;
    Promise.all([
      lawGet<LawWorkSpaceSummary[]>('/workspaces'),
      // Sem preferência salva (ou se ela não puder ser lida), a central abre no padrão.
      lawGet<LawAnalyticsLayout>('/me/view-preferences/analytics').catch(() => LAW_ANALYTICS_DEFAULT_LAYOUT),
    ])
      .then(([available, saved]) => {
        if (!active) return;
        setSpaces(available);
        setLayout(saved);
        setLayoutReady(true);
        setInitFailed(false);
      })
      .catch(() => { if (active) setInitFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  const space = spaces?.[0] ?? null;
  const path = space ? `/workspaces/${encodeURIComponent(space.id)}/analytics/report?${query(layout.dimension, filters)}` : null;

  useEffect(() => {
    if (path === null) return;
    const key = `${path}#${attempt}`;
    let active = true;
    lawGet<LawAnalyticsReport>(path).then(
      (report) => { if (active) setResult({ key, report }); },
      () => { if (active) setResult({ key, report: null }); },
    );
    return () => { active = false; };
  }, [path, attempt]);

  // Só vale o resultado da combinação atual: troca de período, dimensão ou espaço nunca mostra dados antigos.
  const requestKey = path === null ? null : `${path}#${attempt}`;
  const current = result !== null && result.key === requestKey ? result : null;
  const report = current?.report ?? null;
  const failed = current !== null && current.report === null;

  function retry() {
    setInitFailed(false);
    setResult(null);
    setAttempt((n) => n + 1);
  }

  // Gravações saem em fila, na ordem da interação: uma gravação antiga nunca sobrescreve a mais recente.
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());

  function saveLayout(next: LawAnalyticsLayout) {
    setLayout(next);
    setSaveFailed(false);
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => lawSend('PUT', '/me/view-preferences/analytics', next))
      .catch(() => setSaveFailed(true));
  }

  function moveWidget(index: number, step: -1 | 1) {
    const target = index + step;
    if (target < 0 || target >= layout.widgets.length) return;
    const widgets = [...layout.widgets];
    [widgets[index], widgets[target]] = [widgets[target], widgets[index]];
    saveLayout({ ...layout, widgets });
  }

  function toggleWidget(id: LawAnalyticsWidgetId) {
    saveLayout({ ...layout, widgets: layout.widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)) });
  }

  const exportHref = useMemo(() => (space && lawApiBaseUrl
    ? `${lawApiBaseUrl}/workspaces/${encodeURIComponent(space.id)}/analytics/report.csv?${query(layout.dimension, filters)}`
    : null), [space, layout.dimension, filters]);

  if (initFailed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a central analítica</h2>
        <p>Tente novamente em instantes. Se o problema continuar, a sessão pode ter expirado.</p>
        <button type="button" className="fs-btn" onClick={retry}>Tentar novamente</button>
      </section>
    );
  }
  if (!layoutReady || !spaces) return <p role="status" className="route-state">Carregando indicadores…</p>;
  if (!space) return <EmptyState title="Nenhum espaço de trabalho ativo">A unidade ainda não tem espaço de trabalho ativo.</EmptyState>;

  const visible = layout.widgets.filter((w) => w.visible);

  return (
    <>
      <div className="analytics__toolbar">
        <div role="group" aria-label="Agrupar por" className="analytics__tabs">
          {(Object.keys(dimensionNames) as LawAnalyticsDimension[]).map((dimension) => (
            <button type="button" key={dimension} aria-pressed={layout.dimension === dimension}
              onClick={() => saveLayout({ ...layout, dimension })}>Por {dimensionNames[dimension].toLowerCase()}</button>
          ))}
        </div>
        <div className="analytics__status">
          {saveFailed && <span role="alert" className="analytics__note">Não foi possível salvar a exibição.</span>}
          {report && <span className="analytics__stamp">Atualizado em {new Date(report.generatedAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}</span>}
        </div>
        <div className="analytics__menu">
          <button type="button" className="fs-btn" aria-expanded={menuOpen} aria-controls="analytics-display"
            onClick={() => setMenuOpen((open) => !open)}>
            Exibir
          </button>
          {menuOpen && (
            <div id="analytics-display" className="analytics__panel fs-card">
              <fieldset>
                <legend>Widgets</legend>
                {layout.widgets.map((widget, index) => (
                  <div key={widget.id} className="analytics__widget-row">
                    <label className="analytics__option">
                      <input type="checkbox" checked={widget.visible} onChange={() => toggleWidget(widget.id)} />
                      {widgetNames[widget.id]}
                    </label>
                    <button type="button" aria-label={`Mover ${widgetNames[widget.id]} para cima`}
                      disabled={index === 0} onClick={() => moveWidget(index, -1)}>↑</button>
                    <button type="button" aria-label={`Mover ${widgetNames[widget.id]} para baixo`}
                      disabled={index === layout.widgets.length - 1} onClick={() => moveWidget(index, 1)}>↓</button>
                  </div>
                ))}
              </fieldset>
              <fieldset>
                <legend>Período de criação</legend>
                <label className="analytics__option">De
                  <input type="date" value={filters.createdFrom} max={filters.createdTo || undefined}
                    onChange={(event) => setFilters({ ...filters, createdFrom: event.target.value })} />
                </label>
                <label className="analytics__option">Até
                  <input type="date" value={filters.createdTo} min={filters.createdFrom || undefined}
                    onChange={(event) => setFilters({ ...filters, createdTo: event.target.value })} />
                </label>
              </fieldset>
              {exportHref && <a className="fs-btn" href={exportHref} download>Exportar CSV auditado</a>}
            </div>
          )}
        </div>
      </div>

      {failed ? (
        <section className="route-state fs-card" role="alert">
          <h2>Não foi possível atualizar esta consulta</h2>
          <p>Os dados anteriores não são exibidos para o recorte selecionado.</p>
          <button type="button" className="fs-btn" onClick={retry}>Tentar novamente</button>
        </section>
      ) : !report ? <p role="status" className="route-state">Carregando indicadores…</p> : report.totals?.total === 0 ? (
        <EmptyState title="Nenhuma tarefa neste recorte">Ajuste o período ou as opções de exibição para ver outros dados.</EmptyState>
      ) : (
        <div className="analytics__layout">
          {(['breakdown', 'table'] as const).some((id) => visible.some((w) => w.id === id)) && (
            <section className="analytics__card fs-card" aria-label={`Tarefas por ${dimensionNames[layout.dimension].toLowerCase()}`}>
              <h2>Tarefas por {dimensionNames[layout.dimension].toLowerCase()}</h2>
              <GroupTable report={report} bars={visible.some((w) => w.id === 'breakdown')} counts={visible.some((w) => w.id === 'table')} />
            </section>
          )}
          {visible.some((w) => w.id === 'indicators') && (
            <section className="analytics__side" aria-label="Indicadores">
              <Indicators counts={report.totals} dueSoonDays={report.dueSoonDays} />
            </section>
          )}
        </div>
      )}
    </>
  );
}

function Indicators({ counts, dueSoonDays }: { counts: LawAnalyticsCounts | null; dueSoonDays: number }) {
  if (!counts) {
    return <p className="analytics__note fs-card analytics__card">Totais ocultos: há um grupo com poucas tarefas. Remova o agrupamento para ver os totais.</p>;
  }
  const share = counts.total > 0 ? Math.round((counts.overdue / counts.total) * 100) : 0;
  const cards: { label: string; value: number; sub?: string; tone?: string }[] = [
    { label: 'Tarefas', value: counts.total, sub: `${counts.open.toLocaleString('pt-BR')} abertas` },
    { label: 'Vencidas', value: counts.overdue, sub: `${share}% das tarefas`, tone: 'red' },
    { label: `Vencem hoje ou em até ${dueSoonDays} dias`, value: counts.dueSoon, tone: 'olive' },
  ];
  return (
    <dl className="analytics__indicators">
      {cards.map((card) => (
        <div key={card.label} className="analytics__indicator fs-card">
          <dt>{card.label}</dt>
          <dd className={card.tone ? `analytics__indicator--${card.tone}` : undefined}>{card.value.toLocaleString('pt-BR')}</dd>
          {card.sub && <small>{card.sub}</small>}
        </div>
      ))}
    </dl>
  );
}

const barColors = ['#3B1F5C', '#7A5BA6', '#9DA83F', '#B7BE7E', '#C9BEDB'];

/** Uma tabela só: a barra mostra a proporção do grupo e as colunas trazem as contagens. */
function GroupTable({ report, bars, counts }: { report: LawAnalyticsReport; bars: boolean; counts: boolean }) {
  if (!report.dimension || report.groups.length === 0) return <p className="analytics__note">Sem grupos para exibir.</p>;
  const largest = Math.max(1, ...report.groups.map((g) => g.counts?.total ?? 0));
  const span = (bars ? 1 : 0) + 1 + (counts ? 3 : 0);
  return (
    <div className="analytics__table-wrap">
      <table className="analytics__table">
        <thead>
          <tr>
            <th scope="col">Grupo</th>
            {bars && <th scope="col"><span className="analytics__sr">Proporção</span></th>}
            <th scope="col">Tarefas</th>
            {counts && <><th scope="col">Abertas</th><th scope="col">Vencidas</th><th scope="col">Em {report.dueSoonDays} dias</th></>}
          </tr>
        </thead>
        <tbody>
          {report.groups.map((group, index) => (
            <tr key={group.key}>
              <th scope="row">{group.label}</th>
              {group.counts ? (
                <>
                  {bars && (
                    <td className="analytics__bar-cell" aria-hidden="true">
                      <span className="analytics__bar-track">
                        <span className="analytics__bar-fill" style={{ width: `${(group.counts.total / largest) * 100}%`, background: barColors[index % barColors.length] }} />
                      </span>
                    </td>
                  )}
                  <td>{group.counts.total}</td>
                  {counts && (
                    <>
                      <td>{group.counts.open}</td>
                      <td className="analytics__indicator--red">{group.counts.overdue}</td>
                      <td className="analytics__indicator--olive">{group.counts.dueSoon}</td>
                    </>
                  )}
                </>
              ) : <td colSpan={span} className="analytics__note">Menos de {report.minimumGroupSize} tarefas (oculto)</td>}
            </tr>
          ))}
          {counts && (
            <tr className="analytics__total">
              <th scope="row">Total</th>
              {report.totals ? (
                <>
                  {bars && <td />}
                  <td>{report.totals.total}</td>
                  <td>{report.totals.open}</td>
                  <td>{report.totals.overdue}</td>
                  <td>{report.totals.dueSoon}</td>
                </>
              ) : <td colSpan={span} className="analytics__note">Oculto por tamanho de grupo</td>}
            </tr>
          )}
        </tbody>
      </table>
      <p className="analytics__note">Grupos com menos de {report.minimumGroupSize} tarefas têm contagens ocultas.</p>
    </div>
  );
}
