'use client';

import { Button, Checkbox, DataTable, Icon, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { LAW_CUSTODY_SIGNAL_LABELS, LAW_CUSTODY_SIGNALS, LAW_IDLE_LIST_FILTERS, LAW_LEGAL_PRIORITY_CODES, LAW_PRESCRIPTION_FILTERS, LAW_PROCESS_UNIT_SITUATIONS, type LawAlertLimitsView, type LawCustodySignalKind, type LawIdleListFilter, type LawLegalPriorityCode, type LawPrescriptionFilter, type LawProcess, type LawProcessList, type LawProcessListItem, type LawProcessSummary } from '@fokus/contracts';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSoughtText } from '../sought-text';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addTransitionType, startTransition, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import dynamic from 'next/dynamic';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { tipProps } from '../hint-layer';
import { ActionMenu } from '../tasks/action-menu';
import { useLawSession } from '../session-context';
import { legalPriorityLabels } from '../tasks/format';
import { applyPanelPatch, type PanelPatch } from './panel-patch';
import { PROCESS_SWAP } from './process-swap';
import { parseSecrecyLevel, secrecyLabel, shortDate, USUAL_SITUATION } from './labels';
import {
  isSectorOriginFilter,
  SECTOR_MOVE_ORIGINS,
  sectorOriginColumnLabel,
  sectorOriginLabels,
  sectorOriginNoteLabels,
} from './sector-origin';
import { DoubleTag } from './double-tag';
import { idleFilterLabels, idleOrigin, idleTag, idleText, waitingText } from './idle-model';
import { custodySignalText } from './custody-signal-model';
import { PRESCRIPTION_FILTER_LABELS, prescriptionTag, prescriptionTip } from './prescription-model';
import { FilterSelect, type AcervoFilter } from './filter-select';
import './processes-workspace.css';
import '../phone-list.css';
import { elapsedDays } from '../../lib/dates';

type Column = 'sector' | 'sectorOrigin' | 'subjects' | 'situation' | 'prescription' | 'idle' | 'lastConsulted' | 'secrecy';
const columnNames: Record<Column, string> = {
  sector: 'Setor', sectorOrigin: 'Origem do setor', subjects: 'Assuntos', situation: 'Situação', prescription: 'Prescrição', idle: 'Último ato do juiz',
  lastConsulted: 'Última consulta', secrecy: 'Sigilo',
};
/** Colunas ligadas por padrão; origem do setor fica no Exibir (REI-860). */
const defaultColumns: Column[] = ['sector', 'subjects', 'situation', 'prescription', 'idle', 'secrecy'];
const allColumns = Object.keys(columnNames) as Column[];

/** O setor inicial da unidade tem uma cor; os demais, outra. O nome não conta (REI-932). */
const SECTOR_CLASS = (id: string, entry: string | null | undefined) => (entry && id !== entry ? 'processes-sector--other' : 'processes-sector--entry');

function daysAgo(iso: string): string {
  const days = elapsedDays(iso);
  return days <= 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Painel de filtros do celular: só é baixado quando a pessoa o abre. */
const AcervoFilters = dynamic(() => import('./acervo-filters').then((panel) => panel.AcervoFilters), { ssr: false });
// O card do processo chega logo depois da lista, com os próprios estilos: abrir o primeiro processo não espera a rede.
const loadCard = () => import('./process-card').then((card) => card.ProcessCard);
const ProcessCard = dynamic(loadCard, { ssr: false });

const noOptions: string[] = [];
const noTargets: Array<{ id: string; name: string }> = [];

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; items: LawProcessListItem[] };

