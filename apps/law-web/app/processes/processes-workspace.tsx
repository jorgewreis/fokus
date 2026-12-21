'use client';

import { Button, Checkbox, DataTable, Dialog, LoadingState, PageShell, StateCard } from '@fokus/ui';
import { LAW_LEGAL_PRIORITY_CODES, LAW_PROCESS_UNIT_SITUATIONS, type LawLegalPriorityCode, type LawProcess, type LawProcessListItem, type LawProcessSummary } from '@fokus/contracts';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addTransitionType, startTransition, useState, ViewTransition } from 'react';
import { createPortal } from 'react-dom';
import { lawSend } from '../../lib/law-api';
import { invalidateLaw, lawQuery } from '../../lib/law-query';
import { ActionMenu } from '../tasks/task-table';
import { useLawSession } from '../session-context';
import { legalPriorityLabels } from '../tasks/format';
import { applyPanelPatch, ProcessDetailBody, type PanelPatch } from './process-detail';
import { parseSecrecyLevel, secrecyLabel, shortDate } from './labels';
import {
  isSectorOriginFilter,
  SECTOR_MOVE_ORIGINS,
  sectorOriginColumnLabel,
  sectorOriginLabels,
  sectorOriginNoteLabels,
} from './sector-origin';
import './processes-workspace.css';
import { elapsedDays } from '../../lib/dates';

type Column = 'sector' | 'sectorOrigin' | 'subjects' | 'situation' | 'lastConsulted' | 'secrecy';
const columnNames: Record<Column, string> = {
  sector: 'Setor', sectorOrigin: 'Origem do setor', subjects: 'Assuntos', situation: 'Situação',
  lastConsulted: 'Última consulta', secrecy: 'Sigilo',
};
/** Colunas ligadas por padrão; origem do setor fica no Display (REI-860). */
const defaultColumns: Column[] = ['sector', 'subjects', 'situation', 'lastConsulted', 'secrecy'];
const allColumns = Object.keys(columnNames) as Column[];

const SECTOR_CLASS = (name: string) => (name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === 'gabinete' ? 'processes-sector--gabinete' : 'processes-sector--cartorio');

function daysAgo(iso: string): string {
  const days = elapsedDays(iso);
  return days <= 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

const noOptions: string[] = [];
const noTargets: Array<{ id: string; name: string }> = [];

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; items: LawProcessListItem[] };

/** Tipo da transição que troca um processo por outro no card aberto: só ela esmaece o conteúdo do card. */
const PROCESS_SWAP = 'process-swap';
const processSwap = { [PROCESS_SWAP]: 'law-swap', default: 'none' };

