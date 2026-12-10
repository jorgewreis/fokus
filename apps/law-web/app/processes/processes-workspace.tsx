'use client';

import { StreamIcon } from '../stream-icon';
import Button from '../action-button';
import type { LawProcess, LawProcessListItem } from '@fokus/contracts';
import { PageShell } from '@fokus/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { lawGet, lawSend } from '../../lib/law-api';
import { ActionMenu } from '../tasks/task-table';
import { useLawSession } from '../session-context';
import { CourtConsultationsBlock } from '../tasks/court-consultations';
import { DefendantsBlock } from './defendants-block';
import { InclusionsBlock } from './inclusions-block';
import { LegalPrioritiesBlock } from './legal-priorities-block';
import { LinkedTasksBlock } from './linked-tasks-block';
import { MetadataBlock } from './metadata-block';
import { ProcessesOverview } from './processes-overview';
import { SituationBlock } from './situation-block';
import { COURT_CONSULTATION_RESTRICTED_NOTE, parseSecrecyLevel, secrecyLabel, shortDate } from './labels';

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

export function ProcessesWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('process.read'));
  const canCreate = Boolean(authorization?.permissions.includes('process.create'));
  return (
    <PageShell className="tasks processes">
      <header className="tasks-heading">
        <h1>Processos</h1>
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
      <rect x="0.5" y="0.5" width="27" height="15" rx="4" fill="#e7ebc9" stroke="#b7be7e" />
      <text x="14" y="11.5" textAnchor="middle" fontSize="9" fontWeight="700" fontFamily="inherit" fill="#4f5a1c">NEW</text>
    </svg>
  );
}

