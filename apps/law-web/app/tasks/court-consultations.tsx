'use client';

import { tipProps } from '../hint-layer';
import type { LawCourtConsultation, LawCourtConsultationList, LawCourtEntry, LawMovementLinks, LawMovementTaskRef } from '@fokus/contracts';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { COURT_CONSULTATION_RESTRICTED_NOTE } from '../processes/labels';
import { ActionMenu } from './task-table';
import { TaskTitle } from './task-title';
import { LoadingState } from '@fokus/ui';

const sourceNames: Record<LawCourtConsultation['source'], string> = { datajud: 'DataJud', djen: 'DJEN' };
const stamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bahia' });
const WATCH_EVERY_MS = 15_000;
const WATCH_LIMIT = 20;
const SHOWN_ENTRIES = 5;
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' });
const hour = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' });

/** Same key the API builds: the DataJud gives no id of its own, so the code with its date and time stands for the movement. */
const keyOf = (entry: LawCourtEntry): string | null => entry.code ? `${entry.code}:${entry.at ?? entry.date ?? ''}` : null;
const when = (iso: string | null): string => iso ? `${dayKey.format(new Date(iso)).split('-').reverse().join('/')} ${hour.format(new Date(iso))}` : 'sem data';
const NO_LINKS: LawMovementLinks = { links: [], suggestions: [], candidates: [] };

function TaskFacts({ task }: { task: LawMovementTaskRef }) {
  return (
    <p className="consult__facts">
      <span>Tipo: <b>{task.typeName}</b></span>
      <span>Responsável: <b>{task.assigneeName ?? 'Sem responsável'}</b></span>
      <span>Concluída em: <b>{when(task.completedAt)}</b></span>
      <span>Prazo: <b>{task.dueAt ? when(task.dueAt).split(' ')[0] : 'Sem prazo'}</b></span>
      <span>Etapa: <b>{task.stage}</b></span>
    </p>
  );
}

type Merged = LawCourtEntry & { source: LawCourtConsultation['source'] };

/** The calendar day of an entry in the unit time zone: from its instant when it has one, else its date. */
const entryDay = (entry: LawCourtEntry): string => entry.at ? dayKey.format(new Date(entry.at)) : (entry.date ?? '');

const dayHeading = (key: string, now: Date): string => {
  if (!key) return 'Sem data';
  if (key === dayKey.format(now)) return 'Hoje';
  if (key === dayKey.format(new Date(now.getTime() - 86_400_000))) return 'Ontem';
  return key.split('-').reverse().join('/');
};

const counted = (item: LawCourtConsultation): string => {
  const total = item.entries.length;
  const noun = item.source === 'datajud' ? (total === 1 ? 'movimento' : 'movimentos') : (total === 1 ? 'publicação' : 'publicações');
  return `${sourceNames[item.source]} ${total} ${noun}`;
};

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; list: LawCourtConsultationList };

/**
 * What the external bases returned for the case, with source and date. The lookup runs in the background:
 * this block only asks for it and shows the answer. It never edits the case or its tasks.
 */