export function ProcessesWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.read'));
  const canCreate = Boolean(authorization?.permissions.includes('process.create'));
  return (
    <PageShell className="tasks processes">
      <header className="tasks-heading">
        <h1>Acervo</h1>
        <p>Processos da unidade, com a consulta ao DataJud e ao DJEN em segundo plano.</p>
      </header>
      {allowed ? <ProcessList canCreate={canCreate} /> : (
        <StateCard title="Sem permissão para ver os processos">
          <p>Seu perfil não permite ler processos. Fale com a chefia.</p>
        </StateCard>
      )}
    </PageShell>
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
  const params = useSearchParams();
  const router = useRouter();
  const registeredCnj = params.get('cadastrado');
  const deepCnj = params.get('cnj')?.trim() || null;
  const registeredLevel = parseSecrecyLevel(params.get('sigilo') ?? '');
  const registeredOk = Boolean(registeredCnj) && registeredLevel !== null;
  const [query, setQuery] = useState(() => deepCnj ?? params.get('q') ?? '');
  // Texto vindo da busca geral (REI-891), também com o Acervo já aberto.
  const sought = params.get('q');
  const [seenSought, setSeenSought] = useState(sought);
  if (sought !== seenSought) {
    setSeenSought(sought);
    // Sem `q` (voltar da busca), a lista volta inteira.
    setQuery(sought ?? '');
  }
  const [shown, setShown] = useState<Column[]>(defaultColumns);
  const [menuOpen, setMenuOpen] = useState(false);
  // Filtros do Acervo (REI-736): ficam na URL para sobreviver ao voltar da página do processo.
  const sectorFilter = params.get('setor');
  const classFilter = params.get('classe');
  const priorityParam = params.get('prioridade');
  const priorityFilter = (LAW_LEGAL_PRIORITY_CODES as readonly string[]).includes(priorityParam ?? '') ? priorityParam as LawLegalPriorityCode : null;
  // Drill-down dos KPIs do painel (REI-849).
  const newsFilter = params.get('novidade') === '1';
  const restrictedFilter = params.get('restritos') === '1';
  const situationFilter = params.get('situacao');
  // Origem da movimentação de setor (REI-860).
  const sectorOriginParam = params.get('origemSetor');
  const sectorOriginFilter = isSectorOriginFilter(sectorOriginParam) ? sectorOriginParam : null;
  const [moveFailed, setMoveFailed] = useState(false);
  // Deep-link REI-673: URL `cnj` é a fonte; selectedCnj cobre o clique antes do router atualizar.
  const [selectedCnj, setSelectedCnj] = useState<string | null>(() => deepCnj);
  const [urlCnj, setUrlCnj] = useState(deepCnj);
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
  const suffix = search.toString() ? `?${search.toString()}` : '';
  // Ao mudar a busca ou um filtro, a lista anterior fica na tela até chegar a nova (keepPreviousData), como antes.
  const list = useQuery({ ...lawQuery<{ processes: LawProcessListItem[] }>(`/processes${suffix}`), placeholderData: keepPreviousData });
  const view: View = list.data ? { status: 'ready', items: list.data.processes }
    : list.isError && !list.isFetching ? { status: 'failed' } : { status: 'loading' };
  // Classes e setores são complementos dos filtros: sem eles, a lista segue igual.
  const classOptions = useQuery({
    ...lawQuery<LawProcessSummary>('/processes/summary'),
    select: (summary) => summary.classes.flatMap((entry) => (entry.label ? [entry.label] : [])),
  }).data ?? noOptions;
  const targets = useQuery(lawQuery<{ sectors: Array<{ id: string; name: string }> }>('/process-sectors')).data?.sectors ?? noTargets;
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

  // Se o CNJ da URL/seleção não está na página atual, busca por ele (ajuste de estado no render).
  if (
    selectedCnj
    && view.status === 'ready'
    && !view.items.some((item) => item.cnj === selectedCnj)
    && query.trim() !== selectedCnj
  ) {
    setQuery(selectedCnj);
  }

  const listedOpen = view.status === 'ready' && selectedCnj
    ? view.items.find((item) => item.cnj === selectedCnj) ?? null
    : null;
  const open = listedOpen ? applyPanelPatch(listedOpen, panelPatch) : null;

  function writeParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const qs = next.toString();
    router.replace(qs ? `/processos/acervo?${qs}` : '/processos/acervo', { scroll: false });
  }
  const writeCnjParam = (cnj: string | null) => writeParams({ cnj });
  const filtering = Boolean(query.trim() || sectorFilter || classFilter || priorityFilter || newsFilter || restrictedFilter || situationOk || sectorOriginFilter);
  function clearFilters() {
    setQuery('');
    writeParams({ q: null, setor: null, classe: null, prioridade: null, cnj: null, novidade: null, restritos: null, situacao: null, origemSetor: null });
  }

  // Abrir, trocar e fechar o card acontecem numa transição: o <ViewTransition> do card desliza para dentro, para fora ou
  // esmaece de um processo para o outro (motion.css). Sem movimento, a transição dura zero e o card troca na hora.
  function openProcess(item: LawProcessListItem) {
    startTransition(() => {
      if (selectedCnj && selectedCnj !== item.cnj) addTransitionType(PROCESS_SWAP);
      setSelectedCnj(item.cnj);
      setPanelPatch(null);
      writeCnjParam(item.cnj);
    });
  }

  function closeProcess() {
    startTransition(() => {
      setSelectedCnj(null);
      setPanelPatch(null);
      writeCnjParam(null);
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
    {registeredOk && (
      <p className="processes-help" role="status" style={{ margin: '0 0 12px', padding: '10px 14px', background: 'var(--law-surface)', border: '1px solid var(--law-border)', borderRadius: 8 }}>
        Processo {registeredCnj} cadastrado com sigilo {registeredLevel} · {secrecyLabel(registeredLevel)}
        {!listed && view.status === 'ready' ? '. Ele pode não aparecer nesta lista se o seu perfil não lê esse grau de sigilo.' : '.'}
      </p>
    )}
    <section className="tasks-panel processes-panel" aria-label="Lista de processos">
      <div className="processes-toolbar">
        <div className="processes-filters">
          <input type="search" placeholder="Buscar por CNJ ou nome da parte" aria-label="Buscar por CNJ ou nome da parte" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          <select aria-label="Filtrar por classe" value={classFilter ?? ''} onChange={(event) => writeParams({ classe: event.target.value || null })}>
            <option value="">Todas as classes</option>
            {classFilter && !classOptions.includes(classFilter) && <option value={classFilter}>{classFilter}</option>}
            {classOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Filtrar por situação" value={situationOk ? (situationFilter ?? '') : ''} onChange={(event) => writeParams({ situacao: event.target.value || null })}>
            <option value="">Todas as situações</option>
            <option value="none">Sem situação</option>
            {LAW_PROCESS_UNIT_SITUATIONS.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Filtrar por setor" value={sectorFilter ?? ''} onChange={(event) => writeParams({ setor: event.target.value || null })}>
            <option value="">Todos os setores</option>
            {targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
          </select>
          <select aria-label="Filtrar por origem do setor" value={sectorOriginFilter ?? ''} onChange={(event) => writeParams({ origemSetor: event.target.value || null })}>
            <option value="">Todas as origens do setor</option>
            {SECTOR_MOVE_ORIGINS.map((origin) => <option key={origin} value={origin}>{sectorOriginLabels[origin]}</option>)}
          </select>
          <select aria-label="Filtrar por prioridade" value={priorityFilter ?? ''} onChange={(event) => writeParams({ prioridade: event.target.value || null })}>
            <option value="">Todas as prioridades</option>
            {LAW_LEGAL_PRIORITY_CODES.map((code) => <option key={code} value={code}>{legalPriorityLabels[code]}</option>)}
          </select>
          {filtering && <Button onClick={clearFilters}>Limpar filtros</Button>}
        </div>
        <div className="processes-actions-group">
        <div className="processes-display">
          <Button onClick={() => setMenuOpen((current) => !current)} aria-expanded={menuOpen}>Display</Button>
          {menuOpen && (
            <div className="processes-menu" role="group" aria-label="Colunas exibidas">
              {allColumns.map((column) => (
                <label key={column}><input type="checkbox" checked={show(column)} onChange={() => toggle(column)} /> {columnNames[column]}</label>
              ))}
            </div>
          )}
        </div>
        {canCreate && <Link href="/processos/novo" className="fs-btn fs-btn-primary">Cadastrar processo</Link>}
        </div>
      </div>
      {view.status === 'loading' && <LoadingState variant="list" label="Carregando os processos…" />}
      {view.status === 'failed' && (
        <div className="route-state" role="alert" style={{ padding: 16 }}>
          <h2>Não foi possível carregar os processos</h2>
          <p>Tente de novo em instantes. Se persistir, avise a chefia.</p>
          <Button onClick={() => void list.refetch()}>Tentar de novo</Button>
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
          <button type="button" className="fs-btn" disabled={markingSeen} aria-busy={markingSeen || undefined} onClick={() => void markPickedSeen()}>
            {markingSeen ? 'Marcando…' : 'Marcar como visto'}
          </button>
          <button type="button" className="fs-btn" disabled={markingSeen} onClick={() => setPicked(new Set())}>Limpar seleção</button>
        </div>
      )}
      {view.status === 'ready' && view.items.length > 0 && (
        <DataTable className="task-table processes-table" scroll={{ className: 'task-table-scroll' }} rows={view.items} getRowId={(item) => item.id}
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
                  }}>{item.cnj}</button>{item.hasNews && <NewMark />}</span>
                <span className={item.className ? 'processes-class' : 'processes-class processes-class--empty'}>{item.className ?? 'Classe não informada'}</span>
              </>
            ) },
            { id: 'sector', header: 'Setor', cell: (item) => (item.sector ? (
                <span className="processes-sector"><span className={`processes-tag ${SECTOR_CLASS(item.sector.name)}`}>{item.sector.name}</span>
                  {item.sector.since && item.sector.origin && <span className="processes-sector-note">{`${daysAgo(item.sector.since)} · ${item.sector.act ? `${item.sector.act} · ` : ''}${sectorOriginNoteLabels[item.sector.origin]}`}</span>}</span>
              ) : '—') },
            { id: 'sectorOrigin', header: 'Origem do setor', cell: (item) => sectorOriginColumnLabel(item.sector?.origin) },
            { id: 'subjects', header: 'Assuntos', cell: (item) => (item.subjects.length > 0 ? item.subjects.join(' · ') : '—') },
            { id: 'situation', header: 'Situação', cell: (item) => item.situation?.text ?? '—' },
            { id: 'lastConsulted', header: 'Última consulta', className: 'processes-date', cell: (item) => (item.lastConsultedAt && item.lastConsultedSource ? shortDate(item.lastConsultedAt) : '—') },
            { id: 'secrecy', header: 'Sigilo', cell: (item) => (
              <span className={`processes-tag${item.confidentialityLevel > 0 ? ' processes-tag--secret' : ''}`}>{secrecyLabel(item.confidentialityLevel)}</span>
            ) },
            { id: 'actions', header: 'Ações', hiddenHeader: true, cell: (item) => {
              const other = targets.find((target) => target.id !== item.sector?.id);
              return other && (
                <ActionMenu label={`Ações do processo ${item.cnj}`}>
                  <li><button type="button" onClick={() => void moveTo(item, other.id)}>Mover para o {other.name}</button></li>
                </ActionMenu>
              );
            } },
          ]} />
      )}
      {open && typeof document !== 'undefined' && createPortal(
        <ViewTransition enter="law-slide-in" exit="law-slide-out" update={processSwap} default="none">
          <Dialog placement="none" modal={false} key={open.cnj} id="process-detail" className="processes-detail"
            aria-label="Detalhe do processo" aria-describedby="process-detail-number" onDismiss={closeProcess}>
            <header className="pd-head">
              <div className="pd-title">
                <h2 id="process-detail-number">{open.cnj}</h2>
                <p>{[open.className ?? 'Classe não informada', ...open.subjects].join(' · ')}</p>
              </div>
              {open.situation && <span className="pd-chip pd-chip--status">{open.situation.text}</span>}
              <Link className="pd-chip" href={`/processos/${encodeURIComponent(open.cnj)}`}>Abrir página do processo</Link>
            </header>
            <ProcessDetailBody
              canRegisterPeople={Boolean(authorization?.permissions.includes('person.manage'))}
              item={open}
              canCreate={canCreate}
              canManageInclusions={canManageInclusions}
              onMetadataSaved={(process: LawProcess) => {
                if (process.cnj !== selectedCnj) return;
                setPanelPatch((current) => ({
                  ...current,
                  className: process.className,
                  subjects: process.subjects,
                  confidentialityLevel: process.confidentialityLevel,
                }));
                reload();
              }}
              onSituationSaved={(situation) => {
                setPanelPatch((current) => ({ ...current, situation }));
                reload();
              }}
            />
            <footer className="pd-foot">
              <button type="button" className="fs-btn" onClick={closeProcess}>Fechar</button>
            </footer>
          </Dialog>
        </ViewTransition>,
        document.body,
      )}
    </section>
    </>
  );
}
