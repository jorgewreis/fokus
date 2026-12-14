'use client';

import type {
  LawAnalyticsCounts,
  LawAnalyticsDimension,
  LawAnalyticsLayout,
  LawAnalyticsReport,
  LawAnalyticsWidgetId,
  LawCentralHistory,
  LawWorkSpaceSummary,
} from '@fokus/contracts';
import { LAW_ANALYTICS_DEFAULT_LAYOUT, isLawAnalyticsLayout } from '@fokus/contracts';
import { EmptyState, KpiChange, LoadingState, PageShell, Sparkline } from '@fokus/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { lawApiBaseUrl, lawGet, lawSend } from '../../lib/law-api';
import { fetchWorkspaces } from '../../lib/law-query';
import { FloatingMenu } from '../floating-menu';
import { useLawSession } from '../session-context';
import { CardHead, Count, Donut, Pills, Ring, StackedColumns, Trend, percent, stagger, type Scope } from './charts';
import { StreamIcon } from '../stream-icon';
import { ChartExportMenu } from './chart-export-menu';
import { DeadlineMapCard } from './deadline-heatmap';

const dimensionNames: Record<LawAnalyticsDimension, string> = {
  stage: 'Etapa',
  taskType: 'Tipo de tarefa',
  dueWindow: 'Situação do prazo',
};

