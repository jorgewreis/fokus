'use client';

import Button from '../action-button';
import type {
  LawAllocationTrailEntry,
  LawAllocationTrailMode,
  LawAuditRecord,
  LawAuditRecordDetail,
  LawAuditRecordsPage,
} from '@fokus/contracts';
import { EmptyState, KpiTile, LoadingState, PageShell } from '@fokus/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { lawGet } from '../../lib/law-api';
import { useWorkspaces } from '../../lib/law-query';
import { useLawSession } from '../session-context';
import { personName, plural } from '../tasks/format';
import { percent, stagger } from '../analytics/charts';

const modeNames: Record<LawAllocationTrailMode, string> = {
  manual: 'Atribuição manual',
  rule: 'Indicação pela regra',
  lottery: 'Sorteio',
  self_claim: 'Auto-alocação',
  open: 'Sem responsável',
  confirmation: 'Confirmação da chefia',
};

const moment = (value: string): string => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Bahia' });

export function AuditWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('audit.read'));
  return (
    <PageShell className="tasks audit">
      <header className="tasks-heading">
        <h1>Auditoria</h1>
        <p>Versão de origem das expedições e trilha de alocação das tarefas.</p>
      </header>
      {allowed ? <Audit /> : (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para consultar a auditoria</h2>
          <p>Somente os perfis de auditoria consultam esta tela.</p>
        </section>
      )}
    </PageShell>
  );
}

type Loaded<T> = { key: string; value: T | null; failed: boolean };

/** Reads a path whenever it changes; a null path reads nothing. */
function useRead<T>(path: string | null, attempt: number): Loaded<T> | null {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const key = path === null ? null : `${attempt} ${path}`;
  useEffect(() => {
    if (path === null || key === null) return;
    let active = true;
    lawGet<T>(path).then(
      (value) => { if (active) setLoaded({ key, value, failed: false }); },
      () => { if (active) setLoaded({ key, value: null, failed: true }); },
    );
    return () => { active = false; };
  }, [path, key]);
  return loaded?.key === key ? loaded : null;
}

