'use client';

import Button from '../action-button';
import { LAW_LEGAL_PRIORITY_CODES, type LawLegalPriorityCode, type LawProcess, type LawProcessListItem, type LawProcessSummary } from '@fokus/contracts';
import { LoadingState, ModalDialog, PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addTransitionType, startTransition, useEffect, useState, ViewTransition } from 'react';
import { createPortal } from 'react-dom';
import { lawGet, lawSend } from '../../lib/law-api';
import { ActionMenu } from '../tasks/task-table';
import { useLawSession } from '../session-context';
import { legalPriorityLabels } from '../tasks/format';
import { applyPanelPatch, ProcessDetailBody, type PanelPatch } from './process-detail';
import { parseSecrecyLevel, secrecyLabel, shortDate } from './labels';

type Column = 'sector' | 'subjects' | 'situation' | 'lastConsulted' | 'secrecy';
const columnNames: Record<Column, string> = {
  sector: 'Setor', subjects: 'Assuntos', situation: 'Situação', lastConsulted: 'Última consulta', secrecy: 'Sigilo',
};
const allColumns = Object.keys(columnNames) as Column[];

const originLabel = { manual: 'movido manualmente', model: 'modelo', datajud: 'DataJud' } as const;
const SECTOR_CLASS = (name: string) => (name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === 'gabinete' ? 'processes-sector--gabinete' : 'processes-sector--cartorio');

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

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
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para ver os processos</h2>
          <p>Seu perfil não permite ler processos. Fale com a chefia.</p>
        </section>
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
  const [query, setQuery] = useState(() => deepCnj ?? '');
  const [view, setView] = useState<View>({ status: 'loading' });
  const [reloads, setReloads] = useState(0);
  const [shown, setShown] = useState<Column[]>(allColumns);
  const [menuOpen, setMenuOpen] = useState(false);
  const [classOptions, setClassOptions] = useState<string[]>([]);
  // Filtros do Acervo (REI-736): ficam na URL para sobreviver ao voltar da página do processo.
  const sectorFilter = params.get('setor');
  const classFilter = params.get('classe');
  const priorityParam = params.get('prioridade');
  const priorityFilter = (LAW_LEGAL_PRIORITY_CODES as readonly string[]).includes(priorityParam ?? '') ? priorityParam as LawLegalPriorityCode : null;
  const [targets, setTargets] = useState<Array<{ id: string; name: string }>>([]);
  const [moveFailed, setMoveFailed] = useState(false);
  // Deep-link REI-673: URL `cnj` é a fonte; selectedCnj cobre o clique antes do router atualizar.
  const [selectedCnj, setSelectedCnj] = useState<string | null>(() => deepCnj);
  const [urlCnj, setUrlCnj] = useState(deepCnj);
  const [panelPatch, setPanelPatch] = useState<PanelPatch | null>(null);

  useEffect(() => {
    let live = true;
    const search = new URLSearchParams();
    if (query.trim()) search.set('q', query.trim());
    if (sectorFilter) search.set('sector', sectorFilter);
    if (classFilter) search.set('class', classFilter);
    if (priorityFilter) search.set('priority', priorityFilter);
    const suffix = search.toString() ? `?${search.toString()}` : '';
    lawGet<{ processes: LawProcessListItem[] }>(`/processes${suffix}`)
      .then((result) => { if (live) setView({ status: 'ready', items: result.processes }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [query, sectorFilter, classFilter, priorityFilter, reloads]);

  useEffect(() => {
    let live = true;
    lawGet<LawProcessSummary>('/processes/summary')
      .then((summary) => { if (live) setClassOptions(summary.classes.flatMap((entry) => (entry.label ? [entry.label] : []))); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [reloads]);

  useEffect(() => {
    let live = true;
    lawGet<{ sectors: Array<{ id: string; name: string }> }>('/process-sectors').then((result) => { if (live) setTargets(result.sectors); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  async function moveTo(item: LawProcessListItem, sectorId: string) {
    setMoveFailed(false);
    try {
      await lawSend('POST', `/processes/${encodeURIComponent(item.cnj)}/sector`, { sectorId });
      setReloads((current) => current + 1);
    } catch { setMoveFailed(true); }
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
  const filtering = Boolean(query.trim() || sectorFilter || classFilter || priorityFilter);
  function clearFilters() {
    setQuery('');
    writeParams({ setor: null, classe: null, prioridade: null, cnj: null });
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
          <input type="search" placeholder="Buscar por número CNJ" aria-label="Buscar por número CNJ" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          <select aria-label="Filtrar por classe" value={classFilter ?? ''} onChange={(event) => writeParams({ classe: event.target.value || null })}>
            <option value="">Todas as classes</option>
            {classFilter && !classOptions.includes(classFilter) && <option value={classFilter}>{classFilter}</option>}
            {classOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Filtrar por setor" value={sectorFilter ?? ''} onChange={(event) => writeParams({ setor: event.target.value || null })}>
            <option value="">Todos os setores</option>
            {targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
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
          <Button onClick={() => { setView({ status: 'loading' }); setReloads((current) => current + 1); }}>Tentar de novo</Button>
        </div>
      )}
      {view.status === 'ready' && view.items.length === 0 && (
        <div className="route-state" style={{ padding: 16 }}>
          <h2>{filtering ? 'Nenhum processo encontrado' : 'Nenhum processo cadastrado'}</h2>
          <p>{filtering ? 'Nenhum processo combina com a busca e os filtros escolhidos. Ajuste ou limpe os filtros.' : 'Cadastre um processo pelo número CNJ. A consulta ao DataJud e ao DJEN roda em segundo plano depois de salvar.'}</p>
        </div>
      )}
      {moveFailed && <p className="processes-help" role="alert" style={{ padding: '0 16px' }}>Não foi possível mover o processo.</p>}
      {view.status === 'ready' && view.items.length > 0 && (
        <div className="task-table-scroll">
          <table className="task-table processes-table">
            <thead><tr>
              <th>Número CNJ</th>
              {show('sector') && <th>Setor</th>}
              {show('subjects') && <th>Assuntos</th>}
              {show('situation') && <th>Situação</th>}
              {show('lastConsulted') && <th>Última consulta</th>}
              {show('secrecy') && <th>Sigilo</th>}
              {canCreate && targets.length > 0 && <th aria-label="Ações" />}
            </tr></thead>
            <tbody>
              {view.items.map((item) => (
                <tr key={item.id} className={open?.id === item.id ? 'is-open' : undefined}>
                  <td><span className="processes-number"><button type="button" className="processes-row" onClick={() => openProcess(item)}>{item.cnj}</button>{item.hasNews && <NewMark />}</span>
                    <span className={item.className ? 'processes-class' : 'processes-class processes-class--empty'}>{item.className ?? 'Classe não informada'}</span></td>
                  {show('sector') && <td>{item.sector ? (
                    <span className="processes-sector"><span className={`processes-tag ${SECTOR_CLASS(item.sector.name)}`}>{item.sector.name}</span>
                      {item.sector.since && item.sector.origin && <span className="processes-sector-note">{`${daysAgo(item.sector.since)} · ${item.sector.act ? `${item.sector.act} · ` : ''}${originLabel[item.sector.origin]}`}</span>}</span>
                  ) : '—'}</td>}
                  {show('subjects') && <td>{item.subjects.length > 0 ? item.subjects.join(' · ') : '—'}</td>}
                  {show('situation') && <td>{item.situation
                    ? item.situation.text : '—'}</td>}
                  {show('lastConsulted') && <td className="processes-date">{item.lastConsultedAt && item.lastConsultedSource
                    ? shortDate(item.lastConsultedAt) : '—'}</td>}
                  {show('secrecy') && <td><span className={`processes-tag${item.confidentialityLevel > 0 ? ' processes-tag--secret' : ''}`}>
                    {secrecyLabel(item.confidentialityLevel)}</span></td>}
                  {canCreate && targets.length > 0 && (() => {
                    const other = targets.find((target) => target.id !== item.sector?.id);
                    return <td>{other && (
                      <ActionMenu label={`Ações do processo ${item.cnj}`}>
                        <li><button type="button" onClick={() => void moveTo(item, other.id)}>Mover para o {other.name}</button></li>
                      </ActionMenu>
                    )}</td>;
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && typeof document !== 'undefined' && createPortal(
        <ViewTransition enter="law-slide-in" exit="law-slide-out" update={processSwap} default="none">
          <ModalDialog as="aside" key={open.cnj} className="processes-detail" aria-label="Detalhe do processo" onClose={closeProcess}>
            <header className="pd-head">
              <div className="pd-title">
                <h2>{open.cnj}</h2>
                <p>{[open.className ?? 'Classe não informada', ...open.subjects].join(' · ')}</p>
              </div>
              {open.situation && <span className="pd-chip pd-chip--status">{open.situation.text}</span>}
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
                setReloads((count) => count + 1);
              }}
              onSituationSaved={(situation) => {
                setPanelPatch((current) => ({ ...current, situation }));
                setReloads((count) => count + 1);
              }}
            />
            <footer className="pd-foot">
              <button type="button" className="fs-btn" onClick={closeProcess}>Fechar</button>
            </footer>
          </ModalDialog>
        </ViewTransition>,
        document.body,
      )}
    </section>
    </>
  );
}