const widgetNames: Record<LawAnalyticsWidgetId, string> = {
  indicators: 'Indicadores',
  breakdown: 'Distribuição',
  share: 'Proporção',
  trend: 'Evolução',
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
  const menuRoot = useRef<HTMLDivElement>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [history, setHistory] = useState<LawCentralHistory | null>(null);
  const [range, setRange] = useState<14 | 30>(30);
  const [breakdownScope, setBreakdownScope] = useState<Scope>('all');
  const [shareScope, setShareScope] = useState<Scope>('open');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  // O menu Exibir fecha como os outros menus do app: Escape devolve o foco ao botão; clicar fora só fecha.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuRoot.current?.querySelector('button')?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!menuRoot.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);

  // Carrega espaço e layout; "Tentar novamente" repete esta leitura pela troca de `attempt`.
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchWorkspaces(),
      // Sem preferência salva (ou se ela não puder ser lida), a central abre no padrão.
      lawGet<LawAnalyticsLayout>('/me/view-preferences/analytics', isLawAnalyticsLayout).catch(() => LAW_ANALYTICS_DEFAULT_LAYOUT),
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

  // Retrato diário da unidade para a linha de evolução. Falha aqui não derruba o restante da tela.
  const trendVisible = layout.widgets.some((w) => w.id === 'trend' && w.visible);
  const spaceId = space?.id ?? null;
  useEffect(() => {
    if (spaceId === null || !trendVisible) return;
    let active = true;
    lawGet<LawCentralHistory>(`/workspaces/${encodeURIComponent(spaceId)}/central/history?days=70`)
      .then((value) => { if (active) setHistory(value); }, () => { if (active) setHistory(null); });
    return () => { active = false; };
  }, [spaceId, trendVisible, attempt]);

  // Tempo real: a cada 30 s a mesma consulta é lida de novo. Falha passageira mantém o que está na tela.
  useEffect(() => {
    if (path === null) return;
    const key = `${path}#${attempt}`;
    let active = true;
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      lawGet<LawAnalyticsReport>(path).then((report) => { if (active) setResult({ key, report }); }, () => undefined);
    }, LIVE_EVERY_MS);
    return () => { active = false; clearInterval(timer); };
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
  if (!layoutReady || !spaces) return <LoadingState variant="dashboard" label="Carregando indicadores…" />;
  if (!space) return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo">A unidade ainda não tem espaço de trabalho ativo.</EmptyState>;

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
          {report && <span className="analytics__stamp" key={report.generatedAt}><i className="analytics__live" aria-hidden="true" />Atualizado em {new Date(report.generatedAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}</span>}
        </div>
        <div className="analytics__menu" ref={menuRoot}>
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
                      disabled={index === 0} onClick={() => moveWidget(index, -1)}><StreamIcon name="Reorder-Up--Streamline-Ultimate.png" /></button>
                    <button type="button" aria-label={`Mover ${widgetNames[widget.id]} para baixo`}
                      disabled={index === layout.widgets.length - 1} onClick={() => moveWidget(index, 1)}><StreamIcon name="Reorder-Down--Streamline-Ultimate.png" /></button>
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
      ) : !report ? <LoadingState variant="kpis" label="Carregando indicadores…" /> : report.totals?.total === 0 ? (
        <EmptyState illustration="search" title="Nenhuma tarefa neste recorte">Ajuste o período ou as opções de exibição para ver outros dados.</EmptyState>
      ) : (
        <div className="analytics__dash">
          {visible.map((widget, index) => {
            const head = `analytics-${widget.id}`;
            const dim = dimensionNames[layout.dimension].toLowerCase();
            return (
              <section key={widget.id} style={stagger(index)} className={`analytics__card fs-card analytics__card--${widget.id}`} aria-labelledby={head}>
                {widget.id === 'indicators' && <h2 id={head} className="analytics__sr">Indicadores</h2>}
                {widget.id === 'breakdown' && (
                  <CardHead id={head} title={`Distribuição por ${dim}`} subtitle="Tarefas por situação do prazo em cada grupo">
                    <Pills label="Tarefas exibidas" value={breakdownScope} onChange={setBreakdownScope}
                      options={[{ id: 'all', name: 'Todas' }, { id: 'open', name: 'Abertas' }]} />
                  </CardHead>
                )}
                {widget.id === 'share' && (
                  <CardHead id={head} title="Situação do prazo" subtitle="Parcela de cada situação no total da unidade">
                    <Pills label="Base da proporção" value={shareScope} onChange={setShareScope}
                      options={[{ id: 'open', name: 'Abertas' }, { id: 'all', name: 'Todas' }]} />
                    {report.totals && <ChartExportMenu title="Situação do prazo" />}
                  </CardHead>
                )}
                {widget.id === 'trend' && (
                  <CardHead id={head} title="Evolução das vencidas" subtitle={`Retrato diário da unidade nos últimos ${range} dias`}>
                    <Pills label="Período" value={String(range) as '14' | '30'} onChange={(next) => setRange(next === '14' ? 14 : 30)}
                      options={[{ id: '14', name: '14 dias' }, { id: '30', name: '30 dias' }]} />
                    {history && <ChartExportMenu title="Evolução das vencidas" />}
                  </CardHead>
                )}
                {widget.id === 'table' && (
                  <CardHead id={head} title={`Detalhe por ${dim}`} subtitle="Contagem e proporção no prazo por grupo">
                    <div className="analytics__menu">
                      <FloatingMenu label="Mais opções da tabela" triggerClassName="analytics__more" triggerContent={<StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" />}
                        menuClassName="analytics__popover fs-card" menuRole="dialog" menuWidth={220}>
                        <label className="analytics__option">
                          <input type="checkbox" checked={onlyOverdue} onChange={() => setOnlyOverdue((v) => !v)} />
                          Só grupos com vencidas
                        </label>
                        {exportHref && <a href={exportHref} download>Exportar CSV auditado</a>}
                      </FloatingMenu>
                    </div>
                  </CardHead>
                )}
                {widget.id === 'indicators' && <Indicators report={report} history={history} />}
                {widget.id === 'breakdown' && <Breakdown report={report} scope={breakdownScope} />}
                {widget.id === 'share' && (report.totals
                  ? <Donut counts={report.totals} dueSoonDays={report.dueSoonDays} scope={shareScope} />
                  : <p className="analytics__note">Totais ocultos: há um grupo com poucas tarefas. Remova o agrupamento para ver a proporção.</p>)}
                {widget.id === 'trend' && (history ? <Trend days={history.days} range={range} />
                  : <p className="analytics__note">Histórico diário indisponível no momento.</p>)}
                {widget.id === 'table' && <DataTable report={report} onlyOverdue={onlyOverdue} />}
              </section>
            );
          })}
        </div>
      )}
      <DeadlineMapCard spaceId={space.id} index={visible.length} />
    </>
  );
}

const LIVE_EVERY_MS = 30_000;

const CUBES = 20;