export function ProcessesWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.read'));
  const canCreate = Boolean(authorization?.permissions.includes('process.create'));
  return (
    <PageShell className="tasks processes phone-list">
      {!allowed && <AcervoHeading />}
      {allowed ? <ProcessList canCreate={canCreate} /> : (
        <StateCard title="Sem permissão para ver os processos">
          <p>Seu perfil não permite ler processos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
  );
}

/** Título da tela. No celular, com o total e o cadastro ao lado, no lugar da explicação (REI-923). */
function AcervoHeading({ count, canCreate }: { count?: string; canCreate?: boolean }) {
  return (
    <header className="tasks-heading phone-list__heading">
      <h1>Acervo</h1>
      <p>Processos da unidade, com a consulta ao DataJud e ao DJEN em segundo plano.</p>
      <span className="on-phone" role="status">{count}</span>
      {canCreate && <Link href="/processos/novo" className="fs-btn act-create on-phone">Novo<span className="visually-hidden"> processo</span></Link>}
    </header>
  );
}

/** Selo "new" ao lado do número: há novidade nas consultas externas ainda não vista. */
function NewMark() {
  return (
    <svg className="processes-new" role="img" aria-label="Novidade" width="28" height="16" viewBox="0 0 28 16">
      <title>Novidade nas consultas externas</title>
      <rect x="0.5" y="0.5" width="27" height="15" rx="4" style={{ fill: 'var(--law-accent-pale)', stroke: 'var(--law-accent)' }} />
      <text x="14" y="11.5" textAnchor="middle" fontSize="9" fontWeight="700" fontFamily="inherit" style={{ fill: 'var(--law-accent-ink)' }}>NEW</text>
    </svg>
  );
}

function ProcessList({ canCreate }: { canCreate: boolean }) {
  const { authorization } = useLawSession();
  const canManageInclusions = Boolean(authorization?.permissions.includes('process.inclusions.manage'));
  const readsExpeditions = Boolean(authorization?.permissions.includes('work.read'));
  const params = useSearchParams();
  const router = useRouter();
  const registeredCnj = params.get('cadastrado');
  const deepCnj = params.get('cnj')?.trim() || null;
  const registeredLevel = parseSecrecyLevel(params.get('sigilo') ?? '');
  const registeredOk = Boolean(registeredCnj) && registeredLevel !== null;
  const soughtText = params.get('q') ?? '';
  // Página da lista (REI-924), no endereço com o texto buscado: quem abre um processo e volta cai na mesma página.
  const pageParam = /^[1-9]\d{0,4}$/.test(params.get('pagina') ?? '') ? Number(params.get('pagina')) : null;
  const [query, setQuery] = useSoughtText(params.get('q'), pageParam === null ? deepCnj ?? soughtText : soughtText);
  const panel = useRef<HTMLElement>(null);
  const [shown, setShown] = useState<Column[]>(defaultColumns);
  const [menuOpen, setMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => { void loadCard(); }, []);
  // Filtros do Acervo (REI-736): ficam na URL para sobreviver ao voltar da página do processo.
  const sectorFilter = params.get('setor');
  const classFilter = params.get('classe');
  const priorityParam = params.get('prioridade');
  const priorityFilter = (LAW_LEGAL_PRIORITY_CODES as readonly string[]).includes(priorityParam ?? '') ? priorityParam as LawLegalPriorityCode : null;
  // Drill-down dos KPIs do painel (REI-849).
  const newsFilter = params.get('novidade') === '1';
  const restrictedFilter = params.get('restritos') === '1';
  const situationFilter = params.get('situacao');
  // Processos parados (28/12/2026): o mesmo recorte do painel; a lista vem do que espera há mais tempo.
  const prescriptionParam = params.get('prescricao');
  const prescriptionFilter = (LAW_PRESCRIPTION_FILTERS as readonly string[]).includes(prescriptionParam ?? '') ? prescriptionParam as LawPrescriptionFilter : null;
  const idleParam = params.get('parado');
  const idleFilter = (LAW_IDLE_LIST_FILTERS as readonly string[]).includes(idleParam ?? '') ? idleParam as LawIdleListFilter : null;
  const custodyParam = params.get('prisao');
  const custodyFilter = (LAW_CUSTODY_SIGNALS as readonly string[]).includes(custodyParam ?? '') ? custodyParam as LawCustodySignalKind : null;
  // Origem da movimentação de setor (REI-860).
  const sectorOriginParam = params.get('origemSetor');
  const sectorOriginFilter = isSectorOriginFilter(sectorOriginParam) ? sectorOriginParam : null;
  const [moveFailed, setMoveFailed] = useState(false);
  // Deep-link REI-673: URL `cnj` é a fonte; selectedCnj cobre o clique antes do router atualizar.
  const [selectedCnj, setSelectedCnj] = useState<string | null>(() => deepCnj);
  const [urlCnj, setUrlCnj] = useState(deepCnj);
  const [lastOpen, setLastOpen] = useState<LawProcessListItem | null>(null);
  const [panelPatch, setPanelPatch] = useState<PanelPatch | null>(null);
  // Seleção em lote (REI-852): só processos com novidade; um POST /consultations/seen por CNJ.
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [markingSeen, setMarkingSeen] = useState(false);
  const [markSeenFailed, setMarkSeenFailed] = useState(false);

  const search = new URLSearchParams();
  if (query.trim()) search.set('q', query.trim());
  if (sectorFilter) search.set('sector', sectorFilter);
  if (classFilter) search.set('class', classFilter);
  if (priorityFilter) search.set('priority', priorityFilter);
  if (newsFilter) search.set('hasNews', 'true');
  if (restrictedFilter) search.set('restricted', 'true');
  // Filtro por situação (REI-850): `none` = sem situação; demais = rótulo manual ou derivado.
  const situationOk = situationFilter === 'none'
    || (LAW_PROCESS_UNIT_SITUATIONS as readonly string[]).includes(situationFilter ?? '');
  if (situationOk && situationFilter) search.set('situation', situationFilter);
  if (sectorOriginFilter) search.set('sectorOrigin', sectorOriginFilter);
  if (idleFilter) search.set('idle', idleFilter);
  if (prescriptionFilter) search.set('prescription', prescriptionFilter);
  if (custodyFilter) search.set('custody', custodyFilter);
  // A página vale para o texto com que foi pedida: outra busca começa na primeira.
  const askedPage = query.trim() === soughtText.trim() ? pageParam ?? 1 : 1;
  if (askedPage > 1) search.set('page', String(askedPage));
  const suffix = search.toString() ? `?${search.toString()}` : '';
  // Ao mudar a busca ou um filtro, a lista anterior fica na tela até chegar a nova (keepPreviousData), como antes.
  const list = useQuery({ ...lawQuery<LawProcessList>(`/processes${suffix}`), placeholderData: keepPreviousData });
  const view: View = list.data ? { status: 'ready', items: list.data.processes }
    : list.isError && !list.isFetching ? { status: 'failed' } : { status: 'loading' };
  // Classes e setores são complementos dos filtros: sem eles, a lista segue igual.
  const summary = useQuery(lawQuery<LawProcessSummary>('/processes/summary')).data;
  const classOptions = summary?.classes.flatMap((entry) => (entry.label ? [entry.label] : [])) ?? noOptions;
  const total = list.data?.total ?? 0;
  const page = list.data?.page ?? 1;
  const pageSize = list.data?.pageSize ?? 1;
  const lastPage = Math.max(Math.ceil(total / pageSize), 1);
  const turning = list.isPlaceholderData;
  const unitSectors = useQuery(lawQuery<{ sectors: Array<{ id: string; name: string }>; entrySectorId?: string | null }>('/process-sectors')).data;
  const targets = unitSectors?.sectors ?? noTargets;
  // Os prazos dão nome às faixas do filtro; sem eles, os nomes são genéricos.
  const idleLabels = idleFilterLabels(useQuery(lawQuery<LawAlertLimitsView>('/unit/alert-limits')).data?.limits);
  /** Relê a lista, o resumo e o card aberto depois de uma mudança (setor, cadastro ou edição no card). */
  const reload = () => void invalidateLaw('/processes');

  async function moveTo(item: LawProcessListItem, sectorId: string) {
    setMoveFailed(false);
    try {
      await lawSend('POST', `/processes/${encodeURIComponent(item.cnj)}/sector`, { sectorId });
      reload();
    } catch { setMoveFailed(true); }
  }

  const withNews = view.status === 'ready' ? view.items.filter((item) => item.hasNews) : [];
  const pickedNews = withNews.filter((item) => picked.has(item.id));
  const allNewsPicked = withNews.length > 0 && pickedNews.length === withNews.length;

  function togglePick(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePickAllNews() {
    setPicked((current) => {
      if (withNews.length === 0) return current;
      if (withNews.every((item) => current.has(item.id))) return new Set();
      return new Set(withNews.map((item) => item.id));
    });
  }

  async function markPickedSeen() {
    if (pickedNews.length === 0 || markingSeen) return;
    setMarkingSeen(true);
    setMarkSeenFailed(false);
    let failed = false;
    for (const item of pickedNews) {
      try {
        await lawSend('POST', `/processes/${encodeURIComponent(item.cnj)}/consultations/seen`);
      } catch {
        failed = true;
      }
    }
    setPicked(new Set());
    setMarkingSeen(false);
    setMarkSeenFailed(failed);
    reload();
  }

  if (deepCnj !== urlCnj) {
    setUrlCnj(deepCnj);
    setSelectedCnj(deepCnj);
    setPanelPatch(null);
  }

  const listedOpen = view.status === 'ready' && selectedCnj
    ? view.items.find((item) => item.cnj === selectedCnj) ?? null
    : null;
  // O processo aberto que sai da lista (a prisão foi registrada e o filtro é "sem registro") continua aberto, relido à parte.
  if (listedOpen && listedOpen !== lastOpen) setLastOpen(listedOpen);
  const keptOpen = !listedOpen && lastOpen?.cnj === selectedCnj ? lastOpen : null;
  const alone = useQuery({ ...lawQuery<LawProcessList>(`/processes?${new URLSearchParams({ q: keptOpen?.cnj ?? '', limit: '1' })}`), enabled: keptOpen !== null && view.status === 'ready' });
  // Se o CNJ da URL/seleção não está na página atual, busca por ele (ajuste de estado no render).
  if (
    selectedCnj
    && view.status === 'ready'
    && !listedOpen
    && !keptOpen
    && query.trim() !== selectedCnj
  ) {
    setQuery(selectedCnj);
  }

  // A releitura sem o processo quer dizer que o perfil não o alcança mais: a ficha fecha.
  const shownOpen = listedOpen ?? (alone.data && keptOpen ? alone.data.processes.find((item) => item.cnj === keptOpen.cnj) ?? null : keptOpen);
  const open = shownOpen ? applyPanelPatch(shownOpen, panelPatch) : null;

  function writeParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    // Um filtro novo começa na primeira página; abrir ou fechar um processo não muda de página.
    if (Object.keys(changes).some((key) => key !== 'cnj')) next.delete('pagina');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const qs = next.toString();
    router.replace(qs ? `/processos/acervo?${qs}` : '/processos/acervo', { scroll: false });
  }
  /** Troca de página: fecha o card, solta a seleção e volta ao topo da lista, que recebe o foco. */
  function goToPage(next: number) {
    setSelectedCnj(null);
    setPanelPatch(null);
    setPicked(new Set());
    writeParams({ q: query.trim() || null, pagina: next > 1 ? String(next) : null, cnj: null, cadastrado: null, sigilo: null });
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'start' });
  }
  const filtering = Boolean(query.trim() || sectorFilter || classFilter || priorityFilter || newsFilter || restrictedFilter || situationOk || sectorOriginFilter || idleFilter || prescriptionFilter || custodyFilter);
  function clearFilters() {
    setQuery('');
    writeParams({ q: null, setor: null, classe: null, prioridade: null, cnj: null, novidade: null, restritos: null, situacao: null, origemSetor: null, parado: null, prescricao: null, prisao: null });
  }

  const named = (names: readonly string[]) => names.map((name) => ({ value: name, label: name }));
  const filters: AcervoFilter[] = [
    { param: 'classe', label: 'Classe', by: 'classe', all: 'Todas as classes', value: classFilter,
      options: named(classFilter && !classOptions.includes(classFilter) ? [classFilter, ...classOptions] : classOptions) },
    { param: 'situacao', label: 'Situação', by: 'situação', all: 'Todas as situações', value: situationOk ? situationFilter : null,
      options: [{ value: 'none', label: 'Sem situação' }, ...named(LAW_PROCESS_UNIT_SITUATIONS)] },
    { param: 'parado', label: 'Parado', by: 'tempo sem ato do juiz', all: 'Com ou sem ato recente', value: idleFilter,
      options: LAW_IDLE_LIST_FILTERS.filter((level) => level !== 'forgotten' || readsExpeditions || idleFilter === 'forgotten').map((level) => ({ value: level, label: idleLabels[level] })) },
    { param: 'prescricao', label: 'Prescrição', by: 'prescrição', all: 'Com ou sem risco de prescrição', value: prescriptionFilter,
      options: LAW_PRESCRIPTION_FILTERS.map((level) => ({ value: level, label: PRESCRIPTION_FILTER_LABELS[level] })) },
    { param: 'prisao', label: 'Prisão', by: 'prisão sem registro', all: 'Com ou sem prisão a conferir', value: custodyFilter,
      options: LAW_CUSTODY_SIGNALS.map((kind) => ({ value: kind, label: LAW_CUSTODY_SIGNAL_LABELS[kind] })) },
    { param: 'setor', label: 'Setor', by: 'setor', all: 'Todos os setores', value: sectorFilter, options: targets.map(({ id, name }) => ({ value: id, label: name })) },
    { param: 'origemSetor', label: 'Origem do setor', by: 'origem do setor', all: 'Todas as origens do setor', value: sectorOriginFilter,
      options: SECTOR_MOVE_ORIGINS.map((origin) => ({ value: origin, label: sectorOriginLabels[origin] })) },
    { param: 'prioridade', label: 'Prioridade', by: 'prioridade', all: 'Todas as prioridades', value: priorityFilter,
      options: LAW_LEGAL_PRIORITY_CODES.map((code) => ({ value: code, label: legalPriorityLabels[code] })) },
  ];
  const chips = [
    ...filters.flatMap(({ param, label, value, options }) => (value ? [{ param, text: `${label}: ${options.find((option) => option.value === value)?.label ?? value}` }] : [])),
    ...(newsFilter ? [{ param: 'novidade', text: 'Com novidade' }] : []),
    ...(restrictedFilter ? [{ param: 'restritos', text: 'Restritos' }] : []),
  ];
  const count = view.status !== 'ready' ? '' : total === 1 ? '1 processo' : `${total.toLocaleString('pt-BR')} processos`;

  // Abrir, trocar e fechar o card acontecem numa transição: o <ViewTransition> do card desliza para dentro, para fora ou
  // esmaece de um processo para o outro (motion.css). Sem movimento, a transição dura zero e o card troca na hora.
  function openProcess(item: LawProcessListItem) {
    startTransition(() => {
      if (selectedCnj && selectedCnj !== item.cnj) addTransitionType(PROCESS_SWAP);
      setSelectedCnj(item.cnj);
      setPanelPatch(null);
      // Com a página e a busca no endereço, voltar da página do processo devolve esta mesma lista.
      writeParams({ cnj: item.cnj, q: query.trim() || null, pagina: String(page) });
    });
  }

  function closeProcess() {
    startTransition(() => {
      setSelectedCnj(null);
      setPanelPatch(null);
      writeParams({ cnj: null, pagina: page > 1 ? String(page) : null });
    });
  }

  const toggle = (column: Column) => setShown((current) =>
    current.includes(column) ? current.filter((item) => item !== column) : allColumns.filter((item) => item === column || current.includes(item)));
  const show = (column: Column) => shown.includes(column);
  const listed = view.status === 'ready' && registeredCnj
    ? view.items.some((item) => item.cnj === registeredCnj)
    : false;

  return (
    <>
    <AcervoHeading count={count} canCreate={canCreate} />
    {registeredOk && (
      <p className="processes-help" role="status" style={{ margin: '0 0 12px', padding: '10px 14px', background: 'var(--law-surface)', border: '1px solid var(--law-border)', borderRadius: 8 }}>
        Processo {registeredCnj} cadastrado com sigilo {registeredLevel} · {secrecyLabel(registeredLevel)}
        {!listed && view.status === 'ready' ? '. Ele pode não aparecer nesta lista se o seu perfil não lê esse grau de sigilo.' : '.'}
      </p>
    )}
    <section ref={panel} tabIndex={-1} className="tasks-panel processes-panel law-glass" aria-label="Lista de processos">
      <div className="processes-toolbar">
        <div className="processes-filters">
          <input type="search" placeholder="Buscar por CNJ ou nome da parte" aria-label="Buscar por CNJ ou nome da parte" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          {filters.map((filter) => <FilterSelect key={filter.param} filter={filter} onChange={(value) => writeParams({ [filter.param]: value })} />)}
          {filtering && <Button action="clear" onClick={clearFilters}>Limpar filtros</Button>}
        </div>
        <button type="button" className="processes-filter-button on-phone" aria-haspopup="dialog"
          aria-label={`Filtros${chips.length === 0 ? '' : chips.length === 1 ? ', 1 ativo' : `, ${chips.length} ativos`}`} onClick={() => setFiltersOpen(true)}>
          Filtros{chips.length > 0 && <b>{chips.length}</b>}
        </button>
        {chips.length > 0 && (
          <div className="processes-chips on-phone" role="group" aria-label="Filtros ativos">
            {chips.map(({ param, text }) => (
              <button key={param} type="button" onClick={() => writeParams({ [param]: null })}><span className="visually-hidden">Remover </span>{text}<Icon name="x" size={13} /></button>
            ))}
            <button className="fs-btn act-clear act-sm" type="button" onClick={clearFilters}>Limpar</button>
          </div>
        )}
        <div className="processes-actions-group">
        <div className="processes-display">
          <Button action="step" onClick={() => setMenuOpen((current) => !current)} aria-expanded={menuOpen}>Exibir</Button>
          {menuOpen && (
            <div className="processes-menu" role="group" aria-label="Colunas exibidas">
              {allColumns.map((column) => (
                <label key={column}><input type="checkbox" checked={show(column)} onChange={() => toggle(column)} /> {columnNames[column]}</label>
              ))}
            </div>
          )}
        </div>
        {canCreate && <Link href="/processos/novo" className="fs-btn act-create">Cadastrar processo</Link>}
        </div>
      </div>
      {view.status === 'loading' && <LoadingState variant="list" label="Carregando os processos…" />}
      {view.status === 'failed' && (
        <div className="route-state" role="alert" style={{ padding: 16 }}>
          <h2>Não foi possível carregar os processos</h2>
          <p>Tente de novo em instantes. Se persistir, avise a chefia.</p>
          <Button action="retry" onClick={() => void list.refetch()}>Tentar de novo</Button>
        </div>
      )}
      {view.status === 'ready' && view.items.length === 0 && (
        <div className="route-state" style={{ padding: 16 }}>
          <h2>{filtering ? 'Nenhum processo encontrado' : 'Nenhum processo cadastrado'}</h2>
          <p>{filtering ? 'Nenhum processo combina com a busca e os filtros escolhidos. Ajuste ou limpe os filtros.' : 'Cadastre um processo pelo número CNJ. A consulta ao DataJud e ao DJEN roda em segundo plano depois de salvar.'}</p>
        </div>
      )}
      {moveFailed && <p className="processes-help" role="alert" style={{ padding: '0 16px' }}>Não foi possível mover o processo.</p>}
      {markSeenFailed && <p className="processes-help" role="alert" style={{ padding: '0 16px' }}>Não foi possível marcar a novidade como vista em todos os selecionados.</p>}
      {pickedNews.length > 0 && (
        <div className="processes-filters" role="region" aria-label="Ações em lote" style={{ padding: '8px 16px' }}>
          <strong>{pickedNews.length === 1 ? '1 com novidade selecionado' : `${pickedNews.length} com novidade selecionados`}</strong>
          <button type="button" className="fs-btn act-mark" disabled={markingSeen} aria-busy={markingSeen || undefined} onClick={() => void markPickedSeen()}>
            {markingSeen ? 'Marcando…' : 'Marcar como visto'}
          </button>
          {!allNewsPicked && <button type="button" className="fs-btn act-mark on-phone" disabled={markingSeen} onClick={togglePickAllNews}>Selecionar todos com novidade</button>}
          <button type="button" className="fs-btn act-clear" disabled={markingSeen} onClick={() => setPicked(new Set())}>Limpar seleção</button>
        </div>
      )}
      {view.status === 'ready' && view.items.length > 0 && (
        <DataTable className="task-table processes-table phone-cards" scroll={{ className: 'task-table-scroll' }} rows={view.items} getRowId={(item) => item.id}
          rowClassName={(item) => (open?.id === item.id ? 'is-open' : undefined)}
          hidden={[
            ...allColumns.filter((column) => !show(column)),
            ...(withNews.length > 0 ? [] : ['select']),
            ...(canCreate && targets.length > 0 ? [] : ['actions']),
          ]}
          columns={[
            { id: 'select', header: (
              withNews.length > 0 ? (
                <Checkbox
                  isChecked={allNewsPicked}
                  isIndeterminate={pickedNews.length > 0 && !allNewsPicked}
                  onChange={togglePickAllNews}
                  label={<span className="visually-hidden">Selecionar todos com NEW nesta página</span>}
                />
              ) : <span className="visually-hidden">Seleção</span>
            ), cell: (item) => (item.hasNews ? (
              <Checkbox
                isChecked={picked.has(item.id)}
                onChange={() => togglePick(item.id)}
                label={<span className="visually-hidden">Selecionar processo {item.cnj}</span>}
              />
            ) : null) },
            { id: 'cnj', header: 'Número CNJ', cell: (item) => (
              <>
                <span className="processes-number"><button type="button" className="processes-row"
                  aria-expanded={open?.id === item.id} aria-controls={open?.id === item.id ? 'process-detail' : undefined}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    openProcess(item);
                  }}>{item.cnj}</button>{item.hasNews && <><NewMark /><span className="processes-news on-phone" aria-hidden="true">Novo</span></>}</span>
                <span className={item.className ? 'processes-class' : 'processes-class processes-class--empty'}>{item.className ?? 'Classe não informada'}</span>
              </>
            ) },
            { id: 'sector', header: 'Setor', className: 'processes-cell-sector', cell: (item) => (item.sector ? (
                <span className="processes-sector"><span className={`processes-tag ${SECTOR_CLASS(item.sector.id, unitSectors?.entrySectorId)}`}>{item.sector.name}</span>
                  {item.sector.since && item.sector.origin && <span className="processes-sector-note">{`${daysAgo(item.sector.since)} · ${item.sector.act ? `${item.sector.act} · ` : ''}${sectorOriginNoteLabels[item.sector.origin]}`}</span>}</span>
              ) : <span className="off-phone">—</span>) },
            { id: 'sectorOrigin', header: 'Origem do setor', className: 'processes-cell-extra', cell: (item) => sectorOriginColumnLabel(item.sector?.origin) },
            { id: 'subjects', header: 'Assuntos', className: 'processes-cell-subjects', cell: (item) => (item.subjects.length > 0 ? item.subjects.join(' · ') : <span className="off-phone">—</span>) },
            { id: 'situation', header: 'Situação', className: 'processes-cell-situation', cell: (item) => <>{item.situation
              // No cartão do celular, a situação comum não aparece: só a exceção informa (Jorge, 31/12/2026).
              ? <span className={`processes-situation${item.situation.text === USUAL_SITUATION ? ' off-phone' : ''}`} data-paused={item.situation.text === 'Suspenso' || undefined}>{item.situation.text}</span>
              : <><span className="off-phone">—</span><span className="processes-situation on-phone" data-none>Sem situação</span></>}
              {item.custodySignal && <>{' '}<DoubleTag tone="late" fact={LAW_CUSTODY_SIGNAL_LABELS[item.custodySignal.kind]} mark={null} tip={custodySignalText(item.custodySignal)} /></>}</> },
            { id: 'prescription', header: 'Prescrição', className: 'processes-cell-prescription', cell: (item) => {
              const tag = prescriptionTag(item.prescription);
              if (!tag) return <span className="off-phone processes-idle">—</span>;
              return <DoubleTag tone={tag.tone} fact={<><span className="on-phone">{tag.lead} </span>{tag.date}</>} mark={tag.mark} tip={prescriptionTip(item.prescription!)} />;
            } },
            { id: 'idle', header: 'Último ato do juiz', className: 'processes-cell-idle', cell: (item) => {
              const tag = idleTag(item.idle);
              // No computador, o título da coluna já diz do que se trata; no celular não há título.
              const waiting = waitingText(item.idle);
              if (tag) return <>
                <DoubleTag tone={tag.tone} fact={<><span className="on-phone">Parado há </span>{tag.count}</>} mark={tag.mark} tip={idleOrigin(item.idle!)} />
                {waiting && !waiting.none && <span className="processes-waiting" {...tipProps(waiting.full)}>{waiting.short}</span>}
              </>;
              return <span className="off-phone processes-idle">{item.idle ? idleText(item.idle) : '—'}</span>;
            } },
            { id: 'lastConsulted', header: 'Última consulta', className: 'processes-date processes-cell-extra', cell: (item) => (item.lastConsultedAt && item.lastConsultedSource ? shortDate(item.lastConsultedAt) : '—') },
            { id: 'secrecy', header: 'Sigilo', className: 'processes-cell-secrecy', cell: (item) => (
              <span className={`processes-tag${item.confidentialityLevel > 0 ? ' processes-tag--secret' : ''}`}>{secrecyLabel(item.confidentialityLevel)}</span>
            ) },
            { id: 'actions', header: 'Ações', hiddenHeader: true, cell: (item) => {
              const others = targets.filter((target) => target.id !== item.sector?.id);
              return others.length > 0 && (
                <ActionMenu label={`Ações do processo ${item.cnj}`}>
                  {others.map((other) => <li key={other.id}><button type="button" onClick={() => void moveTo(item, other.id)}>Mover para {other.name}</button></li>)}
                </ActionMenu>
              );
            } },
          ]} />
      )}
      {view.status === 'ready' && lastPage > 1 && (
        <footer className="tasks-footer processes-pages" aria-busy={turning || undefined}>
          <span role="status">{((page - 1) * pageSize + 1).toLocaleString('pt-BR')}–{((page - 1) * pageSize + view.items.length).toLocaleString('pt-BR')} de {total.toLocaleString('pt-BR')} processos</span>
          <nav aria-label="Paginação">
            <Button action="step" isDisabled={turning || page <= 1} onClick={() => goToPage(page - 1)}>Anterior</Button>
            <label>Página <select value={page} disabled={turning} onChange={(event) => goToPage(Number(event.target.value))}>
              {Array.from({ length: lastPage }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
            </select> de {lastPage}</label>
            <Button action="step" isDisabled={turning || page >= lastPage} onClick={() => goToPage(page + 1)}>Próxima</Button>
          </nav>
        </footer>
      )}
      <AnimatePresence>
        {filtersOpen && (
          <AcervoFilters filters={filters} result={count || null} filtering={chips.length > 0}
            onChange={(param, value) => writeParams({ [param]: value })} onClear={clearFilters} onClose={() => setFiltersOpen(false)} />
        )}
      </AnimatePresence>
      {open && typeof document !== 'undefined' && createPortal(
        <ProcessCard item={open} canCreate={canCreate} canManageInclusions={canManageInclusions} canRegisterPeople={Boolean(authorization?.permissions.includes('person.manage'))}
          onClose={closeProcess}
          onMetadataSaved={(process: LawProcess) => {
            if (process.cnj !== selectedCnj) return;
            setPanelPatch((current) => ({
              ...current,
              className: process.className,
              subjects: process.subjects,
              confidentialityLevel: process.confidentialityLevel,
              competence: process.competence,
            }));
            reload();
          }}
          onSituationSaved={(situation) => {
            setPanelPatch((current) => ({ ...current, situation }));
            reload();
          }} />,
        document.body,
      )}
    </section>
    </>
  );
}
