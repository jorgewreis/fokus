'use client';

import { tipProps } from '../hint-layer';
import { EXPEDITION_PRIORITIES, LAW_ALL_SPACES, LAW_HOME_FILTER_KEYS, LAW_HOME_TITLE_MAX, type ExpeditionPriority, type LawHomeCardFilter, type LawHomeCardId, type LawPeopleSummary, type LawProcessSummary, type LawSystemSummary } from '@fokus/contracts';
import dynamic from 'next/dynamic';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { lawQuery, taskCatalogQuery, useWorkspaces } from '../../lib/law-query';
import { mergeByCode, spaceBase } from '../../lib/space-scope';
import { Count } from '../analytics/chart-basics';
import { DeadlinesWidget, ExpeditionsWidget, KpiWidget, PendenciesWidget } from '../central/central-widgets';
import { CENTRAL_LIVE_EVERY_MS } from '../central/use-central-deadlines';
import { FloatingMenu } from '../floating-menu';
import { priorityLabels } from '../tasks/format';
import { useTaskList } from '../tasks/use-task-list';
import { HOME_CARDS } from './home-catalog';
import { documentLabels } from '../pessoas/person-format';
import { filterQuery, isFilterable, summaryFilterQuery } from './home-layout';
import { LoadingState } from '@fokus/ui';
import { IndicatorBody } from './home-indicators';

// Os blocos e o CSS deles chegam sob demanda: só quem os tem no painel os carrega.
const loadBlocks = () => import('./home-blocks').then((module) => module.BlockBody);
const BlockBody = dynamic(loadBlocks, { loading: () => <LoadingState variant="lines" label="Carregando…" /> });

type Load<T> = { status: 'idle' } | { status: 'loading' } | { status: 'failed' } | { status: 'ready'; value: T };
type Summaries = { processes: Load<LawProcessSummary>; people: Load<LawPeopleSummary>; system: Load<LawSystemSummary> };
const SummaryContext = createContext<Summaries>({ processes: { status: 'idle' }, people: { status: 'idle' }, system: { status: 'idle' } });

function useSummary<T>(path: string, wanted: boolean): Load<T> {
  const query = useQuery({ ...lawQuery<T>(path), enabled: wanted });
  if (!wanted) return { status: 'idle' };
  // Pedido ainda não respondido (ou cartão recém-adicionado): aparece como carregando.
  if (query.isSuccess) return { status: 'ready', value: query.data };
  return query.isError ? { status: 'failed' } : { status: 'loading' };
}

/** Lê os resumos de Processos, Pessoas e Sistema só se algum cartão deles estiver no painel (o servidor aplica as permissões). */
export function SummaryProvider({ processes, people, system, children }: { processes: boolean; people: boolean; system: boolean; children: ReactNode }) {
  const processSummary = useSummary<LawProcessSummary>('/processes/summary', processes);
  const peopleSummary = useSummary<LawPeopleSummary>('/people/summary', people);
  const systemSummary = useSummary<LawSystemSummary>('/authorization/summary', system);
  return <SummaryContext.Provider value={{ processes: processSummary, people: peopleSummary, system: systemSummary }}>{children}</SummaryContext.Provider>;
}

/** Texto do filtro do cartão, para o selo e a descrição do número; vazio sem filtro. */
const FilterTextContext = createContext<string>('');

function Kpi({ load, value, unit, context, alert }: { load: Load<unknown>; value: number | null; unit: string; context: string; alert?: boolean }) {
  const filterText = useContext(FilterTextContext);
  if (load.status === 'failed') return <p className="central-note" role="alert">Não foi possível carregar.</p>;
  if (value === null) return <LoadingState variant="lines" label="Carregando…" />;
  return (
    <div className="central-kpi">
      <div className="central-kpi__main">
        <p className={`central-kpi__value${alert && value > 0 ? ' central-kpi__value--alert' : ''}`}><Count value={value} /><small>{unit}</small></p>
        {filterText
          ? <p className="central-kpi__ctx home-card__filterctx"><span className="home-card__badge">Filtrado</span><span data-tip={filterText}>{filterText}</span></p>
          : <p className="central-kpi__ctx"><span>{context}</span></p>}
      </div>
    </div>
  );
}

type FilterCatalog = { taskTypes: { code: string; name: string }[]; stages: { code: string; name: string }[] };
type SpaceCatalog = { taskTypes?: { code: string; name: string }[]; workflow?: { stages?: { code: string; name: string }[] } };