/** Proporção em cubos: quantos dos 20 cubos acendem para a parte do total. Mostra só o que a contagem diz. */
function Share({ value, total, tone }: { value: number; total: number; tone: 'high' | 'alert' | 'soon' }) {
  const lit = total > 0 && value > 0 ? Math.max(1, Math.round((value / total) * CUBES)) : 0;
  return (
    <span className="analytics__cubes" aria-hidden="true">
      {Array.from({ length: CUBES }, (_, index) => <i key={index} className={index < lit ? `cube cube--${tone}` : 'cube cube--zero'} />)}
    </span>
  );
}

/** Variação das vencidas em 7 dias, lida do retrato diário. Nulo quando o histórico não cobre o intervalo. */
function weekDelta(history: LawCentralHistory | null): { delta: number; from: number } | null {
  if (!history) return null;
  const days = history.days.filter((d) => d.unit !== null);
  if (days.length < 2) return null;
  const last = days[days.length - 1];
  const before = days[Math.max(0, days.length - 8)];
  if (before === last) return null;
  return { delta: (last.unit?.overdue ?? 0) - (before.unit?.overdue ?? 0), from: before.unit?.overdue ?? 0 };
}

/** Frase calculada a partir dos próprios números, sem texto fixo sobre pessoas. */
function insightText(report: LawAnalyticsReport, week: ReturnType<typeof weekDelta>): string {
  const counts = report.totals;
  if (!counts) return 'Há grupos com poucas tarefas e seus números ficam ocultos. Remova o agrupamento para ver os totais.';
  const parts: string[] = [];
  if (counts.overdue === 0) parts.push(`Nenhuma tarefa vencida entre as ${counts.open} abertas.`);
  else {
    parts.push(`${counts.overdue} das ${counts.open} tarefas abertas estão vencidas (${percent(counts.overdue, counts.open)}%).`);
    const worst = report.groups.filter((g) => g.counts && g.counts.overdue > 0)
      .sort((a, b) => (b.counts?.overdue ?? 0) - (a.counts?.overdue ?? 0))[0];
    if (worst?.counts && report.groups.length > 1) parts.push(`A maior concentração está em ${worst.label} (${worst.counts.overdue} vencidas).`);
  }
  if (counts.dueSoon > 0) parts.push(`${counts.dueSoon} ${counts.dueSoon === 1 ? 'vence' : 'vencem'} hoje ou em até ${report.dueSoonDays} dias.`);
  if (week) parts.push(week.delta === 0 ? 'As vencidas não mudaram em 7 dias.' : `Em 7 dias as vencidas ${week.delta > 0 ? 'subiram' : 'caíram'} de ${week.from} para ${week.from + week.delta}.`);
  return parts.join(' ');
}

function Indicators({ report, history }: { report: LawAnalyticsReport; history: LawCentralHistory | null }) {
  const counts = report.totals;
  const dueSoonDays = report.dueSoonDays;
  if (!counts) {
    return <p className="analytics__note">Totais ocultos: há um grupo com poucas tarefas. Remova o agrupamento para ver os totais.</p>;
  }
  const week = weekDelta(history);
  // Vencidas da unidade nos últimos 30 dias gravados, para a sparkline do indicador.
  const overdueSeries = history ? history.days.slice(-30).map((day) => day.unit?.overdue ?? null) : undefined;
  const cards: { label: string; value: number; unit: string; context: string; tone: 'high' | 'alert' | 'soon'; alert?: boolean; change?: number; series?: (number | null)[] }[] = [
    { label: 'Tarefas', value: counts.total, unit: 'tarefas', context: `${counts.open} abertas · ${Math.max(0, counts.total - counts.open)} concluídas`, tone: 'high' },
    { label: 'Abertas', value: counts.open, unit: 'abertas', context: `${percent(counts.open, counts.total)}% do total da unidade`, tone: 'high' },
    { label: 'Vencidas', value: counts.overdue, unit: 'vencidas', context: `${percent(counts.overdue, counts.open)}% das abertas`, tone: 'alert', alert: true,
      change: week && week.delta !== 0 ? week.delta : undefined, series: overdueSeries },
    { label: 'Prazo próximo', value: counts.dueSoon, unit: `em ${dueSoonDays} dias`, context: `Hoje ou nos próximos ${dueSoonDays} dias`, tone: 'soon' },
  ];
  return (
    <>
      <dl className="analytics__indicators">
        {cards.map((card, index) => (
          <div key={card.label} className="analytics__indicator" style={stagger(index)} tabIndex={0}>
            <dt>{card.label}{card.change !== undefined && <KpiChange delta={card.change} period="7 dias" worseWhenUp />}</dt>
            <div className="analytics__indicator-row">
              <dd className={card.alert && card.value > 0 ? 'analytics__indicator--red' : undefined}>
                <Count value={card.value} /><small>{card.unit}</small>
              </dd>
              <Share value={card.value} total={counts.total} tone={card.tone} />
            </div>
            {card.series && <Sparkline values={card.series} label={`${card.label} nos últimos 30 dias`} />}
            <p className="analytics__ctx">{card.context}</p>
          </div>
        ))}
      </dl>
      <p className="analytics__insight" role="note">
        <StreamIcon name="Information-Circle--Streamline-Ultimate.png" size={16} />
        {insightText(report, week)}
      </p>
    </>
  );
}