export function CourtConsultationsBlock({ cnj, confidentialityLevel }: { cnj: string; confidentialityLevel?: number }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  const [message, setMessage] = useState<string | null>(null);
  const [watching, setWatching] = useState(0);
  const [allEntries, setAllEntries] = useState(false);
  const [links, setLinks] = useState<LawMovementLinks>(NO_LINKS);
  const [ignored, setIgnored] = useState<readonly string[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const [otherTask, setOtherTask] = useState('');
  const [only, setOnly] = useState<'all' | LawCourtConsultation['source']>('all');
  const path = `/processes/${encodeURIComponent(cnj)}/consultations`;
  const linksPath = `/processes/${encodeURIComponent(cnj)}/movement-links`;

  const loadLinks = useCallback(async () => {
    try { setLinks(await lawGet<LawMovementLinks>(linksPath)); } catch { /* sem vínculos a mostrar: a linha do tempo segue igual */ }
  }, [linksPath]);
  useEffect(() => {
    let live = true;
    lawGet<LawMovementLinks>(linksPath).then((next) => { if (live) setLinks(next); }, () => { /* sem vínculos a mostrar */ });
    return () => { live = false; };
  }, [linksPath]);

  const bind = async (workItemId: string, movementKey: string) => {
    setMessage(null);
    try {
      await lawSend('POST', linksPath, { workItemId, movementKey });
      setPicking(null);
      await loadLinks();
    } catch (error) {
      setMessage(error instanceof LawApiError && error.status === 409
        ? 'Este movimento ou esta tarefa já está vinculado.' : 'Não foi possível vincular a tarefa.');
      await loadLinks();
    }
  };
  const unbind = async (workItemId: string) => {
    setMessage(null);
    try { await lawSend('DELETE', `${linksPath}/${encodeURIComponent(workItemId)}`); await loadLinks(); } catch { setMessage('Não foi possível desfazer o vínculo.'); }
  };

  const load = useCallback(async () => {
    try {
      setView({ status: 'ready', list: await lawGet<LawCourtConsultationList>(path) });
    } catch {
      setView((current) => (current.status === 'ready' ? current : { status: 'failed' }));
    }
  }, [path]);

  useEffect(() => {
    let live = true;
    lawGet<LawCourtConsultationList>(path)
      .then((list) => {
        if (!live) return;
        setView({ status: 'ready', list });
        // Consulta já pedida (por outra aba ou pelo cadastro) segue pendente: acompanhar até o resultado aparecer.
        if (list.consultations.some((item) => item.status === 'pending' || item.status === 'running')) setWatching((count) => count || 1);
      })
      .catch(() => { if (live) setView({ status: 'failed' }); });
    return () => { live = false; };
  }, [path]);

  // After a request the answer takes a worker cycle: look again a few times, then stop.
  useEffect(() => {
    if (!watching || watching > WATCH_LIMIT) return;
    const timer = setTimeout(() => { void load().then(() => setWatching((count) => count + 1)); }, WATCH_EVERY_MS);
    return () => clearTimeout(timer);
  }, [watching, load]);

  const act = async (suffix: '' | '/seen', done: string | null) => {
    setMessage(null);
    try {
      await lawSend('POST', `${path}${suffix}`);
      setMessage(done);
      if (suffix === '') setWatching(1);
      await load();
    } catch (error) {
      if (error instanceof LawApiError && error.status === 409) {
        setMessage(error.code === 'court_consultation_restricted'
          ? COURT_CONSULTATION_RESTRICTED_NOTE
          : 'A consulta externa não está disponível para este processo.');
      } else {
        setMessage('Não foi possível concluir a ação.');
      }
    }
  };

  if (view.status === 'loading') return <LoadingState variant="lines" label="Carregando as consultas externas…" />;
  if (view.status === 'failed') return <p className="panel-note" role="status">Não foi possível carregar as consultas externas.</p>;

  const { list } = view;
  const hasNews = list.consultations.some((item) => item.news);
  const succeeded = (item: LawCourtConsultation) => item.status === 'done' && item.entries.length > 0;
  const consulted = list.consultations.filter((item) => item.consultedAt);
  const lastConsultedAt = consulted.map((item) => item.consultedAt!).sort().at(-1);
  const merged: Merged[] = list.consultations
    .flatMap((item) => item.entries.map((entry) => ({ ...entry, source: item.source })))
    .sort((x, y) => (y.at ?? y.date ?? '').localeCompare(x.at ?? x.date ?? ''));
  const sources = list.consultations.filter((item) => item.entries.length > 0);
  const shownSource = sources.some((item) => item.source === only) ? only : 'all';
  const filtered = shownSource === 'all' ? merged : merged.filter((entry) => entry.source === shownSource);
  const visible = allEntries ? filtered : filtered.slice(0, SHOWN_ENTRIES);
  const now = new Date();
  const days: { key: string; entries: Merged[] }[] = [];
  for (const entry of visible) {
    const key = entryDay(entry);
    const day = days.find((item) => item.key === key);
    if (day) day.entries.push(entry); else days.push({ key, entries: [entry] });
  }
  const anySuccess = list.consultations.some(succeeded);
  const busy = list.consultations.some((item) => item.status === 'pending' || item.status === 'running');
  return (
    <section className={`panel-process panel-consultations consult${anySuccess ? ' panel-consultations--ok' : ''}`} aria-label="Consultas externas">
      <div className="consult__head">
        <h3>Consultas externas</h3>
        {hasNews && <span className="consult__news">Novidade</span>}
        {busy && <span className="consult__busy" role="status"><i aria-hidden="true" />Consultando no servidor</span>}
        {list.available && <button type="button" className="consult__button" disabled={busy} aria-busy={busy || undefined} onClick={() => void act('', 'Consulta pedida. Ela roda em segundo plano e o resultado aparece aqui.')}>{busy ? 'Consultando…' : 'Consultar agora'}</button>}
        {hasNews && (
          <ActionMenu label="Ações das consultas externas">
            <li><button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void act('/seen', null); }}>Marcar como visto</button></li>
          </ActionMenu>
        )}
      </div>
      {!list.available && (
        <p className="panel-note consult__pad" role="status">
          {confidentialityLevel !== undefined && confidentialityLevel >= 1
            ? COURT_CONSULTATION_RESTRICTED_NOTE
            : 'A consulta externa não está disponível neste ambiente ou para este processo.'}
        </p>
      )}
      {list.consultations.length === 0 && list.available && (
        <p className="panel-note consult__pad">Nenhuma consulta feita ainda. A ausência de consulta não indica que não haja movimentações ou publicações.</p>
      )}
      {consulted.length > 0 && (
        <p className="panel-stamp consult__pad">
          Consultado em {stamp.format(new Date(lastConsultedAt!))}
          {sources.map((item) => ` · ${counted(item)}`).join('')}
        </p>
      )}
      {sources.length > 1 && (
        <div className="consult__filter" role="group" aria-label="Origem dos registros">
          <button type="button" aria-pressed={shownSource === 'all'} onClick={() => { setOnly('all'); setAllEntries(false); }}>Todos · {merged.length}</button>
          {sources.map((item) => (
            <button type="button" key={item.source} aria-pressed={shownSource === item.source}
              onClick={() => { setOnly(item.source); setAllEntries(false); }}>{sourceNames[item.source]} · {item.entries.length}</button>
          ))}
        </div>
      )}
      {days.map((day) => (
        <div className="consult__day" key={day.key}>
          <h4>{dayHeading(day.key, now)}</h4>
          <ul className="panel-entries consult__rows">
            {day.entries.map((entry, index) => (
              <li key={index}>
                <span className="consult__time">{entry.at ? hour.format(new Date(entry.at)) : '—'}</span>
                <span className="consult__title">{entry.title}{entry.code ? <small>código {entry.code}</small> : null}</span>
                <span className="panel-source-tag" {...tipProps(`Origem: ${sourceNames[entry.source]}`)}>{sourceNames[entry.source]}</span>
                {entry.source === 'datajud' && (() => {
                  const key = keyOf(entry);
                  const linked = key ? links.links.find((item) => item.movementKey === key) : undefined;
                  if (linked) {
                    return (
                      <div className="consult__linked">
                        <span>Vinculado à tarefa <b><TaskTitle title={linked.task.title} /></b> · {linked.task.assigneeName ?? 'sem responsável'}</span>
                        <ActionMenu label="Ações do vínculo">
                          <li><button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void unbind(linked.task.id); }}>Desfazer vínculo</button></li>
                        </ActionMenu>
                      </div>
                    );
                  }
                  const suggestion = key && !ignored.includes(key) ? links.suggestions.find((item) => item.movementKey === key) : undefined;
                  if (!suggestion || !key) return null;
                  return (
                    <div className="consult__suggest" role="group" aria-label="Sugestão de vínculo">
                      <div className="consult__headline">
                        <b>{suggestion.task.title}</b>
                        <span className="consult__tag">Sugestão · mesmo tipo, mesmo dia</span>
                      </div>
                      <TaskFacts task={suggestion.task} />
                      {picking === key && (
                        <div className="consult__pick">
                          <select aria-label="Escolher outra tarefa" value={otherTask} onChange={(event) => setOtherTask(event.target.value)}>
                            <option value="">Escolha a tarefa…</option>
                            {links.candidates.map((task) => <option key={task.id} value={task.id}>{task.title} · {task.typeName}</option>)}
                          </select>
                          <button type="button" disabled={!otherTask} onClick={() => void bind(otherTask, key)}>Confirmar</button>
                        </div>
                      )}
                      <div className="consult__choices">
                        <button type="button" className="consult__primary" onClick={() => void bind(suggestion.task.id, key)}>Vincular</button>
                        <button type="button" onClick={() => { setPicking(picking === key ? null : key); setOtherTask(''); }}>Outra tarefa…</button>
                        <button type="button" onClick={() => setIgnored((current) => [...current, key])}>Ignorar</button>
                      </div>
                    </div>
                  );
                })()}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {filtered.length > SHOWN_ENTRIES && (
        <button type="button" className="panel-link consult__more" onClick={() => setAllEntries((value) => !value)}>
          {allEntries ? 'Mostrar menos' : `Ver todos os ${filtered.length} registros`}</button>
      )}
      {/* Em caso de sucesso o aviso genérico é dispensado; vazio, falha e espera mantêm o aviso, com a origem em tag. */}
      {list.consultations.filter((item) => !succeeded(item)).map((item) => (
        <p className="panel-note consult__pad" key={item.source}>
          <span className="panel-source-tag">{sourceNames[item.source]}</span> {item.consultedAt ? '' : 'Ainda não consultado. '}{item.notice}
        </p>
      ))}
      {message && <p className="panel-note consult__pad" role="status">{message}</p>}
    </section>
  );
}