export function Audit() {
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState('');
  const workspaces = useWorkspaces();
  const spaces = workspaces.data ? { value: workspaces.data, failed: false } : workspaces.isError ? { value: null, failed: true } : null;
  const space = spaces?.value?.find((item) => item.id === chosen) ?? spaces?.value?.[0];
  const base = space ? `/workspaces/${encodeURIComponent(space.id)}/audit/records` : null;
  const firstPage = useRead<LawAuditRecordsPage>(base && `${base}?${new URLSearchParams({ q: query })}`, attempt);
  // Páginas seguintes da mesma busca, acrescentadas à primeira; mudar a busca (ou o espaço) descarta-as.
  const [more, setMore] = useState<{ key: string; records: LawAuditRecord[]; nextCursor: string | null; loading: boolean } | null>(null);
  const extra = more && firstPage && more.key === firstPage.key ? more : null;
  const records = firstPage && (firstPage.failed || !firstPage.value ? { ...firstPage, value: null }
    : { ...firstPage, value: [...firstPage.value.records, ...(extra?.records ?? [])] });
  const nextCursor = extra ? extra.nextCursor : firstPage?.value?.nextCursor ?? null;
  const detail = useRead<LawAuditRecordDetail>(base && selected ? `${base}/${encodeURIComponent(selected)}` : null, attempt);

  function loadMore() {
    if (!base || !firstPage || !nextCursor) return;
    const key = firstPage.key;
    setMore({ key, records: extra?.records ?? [], nextCursor, loading: true });
    lawGet<LawAuditRecordsPage>(`${base}?${new URLSearchParams({ q: query, cursor: nextCursor })}`).then(
      (page) => setMore((current) => (current?.key === key ? { key, records: [...current.records, ...page.records], nextCursor: page.nextCursor, loading: false } : current)),
      () => setMore((current) => (current?.key === key ? { ...current, loading: false } : current)),
    );
  }

  function search(event: FormEvent) {
    event.preventDefault();
    setSelected(null);
    setQuery(text.trim());
  }

  if (spaces?.failed || records?.failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a auditoria</h2>
        <Button onClick={() => { if (spaces?.failed) void workspaces.refetch(); setAttempt((current) => current + 1); }}>Tentar novamente</Button>
      </section>
    );
  }
  if (spaces?.value && !space) return <EmptyState illustration="workspace" title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;

  return (
    <div className="tasks-panel">
      {spaces?.value && spaces.value.length > 1 && (
        <label className="tasks-space">Espaço de trabalho
          <select value={space?.id} onChange={(event) => { setSelected(null); setChosen(event.target.value); }}>
            {spaces.value.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      )}
      <form className="tasks-toolbar" role="search" onSubmit={search}>
        <input type="search" aria-label="Buscar por título da expedição ou número do processo" placeholder="Título ou número do processo"
          maxLength={100} value={text} onChange={(event) => setText(event.target.value)} />
        <Button type="submit">Buscar</Button>
      </form>
      {records?.value && records.value.length > 0 && <Summary records={records.value} searching={query !== ''} />}
      {!records ? <LoadingState variant="list" label="Carregando registros…" /> : records.value?.length === 0 ? (
        <EmptyState illustration="search" title="Nenhum registro"><p>Nenhuma expedição ou tarefa visível corresponde à busca.</p></EmptyState>
      ) : (
        <section className="audit-list">
        <header className="audit-list__head"><h2>Registros</h2><p>{plural(records.value?.length ?? 0, 'registro', 'registros')}{query ? ` para “${query}”` : ', do mais recente ao mais antigo'}</p></header>
        <ul className="audit-records" aria-label="Registros encontrados">
          {records.value?.map((record) => (
            <li key={record.id}>
              <button type="button" aria-pressed={selected === record.id} onClick={() => setSelected(record.id)}>
                <strong>{record.title}</strong>
                <span>{record.kind === 'expedition' ? 'Expedição' : 'Tarefa avulsa'} · {record.cnj} · {moment(record.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
        {nextCursor && (
          <p className="audit-note audit-more">
            <Button onClick={loadMore} isDisabled={Boolean(extra?.loading)}>{extra?.loading ? 'Carregando…' : 'Mostrar mais registros'}</Button>
          </p>
        )}
        </section>
      )}
      {selected && !detail && <LoadingState variant="lines" label="Carregando o registro…" count={5} />}
      {detail?.failed && <p className="tasks-alert" role="alert">Não foi possível abrir o registro.</p>}
      {detail?.value && <Detail record={detail.value} />}
    </div>
  );
}

function Summary({ records, searching }: { records: LawAuditRecord[]; searching: boolean }) {
  const total = records.length;
  const expeditions = records.filter((record) => record.kind === 'expedition').length;
  const loose = total - expeditions;
  const migrated = records.filter((record) => record.migratedTemplate).length;
  const cards = [
    { title: 'Registros', value: total, unit: total === 1 ? 'registro' : 'registros', hint: searching ? 'que correspondem à busca' : 'visíveis para o seu perfil' },
    { title: 'Expedições', value: expeditions, unit: expeditions === 1 ? 'expedição' : 'expedições', hint: `${percent(expeditions, total)}% dos registros` },
    { title: 'Tarefas avulsas', value: loose, unit: loose === 1 ? 'tarefa' : 'tarefas', hint: `${percent(loose, total)}% dos registros` },
    { title: 'Modelos migrados', value: migrated, unit: migrated === 1 ? 'registro' : 'registros', hint: 'seguem hoje outra versão do modelo' },
  ];
  return (
    <section className="audit-summary" aria-label="Resumo da auditoria">
      <div className="audit-summary__kpis">
        {cards.map((card, index) => (
          <KpiTile key={card.title} title={card.title} value={card.value} unit={card.unit} hint={card.hint} index={index} />
        ))}
      </div>
      <div className="audit-summary__split" style={stagger(4)}>
        <ul className="audit-legend" aria-label="Composição dos registros">
          <li><i style={{ background: 'var(--law-chart-cat-1)' }} />Expedições {expeditions}</li>
          <li><i style={{ background: 'var(--law-chart-cat-2)' }} />Tarefas avulsas {loose}</li>
        </ul>
        <div className="audit-meter" role="img" aria-label={`${percent(expeditions, total)}% expedições e ${percent(loose, total)}% tarefas avulsas`}>
          <span style={{ width: `${percent(expeditions, total)}%`, background: 'var(--law-chart-cat-1)' }} />
          <span style={{ width: `${percent(loose, total)}%`, background: 'var(--law-chart-cat-2)' }} />
        </div>
      </div>
      <p className="analytics__insight" style={stagger(5)}>
        {migrated > 0 ? `${plural(migrated, 'registro foi', 'registros foram')} migrado${migrated === 1 ? '' : 's'} para outra versão do modelo depois da criação. Abra o registro para ver a versão de origem.` : 'Nenhum registro foi migrado de modelo. A versão de origem de cada expedição permanece a original.'}
      </p>
    </section>
  );
}

function entryText(entry: LawAllocationTrailEntry): string {
  const who = entry.assignee ? personName(entry.assignee) : 'ninguém';
  return `${moment(entry.occurredAt)} · ${modeNames[entry.mode]}: ${who} · registrado por ${personName(entry.actor)}`;
}

function Detail({ record }: { record: LawAuditRecordDetail }) {
  const version = record.templateVersion;
  return (
    <section className="audit-detail" aria-label={`Auditoria de ${record.title}`}>
      <h2>{record.title}</h2>
      {record.kind === 'expedition' && (
        version && record.template ? (
          <>
            <p>Modelo “{record.template.name}”, versão {version.number}, publicada em {moment(version.publishedAt)}.</p>
            <ol aria-label="Conteúdo da versão de origem">
              {version.tasks.map((task) => <li key={task.position}>{task.title} · {plural(task.dueInDays, 'dia', 'dias')}</li>)}
            </ol>
          </>
        ) : <p>Expedição criada sem modelo.</p>
      )}
      {record.migratedTemplate && (
        <p>Depois migrada: segue hoje o modelo “{record.migratedTemplate.name}”, versão {record.migratedTemplate.version}.</p>
      )}
      {record.tasks.map((task) => (
        <article key={task.id}>
          <h3>{task.title}</h3>
          <p>{task.stage} · {task.assignee ? personName(task.assignee) : 'Sem responsável'}</p>
          {task.trail.length === 0 ? <p>Sem alterações de alocação registradas.</p> : (
            <ol aria-label={`Trilha de alocação de ${task.title}`}>
              {task.trail.map((entry, index) => (
                <li key={index}>
                  {entryText(entry)}
                  {entry.draw && (
                    <span className="audit-draw">
                      Semente {entry.draw.seed}. Candidatos: {entry.draw.candidates.map((candidate) => `${personName(candidate)} (${candidate.openTasks})`).join(', ')}.
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </article>
      ))}
    </section>
  );
}