/** Colunas empilhadas por situação do prazo, com legenda e tooltip. */
function Breakdown({ report, scope }: { report: LawAnalyticsReport; scope: Scope }) {
  if (!report.dimension || report.groups.length === 0) return <p className="analytics__note">Sem grupos para exibir.</p>;
  return <StackedColumns report={report} scope={scope} count={(value) => <Count value={value} />} />;
}

function DataTable({ report, onlyOverdue }: { report: LawAnalyticsReport; onlyOverdue: boolean }) {
  const groups = onlyOverdue ? report.groups.filter((g) => g.counts && g.counts.overdue > 0) : report.groups;
  const onTime = (counts: LawAnalyticsCounts) => percent(Math.max(0, counts.open - counts.overdue), counts.open);
  return (
    <div className="analytics__table-wrap">
      <table className="analytics__table">
        <caption className="analytics__sr">Tarefas por grupo; grupos com menos de {report.minimumGroupSize} tarefas têm contagens ocultas.</caption>
        <thead>
          <tr>
            <th scope="col">Grupo</th>
            <th scope="col">Tarefas</th>
            <th scope="col">Abertas</th>
            <th scope="col">Vencidas</th>
            <th scope="col">Em {report.dueSoonDays} dias</th>
            <th scope="col">No prazo</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, index) => (
            <tr key={group.key} style={stagger(index)}>
              <th scope="row">
                <i className={`central-dot${group.counts && group.counts.overdue > 0 ? ' central-dot--alert' : group.counts && group.counts.dueSoon > 0 ? ' central-dot--soon' : ''}`} aria-hidden="true" />
                {group.label}
              </th>
              {group.counts ? (
                <>
                  <td><Count value={group.counts.total} /></td>
                  <td><Count value={group.counts.open} /></td>
                  <td className={group.counts.overdue > 0 ? 'analytics__indicator--red' : undefined}><Count value={group.counts.overdue} /></td>
                  <td><Count value={group.counts.dueSoon} /></td>
                  <td className="analytics__ring-cell">{group.counts.open > 0
                    ? <><Ring value={onTime(group.counts)} /><span>{onTime(group.counts)}%</span></> : '—'}</td>
                </>
              ) : <td colSpan={5} className="analytics__note">Oculto por tamanho do grupo</td>}
            </tr>
          ))}
          {onlyOverdue && groups.length === 0 && (
            <tr><td colSpan={6} className="analytics__note">Nenhum grupo com vencidas.</td></tr>
          )}
          <tr className="analytics__total">
            <th scope="row">Total</th>
            {report.totals ? (
              <>
                <td><Count value={report.totals.total} /></td>
                <td><Count value={report.totals.open} /></td>
                <td><Count value={report.totals.overdue} /></td>
                <td><Count value={report.totals.dueSoon} /></td>
                <td className="analytics__ring-cell">{report.totals.open > 0
                  ? <><Ring value={onTime(report.totals)} /><span>{onTime(report.totals)}%</span></> : '—'}</td>
              </>
            ) : <td colSpan={5} className="analytics__note">Oculto por tamanho de grupo</td>}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