type PanelPatch = Partial<Pick<LawProcessListItem, 'situation' | 'className' | 'subjects' | 'confidentialityLevel'>>;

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
  const [sectorFilter, setSectorFilter] = useState<string | null>(null);
  const [targets, setTargets] = useState<Array<{ id: string; name: string }>>([]);
  const [moveFailed, setMoveFailed] = useState(false);
  // Deep-link REI-673: URL `cnj` é a fonte; selectedCnj cobre o clique antes do router atualizar.
  const [selectedCnj, setSelectedCnj] = useState<string | null>(() => deepCnj);
  const [urlCnj, setUrlCnj] = useState(deepCnj);
  const [panelPatch, setPanelPatch] = useState<PanelPatch | null>(null);

  useEffect(() => {
    let live = true;
    const search = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
    lawGet<{ processes: LawProcessListItem[] }>(`/processes${search}`)
      .then((result) => { if (live) setView({ status: 'ready', items: result.processes }); })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [query, reloads]);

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

  function writeCnjParam(cnj: string | null) {
    const next = new URLSearchParams(params.toString());
    if (cnj) next.set('cnj', cnj);
    else next.delete('cnj');
    const qs = next.toString();
    router.replace(qs ? `/processos/lista?${qs}` : '/processos/lista', { scroll: false });
  }

  function openProcess(item: LawProcessListItem) {
    setSelectedCnj(item.cnj);
    setPanelPatch(null);
    writeCnjParam(item.cnj);
  }

  function closeProcess() {
    setSelectedCnj(null);
    setPanelPatch(null);
    writeCnjParam(null);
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
    {view.status === 'ready' && view.items.length > 0 && !query.trim() && <ProcessesOverview items={view.items} />}
    <section className="tasks-panel processes-panel" aria-label="Lista de processos">
      <div className="processes-toolbar">
        <input type="search" placeholder="Buscar por número CNJ" aria-label="Buscar por número CNJ" value={query}
          onChange={(event) => setQuery(event.target.value)} />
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
      {view.status === 'loading' && <p className="panel-note" role="status" style={{ padding: 16 }}>Carregando os processos…</p>}
      {view.status === 'failed' && (
        <div className="route-state" role="alert" style={{ padding: 16 }}>
          <h2>Não foi possível carregar os processos</h2>
          <p>Tente de novo em instantes. Se persistir, avise a chefia.</p>
          <Button onClick={() => { setView({ status: 'loading' }); setReloads((current) => current + 1); }}>Tentar de novo</Button>
        </div>
      )}
      {view.status === 'ready' && view.items.length === 0 && (
        <div className="route-state" style={{ padding: 16 }}>
          <h2>{query.trim() ? 'Nenhum processo encontrado' : 'Nenhum processo cadastrado'}</h2>
          <p>Cadastre um processo pelo número CNJ. A consulta ao DataJud e ao DJEN roda em segundo plano depois de salvar.</p>
        </div>
      )}
      {view.status === 'ready' && view.items.length > 0 && show('sector') && targets.length > 0 && (
        <div className="processes-chips" role="group" aria-label="Filtrar por setor">
          <button type="button" className="task-chip" aria-pressed={sectorFilter === null} onClick={() => setSectorFilter(null)}>Todos {view.items.length}</button>
          {targets.map((target) => (
            <button key={target.id} type="button" className="task-chip" aria-pressed={sectorFilter === target.id} onClick={() => setSectorFilter(target.id)}>
              {target.name} {view.items.filter((item) => item.sector?.id === target.id).length}
            </button>
          ))}
          {moveFailed && <span className="processes-help" role="alert">Não foi possível mover o processo.</span>}
        </div>
      )}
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
              {view.items.filter((item) => !sectorFilter || item.sector?.id === sectorFilter).map((item) => (
                <tr key={item.id} className={open?.id === item.id ? 'is-open' : undefined}>
                  <td><span className="processes-number"><button type="button" className="processes-row" onClick={() => openProcess(item)}>{item.cnj}</button>{item.hasNews && <NewMark />}</span>
                    <span className={item.className ? 'processes-class' : 'processes-class processes-class--empty'}>{item.className ?? 'Classe não informada'}</span></td>
                  {show('sector') && <td>{item.sector ? (
                    <span className="processes-sector"><span className={`processes-tag ${SECTOR_CLASS(item.sector.name)}`}>{item.sector.name}</span>
                      <span className="processes-sector-note">{item.sector.since && item.sector.origin
                        ? `${daysAgo(item.sector.since)} · ${item.sector.act ? `${item.sector.act} · ` : ''}${originLabel[item.sector.origin]}` : 'Setor padrão'}</span></span>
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
        <aside key={open.cnj} className="processes-detail" role="dialog" aria-label="Detalhe do processo" tabIndex={-1} autoFocus
          onKeyDown={(event) => { if (event.key === 'Escape') closeProcess(); }}>
          <header>
            <div>
              <p className="panel-note">Processo</p>
              <h2>{open.cnj}</h2>
              <p className="panel-note">{open.className ?? 'Classe não informada'} · {secrecyLabel(open.confidentialityLevel)}</p>
            </div>
            <Button appearance="subtle" aria-label="Fechar" onClick={closeProcess}><StreamIcon name="Remove-Square-1--Streamline-Ultimate.png" /></Button>
          </header>
          {open.confidentialityLevel >= 1 && <p className="panel-note" role="status">{COURT_CONSULTATION_RESTRICTED_NOTE}</p>}
          <MetadataBlock
            key={`m-${open.cnj}`}
            item={open}
            canCreate={canCreate}
            onSaved={(process: LawProcess) => {
              if (process.cnj !== selectedCnj) return;
              setPanelPatch((current) => ({
                ...current,
                className: process.className,
                subjects: process.subjects,
                confidentialityLevel: process.confidentialityLevel,
              }));
              setReloads((count) => count + 1);
            }}
          />
          <SituationBlock
            key={`s-${open.cnj}-${open.situation?.origin ?? 'none'}-${open.situation?.text ?? ''}`}
            item={open}
            canCreate={canCreate}
            onSaved={(situation) => {
              setPanelPatch((current) => ({ ...current, situation }));
              setReloads((count) => count + 1);
            }}
          />
          <LegalPrioritiesBlock key={`p-${open.cnj}`} cnj={open.cnj} />
          {open.confidentialityLevel >= 2 && (
            <InclusionsBlock key={`i-${open.id}`} processId={open.id} canManage={canManageInclusions} />
          )}
          <CourtConsultationsBlock key={open.cnj} cnj={open.cnj} confidentialityLevel={open.confidentialityLevel} />
          <LinkedTasksBlock key={`t-${open.cnj}`} cnj={open.cnj} />
          <DefendantsBlock key={`d-${open.cnj}`} cnj={open.cnj} canCreate={canCreate} />
        </aside>,
        document.body,
      )}
    </section>
    </>
  );
}

/** Overlay local no painel (situação/metadados) enquanto a lista ainda não refletiu o PUT. */
function applyPanelPatch(item: LawProcessListItem, patch: PanelPatch | null): LawProcessListItem {
  if (!patch) return item;
  return {
    ...item,
    ...(patch.situation !== undefined ? { situation: patch.situation } : {}),
    ...(patch.className !== undefined ? { className: patch.className } : {}),
    ...(patch.subjects !== undefined ? { subjects: patch.subjects } : {}),
    ...(patch.confidentialityLevel !== undefined ? { confidentialityLevel: patch.confidentialityLevel } : {}),
  };
}
