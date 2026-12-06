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
  breakdown: 'Distribuição',
  table: 'Tabela',
};

const indicatorNames: { key: keyof LawAnalyticsCounts; label: string }[] = [
  { key: 'total', label: 'Tarefas' },
  { key: 'open', label: 'Abertas' },
  { key: 'overdue', label: 'Vencidas' },
  { key: 'dueSoon', label: 'Vencem hoje ou em até 3 dias' },
];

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
        <div className="analytics__menu">
          <button type="button" className="fs-btn" aria-expanded={menuOpen} aria-controls="analytics-display"
            onClick={() => setMenuOpen((open) => !open)}>
            Exibir
          </button>
          {menuOpen && (
            <div id="analytics-display" className="analytics__panel fs-card">
              <fieldset>
                <legend>Agrupar por</legend>
                {(Object.keys(dimensionNames) as LawAnalyticsDimension[]).map((dimension) => (
                  <label key={dimension} className="analytics__option">
                    <input type="radio" name="dimension" checked={layout.dimension === dimension}
                      onChange={() => saveLayout({ ...layout, dimension })} />
                    {dimensionNames[dimension]}
                  </label>
                ))}
              </fieldset>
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
        <div className="analytics__status">
          {saveFailed && <span role="alert" className="analytics__note">Não foi possível salvar a exibição.</span>}
          {report && <span className="analytics__stamp">Atualizado em {new Date(report.generatedAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}</span>}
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
        <div className="analytics__grid">
          {visible.map((widget) => (
            <section key={widget.id} className="analytics__card fs-card" aria-labelledby={`analytics-${widget.id}`}>
              <h2 id={`analytics-${widget.id}`}>{widgetNames[widget.id]}{widget.id !== 'indicators' && report.dimension ? ` por ${dimensionNames[layout.dimension].toLowerCase()}` : ''}</h2>
              {widget.id === 'indicators' && <Indicators counts={report.totals} />}
              {widget.id === 'breakdown' && <Breakdown report={report} />}
              {widget.id === 'table' && <DataTable report={report} />}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Indicators({ counts }: { counts: LawAnalyticsCounts | null }) {
  if (!counts) {
    return <p className="analytics__note">Totais ocultos: há um grupo com poucas tarefas. Remova o agrupamento para ver os totais.</p>;
  }
  return (
    <dl className="analytics__indicators">
      {indicatorNames.map(({ key, label }) => (
        <div key={key} className="analytics__indicator">
          <dt>{label}</dt>
          <dd>{counts[key].toLocaleString('pt-BR')}</dd>
        </div>
      ))}
    </dl>
  );
}

function Breakdown({ report }: { report: LawAnalyticsReport }) {
  const largest = Math.max(1, ...report.groups.map((g) => g.counts?.total ?? 0));
  if (!report.dimension || report.groups.length === 0) return <p className="analytics__note">Sem grupos para exibir.</p>;
  return (
    <ul className="analytics__bars">
      {report.groups.map((group) => (
        <li key={group.key} className="analytics__bar-row">
          <span className="analytics__bar-label">{group.label}</span>
          {group.counts ? (
            <>
              <span className="analytics__bar-track" aria-hidden="true">
                <span className="analytics__bar-fill" style={{ width: `${(group.counts.total / largest) * 100}%` }} />
              </span>
              <span className="analytics__bar-value">{group.counts.total.toLocaleString('pt-BR')}</span>
            </>
          ) : (
            <span className="analytics__bar-value analytics__note">Menos de {report.minimumGroupSize} tarefas (oculto)</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function DataTable({ report }: { report: LawAnalyticsReport }) {
  return (
    <div className="analytics__table-wrap">
      <table className="analytics__table">
        <caption>Tarefas por grupo; grupos com menos de {report.minimumGroupSize} tarefas têm contagens ocultas.</caption>
        <thead>
          <tr>
            <th scope="col">Grupo</th>
            <th scope="col">Tarefas</th>
            <th scope="col">Abertas</th>
            <th scope="col">Vencidas</th>
            <th scope="col">Vencem hoje ou em até {report.dueSoonDays} dias</th>
          </tr>
        </thead>
        <tbody>
          {report.groups.map((group) => (
            <tr key={group.key}>
              <th scope="row">{group.label}</th>
              {group.counts ? (
                <>
                  <td>{group.counts.total}</td>
                  <td>{group.counts.open}</td>
                  <td>{group.counts.overdue}</td>
                  <td>{group.counts.dueSoon}</td>
                </>
              ) : <td colSpan={4} className="analytics__note">Oculto por tamanho do grupo</td>}
            </tr>
          ))}
          <tr className="analytics__total">
            <th scope="row">Total</th>
            {report.totals ? (
              <>
                <td>{report.totals.total}</td>
                <td>{report.totals.open}</td>
                <td>{report.totals.overdue}</td>
                <td>{report.totals.dueSoon}</td>
              </>
            ) : <td colSpan={4} className="analytics__note">Oculto por tamanho de grupo</td>}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