/**
 * Tipos e etapas da unidade, para os nomes e para as opções do filtro. Os cartões leem todos os espaços da unidade
 * (REI-830), e o catálogo é de cada espaço: são lidos os de todos e juntados pelo código.
 */
function useFilterCatalog(base: string | null): FilterCatalog | null {
  const spaces = useWorkspaces();
  const aggregate = base === `/workspaces/${LAW_ALL_SPACES}`;
  const bases = base === null ? [] : aggregate ? (spaces.data ?? []).map((space) => spaceBase(space.id)) : [base];
  // A mesma chave da Gestão de Expedições: o catálogo de cada espaço é lido uma vez para as duas telas.
  const catalogs = useQueries({ queries: bases.map((path) => taskCatalogQuery<SpaceCatalog>(path)) });
  if (bases.length === 0 || catalogs.some((item) => !item.data)) return null;
  const loaded = catalogs.map((item) => item.data!);
  return { taskTypes: mergeByCode(loaded.map((item) => item.taskTypes)), stages: mergeByCode(loaded.map((item) => item.workflow?.stages)) };
}

const FILTER_UNIT: Record<string, { unit: string; context: string }> = {
  'exp.mine': { unit: 'abertas', context: 'sob sua responsabilidade' },
  'exp.overdue': { unit: 'vencidas', context: 'com prazo antes de hoje' },
  'exp.dueToday': { unit: 'hoje', context: 'com prazo no dia' },
  'exp.pendingConfirmation': { unit: 'a aceitar', context: 'atribuições pendentes' },
};

/** Texto do filtro com os nomes legíveis: "Tipo: Mandado · Prioridade: Alta · Etapa: Em análise". */
export function describeFilter(filter: LawHomeCardFilter, catalog: FilterCatalog | null = null): string {
  return [
    filter.type && `Tipo: ${catalog?.taskTypes.find((item) => item.code === filter.type)?.name ?? filter.type}`,
    filter.priority && `Prioridade: ${priorityLabels[filter.priority as ExpeditionPriority] ?? filter.priority}`,
    filter.stage && `Etapa: ${catalog?.stages.find((item) => item.code === filter.stage)?.name ?? filter.stage}`,
    filter.situation && `Situação: ${filter.situation}`,
    filter.class && `Classe: ${filter.class}`,
    filter.document && `Documento: ${documentLabels[filter.document]}`,
  ].filter(Boolean).join(' · ');
}

