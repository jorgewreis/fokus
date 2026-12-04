'use client';

import Button from '@atlaskit/button/default/button';
import type {
  LawAllocationTrailEntry,
  LawAllocationTrailMode,
  LawAuditRecord,
  LawAuditRecordDetail,
  LawWorkSpaceSummary,
} from '@fokus/contracts';
import { EmptyState, PageShell } from '@fokus/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { lawGet } from '../../lib/law-api';
import { useLawSession } from '../session-context';
import { personName, plural } from '../tasks/format';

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
    <PageShell className="tasks">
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

function Audit() {
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState('');
  const spaces = useRead<LawWorkSpaceSummary[]>('/workspaces', attempt);
  const space = spaces?.value?.find((item) => item.id === chosen) ?? spaces?.value?.[0];
  const base = space ? `/workspaces/${encodeURIComponent(space.id)}/audit/records` : null;
  const records = useRead<LawAuditRecord[]>(base && `${base}?${new URLSearchParams({ q: query })}`, attempt);
  const detail = useRead<LawAuditRecordDetail>(base && selected ? `${base}/${encodeURIComponent(selected)}` : null, attempt);

  function search(event: FormEvent) {
    event.preventDefault();
    setSelected(null);
    setQuery(text.trim());
  }

  if (spaces?.failed || records?.failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a auditoria</h2>
        <Button onClick={() => setAttempt((current) => current + 1)}>Tentar novamente</Button>
      </section>
    );
  }
  if (spaces?.value && !space) return <EmptyState title="Nenhum espaço de trabalho ativo"><p>A unidade ainda não tem um espaço de Gestão de Expedições ativo.</p></EmptyState>;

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
      {!records ? <p className="audit-note" role="status">Carregando registros…</p> : records.value?.length === 0 ? (
        <EmptyState title="Nenhum registro"><p>Nenhuma expedição ou tarefa visível corresponde à busca.</p></EmptyState>
      ) : (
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
      )}
      {selected && !detail && <p className="audit-note" role="status">Carregando o registro…</p>}
      {detail?.failed && <p className="tasks-alert" role="alert">Não foi possível abrir o registro.</p>}
      {detail?.value && <Detail record={detail.value} />}
    </div>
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