/** O número do cartão contado só entre as tarefas que passam pelo filtro; relê a cada 30 s como os demais. */
function FilteredKpi({ id, base, filter }: { id: LawHomeCardId; base: string; filter: LawHomeCardFilter }) {
  const { list, error, reload } = useTaskList(`${base}/tasks?${filterQuery(id, filter)}`);
  const catalog = useFilterCatalog(base);
  useEffect(() => {
    const timer = window.setInterval(reload, CENTRAL_LIVE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [reload]);
  if (error === 'forbidden') return <p className="central-note">Sem permissão.</p>;
  if (error === 'failed' && !list) return <p className="central-note" role="alert">Não foi possível carregar.</p>;
  if (!list) return <LoadingState variant="lines" label="Carregando…" />;
  const { unit } = FILTER_UNIT[id];
  return (
    <div className="central-kpi">
      <div className="central-kpi__main">
        <p className={`central-kpi__value${id === 'exp.overdue' && list.total > 0 ? ' central-kpi__value--alert' : ''}`}><Count value={list.total} /><small>{unit}</small></p>
        <p className="central-kpi__ctx home-card__filterctx"><span className="home-card__badge">Filtrado</span><span data-tip={describeFilter(filter, catalog)}>{describeFilter(filter, catalog)}</span></p>
      </div>
    </div>
  );
}

/** Cartão de Processos ou de Pessoas com filtro: o mesmo cartão, lendo um resumo contado só entre o que passa pelo filtro. */
function FilteredSummaryCard({ id, base, baseNote, filter }: { id: LawHomeCardId; base: string | null; baseNote: string | null; filter: LawHomeCardFilter }) {
  const outer = useContext(SummaryContext);
  const query = summaryFilterQuery(id, filter);
  const processes = useSummary<LawProcessSummary>(`/processes/summary?${query}`, id.startsWith('proc.'));
  const people = useSummary<LawPeopleSummary>(`/people/summary?${query}`, id.startsWith('pes.'));
  return (
    <SummaryContext.Provider value={{ ...outer, processes: id.startsWith('proc.') ? processes : outer.processes, people: id.startsWith('pes.') ? people : outer.people }}>
      <FilterTextContext.Provider value={describeFilter(filter)}>
        <CardBody id={id} base={base} baseNote={baseNote} />
      </FilterTextContext.Provider>
    </SummaryContext.Provider>
  );
}

/** O conteúdo de um cartão. Os de Expedições leem do mesmo provedor da Central, por isso exigem `base`. */
export function CardBody({ id, base, baseNote, filter }: { id: LawHomeCardId; base: string | null; baseNote: string | null; filter?: LawHomeCardFilter }) {
  const { processes, people, system } = useContext(SummaryContext);
  const proc = processes.status === 'ready' ? processes.value : null;
  const pes = people.status === 'ready' ? people.value : null;
  const sis = system.status === 'ready' ? system.value : null;
  // Os cartões de Expedições leem do provedor da Central, que só existe com um espaço de trabalho.
  if (id.startsWith('exp.') && !base) return baseNote === null ? <LoadingState variant="lines" label="Carregando…" /> : <p className="central-note" role="status">{baseNote}</p>;
  if (filter && isFilterable(id)) {
    return id.startsWith('exp.') ? <FilteredKpi id={id} base={base!} filter={filter} /> : <FilteredSummaryCard id={id} base={base} baseNote={baseNote} filter={filter} />;
  }
  switch (id) {
    // Desenhados pelo IndicatorBody e pelo BlockBody, com moldura própria.
    case 'proc.active': case 'exp.dueSoon': case 'proc.hearings': case 'exp.signatures':
    case 'proc.movements': case 'proc.situations': case 'exp.nextDeadlines': case 'proc.agenda': return null;
    case 'exp.mine': return <KpiWidget kind="mine" />;
    case 'exp.overdue': return <KpiWidget kind="overdue" />;
    case 'exp.dueToday': return <KpiWidget kind="dueToday" />;
    case 'exp.pendingConfirmation': return <KpiWidget kind="pendingConfirmation" />;
    case 'exp.deadlines': return <DeadlinesWidget base={base!} />;
    case 'exp.pendencies': return <PendenciesWidget base={base!} />;
    case 'exp.expeditions': return <ExpeditionsWidget />;
    case 'proc.total': return <Kpi load={processes} value={proc?.total ?? null} unit={proc && proc.recent > 0 ? `+${proc.recent} no mês` : 'na unidade'} context="Cadastrados na unidade" />;
    case 'proc.withNews': return <Kpi load={processes} value={proc?.withNews ?? null} unit="não vistos" context="Com movimentação nova" alert />;
    case 'proc.noSituation': return <Kpi load={processes} value={proc?.noSituation ?? null} unit="a consultar" context="Sem situação nem andamento" />;
    case 'proc.restricted': return <Kpi load={processes} value={proc?.restricted ?? null} unit="sem consulta externa" context="Sigilo 2 ou mais" />;
    case 'proc.prescription': return <Kpi load={processes} value={proc?.prescription ? proc.prescription.expired + proc.prescription.high : null} unit={proc?.prescription ? `${proc.prescription.medium} em risco médio` : 'por imputação'} context="Prazo vencido pela conta ou risco alto" alert />;
    case 'proc.idle': return <Kpi load={processes} value={proc?.idle?.attention ?? null} unit={proc?.idle ? `${proc.idle.over} além do limite` : 'sem ato do juiz'} context="Sem despacho, decisão ou sentença" alert />;
    case 'pes.total': return <Kpi load={people} value={pes?.total ?? null} unit="na unidade" context="Contatos" />;
    case 'pes.natural': return <Kpi load={people} value={pes?.natural ?? null} unit="contatos e partes" context="Físicas cadastradas" />;
    case 'pes.legal': return <Kpi load={people} value={pes?.legal ?? null} unit="empresas e órgãos" context="Jurídicas cadastradas" />;
    case 'pes.recent': return <Kpi load={people} value={pes?.recent ?? null} unit="últimos 30 dias" context="Cadastradas nos últimos 30 dias" />;
    case 'sis.members': return <Kpi load={system} value={sis?.members ?? null} unit="na unidade" context="Com acesso ativo" />;
    case 'sis.suspended': return <Kpi load={system} value={sis?.suspended ?? null} unit="suspensos" context="Sem acesso no momento" />;
    case 'sis.withoutCpf': return <Kpi load={system} value={sis?.withoutCpf ?? null} unit="a vincular" context="Ativos sem CPF vinculado" alert />;
    case 'sis.profiles': return <Kpi load={system} value={sis?.profiles ?? null} unit="perfis" context="Padrão e criados pela unidade" />;
    case 'sis.accessChanges': return <Kpi load={system} value={sis?.accessChanges ?? null} unit="nos últimos 7 dias" context="Alterações de perfis e usuários" />;
  }
}

const MODULE_LETTER: Record<string, string> = { 'Expedições': 'E', Processos: 'P', Pessoas: 'C', Sistema: 'S' };

type HomeCardProps = {
  id: LawHomeCardId;
  base: string | null;
  baseNote: string | null;
  /** Título dado pelo usuário, se houver. */
  title?: string;
  /** Filtro do usuário (só nos cartões de número de Expedições). */
  filter?: LawHomeCardFilter;
  /** A chefia travou o cartão: ninguém o remove. */
  locked: boolean;
  /** Falso enquanto a trava ainda não foi salva no padrão: a API recusaria a remoção. */
  removable: boolean;
  /** Quem gere o padrão da unidade vê o cadeado e pode trocá-lo. */
  canManage: boolean;
  canEdit: boolean;
  onRemove: (id: LawHomeCardId) => void;
  onRename: (id: LawHomeCardId, title: string) => void;
  onToggleLock: (id: LawHomeCardId) => void;
  onFilter: (id: LawHomeCardId, filter: LawHomeCardFilter | null) => void;
};

/** A moldura de todo cartão: o cabeçalho é a alça de arrastar e leva a etiqueta do módulo e os botões de renomear, travar e remover. */
export function HomeCard({ id, base, baseNote, title, filter, locked, removable, canManage, canEdit, onRemove, onRename, onToggleLock, onFilter }: HomeCardProps) {
  const info = HOME_CARDS[id];
  const shown = title ?? info.title;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(shown);
  const finish = (save: boolean) => {
    setEditing(false);
    if (save && draft.trim() !== shown) onRename(id, draft);
  };
  const tools = (
    <>
      {locked && !canManage && <span className="home-card__lock" role="img" aria-label="Cartão fixado pela chefia" {...tipProps('Fixado pela chefia')}>🔒</span>}
      {canEdit && canManage && (
        <button type="button" className={`home-card__btn${locked ? ' is-on' : ''}`} aria-pressed={locked} aria-label={`${locked ? 'Destravar' : 'Travar'} o cartão ${shown}`} {...tipProps(locked ? 'Travado: ninguém o remove' : 'Travar para toda a unidade')} onClick={() => onToggleLock(id)}>🔒</button>
      )}
      {canEdit && isFilterable(id) && (id.startsWith('exp.') ? base : true) && (
        <FloatingMenu label={`Filtrar o cartão ${shown}`} triggerClassName={`home-card__btn${filter ? ' is-on' : ''}`} triggerContent={<FunnelIcon />} menuClassName="home-filter" menuRole="dialog" menuWidth={260} panelLabel={`Filtro do cartão ${shown}`}>
          {({ close }) => <FilterPanel id={id} base={base} filter={filter} onFilter={onFilter} close={close} />}
        </FloatingMenu>
      )}
      {canEdit && <button type="button" className="home-card__btn" aria-label={`Renomear o cartão ${shown}`} {...tipProps('Renomear')} onClick={() => { setDraft(shown); setEditing(true); }}>✎</button>}
      {canEdit && removable && !locked && <button type="button" className="home-card__btn" aria-label={`Remover o cartão ${shown}`} {...tipProps('Remover')} onClick={() => onRemove(id)}>×</button>}
    </>
  );
  const heading = editing ? (
    <input
      className="home-card__rename"
      aria-label={`Novo título do cartão ${info.title}`}
      value={draft}
      maxLength={LAW_HOME_TITLE_MAX}
      autoFocus
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => { if (event.key === 'Enter') finish(true); if (event.key === 'Escape') finish(false); }}
    />
  ) : <h2 id={`home-${id}`} data-tip={shown}>{shown}</h2>;
  if (info.indicator) {
    // O cartão inteiro é um link: para arrastar há uma alça própria, que aparece com os outros botões.
    return (
      <article className="home-card law-glass home-kpi" data-tone={info.indicator} aria-label={shown}>
        <header className="home-kpi__head">{heading}</header>
        <IndicatorBody indicator={info.indicator} title={shown} base={base} baseNote={baseNote} />
        <span className="home-card__tools">
          {canEdit && <span className="home-card__btn home-card__handle home-kpi__grip" aria-hidden="true">⠿</span>}
          {tools}
        </span>
      </article>
    );
  }
  if (info.block) {
    return (
      <article className="home-card law-glass home-block" aria-labelledby={`home-${id}`}>
        <BlockBody block={info.block} base={base} baseNote={baseNote} heading={<>{heading}<span className="home-card__tools">{tools}</span></>} />
      </article>
    );
  }
  return (
    <article className={`central-widget law-glass home-card${info.kpi ? ' central-widget--kpi' : ''}`} data-module={info.module} aria-labelledby={`home-${id}`}>
      <span className="home-card__tab"><span>{info.module}</span></span>
      <span className="home-card__mark" aria-hidden="true">{MODULE_LETTER[info.module]}</span>
      <header className="central-widget__handle home-card__handle">
        <div className="home-card__head">
          <span className="home-card__spacer" aria-hidden="true" />
          <span className="home-card__tools">
            {tools}
          </span>
        </div>
        {heading}
        <p className="central-widget__sub" data-tip={info.sub}>{info.sub}</p>
      </header>
      <div className="central-widget__body"><CardBody id={id} base={base} baseNote={baseNote} filter={filter} /></div>
    </article>
  );
}

/** Opções de situação ou classe: as do resumo sem filtro, mais a já escolhida caso tenha deixado de aparecer. */
function labelsOf(counts: readonly { label: string | null }[] | undefined, current?: string): (readonly [string, string])[] {
  const labels = (counts ?? []).flatMap((item) => (item.label ? [item.label] : []));
  if (current && !labels.includes(current)) labels.push(current);
  return labels.map((label) => [label, label] as const);
}

function FilterPanel({ id, base, filter, onFilter, close }: { id: LawHomeCardId; base: string | null; filter?: LawHomeCardFilter; onFilter: HomeCardProps['onFilter']; close: () => void }) {
  const catalog = useFilterCatalog(id.startsWith('exp.') ? base : null);
  const { processes } = useContext(SummaryContext);
  const proc = processes.status === 'ready' ? processes.value : null;
  const keys = LAW_HOME_FILTER_KEYS[id] ?? [];
  const field = (label: string, key: keyof LawHomeCardFilter, options: readonly (readonly [string, string])[]) => (
    <label className="home-filter__field">
      <span>{label}</span>
      <select value={filter?.[key] ?? ''} onChange={(event) => onFilter(id, { ...filter, [key]: event.target.value || undefined })}>
        <option value="">Todos</option>
        {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>
  );
  return (
    <>
      {keys.includes('type') && field('Tipo', 'type', (catalog?.taskTypes ?? []).map((item) => [item.code, item.name] as const))}
      {keys.includes('priority') && field('Prioridade', 'priority', EXPEDITION_PRIORITIES.map((item) => [item, priorityLabels[item]] as const))}
      {keys.includes('stage') && field('Etapa', 'stage', (catalog?.stages ?? []).map((item) => [item.code, item.name] as const))}
      {keys.includes('situation') && field('Situação', 'situation', labelsOf(proc?.situations, filter?.situation))}
      {keys.includes('class') && field('Classe', 'class', labelsOf(proc?.classes, filter?.class))}
      {keys.includes('document') && field('Documento', 'document', (Object.keys(documentLabels) as (keyof typeof documentLabels)[]).map((item) => [item, documentLabels[item]] as const))}
      <div className="home-filter__actions">
        <button type="button" className="fs-btn act-clear act-sm central-display__reset" disabled={!filter} onClick={() => { onFilter(id, null); close(); }}>Limpar filtro</button>
        <button type="button" className="fs-btn act-cancel act-sm central-display__trigger" onClick={close}>Fechar</button>
      </div>
    </>
  );
}

function FunnelIcon() {
  return <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 3h12l-4.6 5.4V13l-2.8-1.4V8.4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>;
}
