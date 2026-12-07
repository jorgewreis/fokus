'use client';

import type { LawCourtConsultation, LawCourtConsultationList } from '@fokus/contracts';
import { useCallback, useEffect, useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';

const sourceNames: Record<LawCourtConsultation['source'], string> = { datajud: 'DataJud', djen: 'DJEN' };
const stamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bahia' });
const WATCH_EVERY_MS = 15_000;
const WATCH_LIMIT = 20;
const SHOWN_ENTRIES = 5;
const clock = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bahia' });

const moment = (entry: { date: string | null; at?: string | null }): string => {
  if (entry.at) return clock.format(new Date(entry.at)).replace(',', '');
  return entry.date ? entry.date.split('-').reverse().join('/') : 'sem data';
};

type View = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; list: LawCourtConsultationList };

/**
 * What the external bases returned for the case, with source and date. The lookup runs in the background:
 * this block only asks for it and shows the answer. It never edits the case or its tasks.
 */
export function CourtConsultationsBlock({ cnj }: { cnj: string }) {
  const [view, setView] = useState<View>({ status: 'loading' });
  const [message, setMessage] = useState<string | null>(null);
  const [watching, setWatching] = useState(0);
  const [allEntries, setAllEntries] = useState(false);
  const path = `/processes/${encodeURIComponent(cnj)}/consultations`;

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
      .then((list) => { if (live) setView({ status: 'ready', list }); })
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
      setMessage(error instanceof LawApiError && error.status === 409
        ? 'A consulta externa não está disponível para este processo.'
        : 'Não foi possível concluir a ação.');
    }
  };

  if (view.status === 'loading') return <p className="panel-note" role="status">Carregando as consultas externas…</p>;
  if (view.status === 'failed') return <p className="panel-note" role="status">Não foi possível carregar as consultas externas.</p>;

  const { list } = view;
  const hasNews = list.consultations.some((item) => item.news);
  const succeeded = (item: LawCourtConsultation) => item.status === 'done' && item.entries.length > 0;
  const consulted = list.consultations.filter((item) => item.consultedAt);
  const lastConsultedAt = consulted.map((item) => item.consultedAt!).sort().at(-1);
  const merged = list.consultations
    .flatMap((item) => item.entries.map((entry) => ({ ...entry, source: item.source })))
    .sort((x, y) => (y.at ?? y.date ?? '').localeCompare(x.at ?? x.date ?? ''));
  const anySuccess = list.consultations.some(succeeded);
  return (
    <section className={`panel-process panel-consultations${anySuccess ? ' panel-consultations--ok' : ''}`} aria-label="Consultas externas">
      <h3>Consultas externas</h3>
      {!list.available && <p className="panel-note">A consulta externa não está disponível neste ambiente ou para este processo.</p>}
      {list.consultations.length === 0 && list.available && (
        <p className="panel-note">Nenhuma consulta feita ainda. A ausência de consulta não indica que não haja movimentações ou publicações.</p>
      )}
      {consulted.length > 0 && (
        <p className="panel-stamp">
          Consultado em {stamp.format(new Date(lastConsultedAt!))}
          {hasNews && <span className="fs-badge fs-badge-primary">Novidade</span>}
        </p>
      )}
      {merged.length > 0 && (
        <ul className="panel-entries">
          {(allEntries ? merged : merged.slice(0, SHOWN_ENTRIES)).map((entry, index) => (
            <li key={index}>
              <span>{moment(entry)}{entry.code ? ` · ${entry.code}` : ''} · {entry.title}</span>
              <span className="panel-source-tag" title={`Origem: ${sourceNames[entry.source]}`}>{sourceNames[entry.source]}</span>
            </li>
          ))}
          {merged.length > SHOWN_ENTRIES && (
            <li><button type="button" className="panel-link" onClick={() => setAllEntries((value) => !value)}>
              {allEntries ? 'Mostrar menos' : `Ver todos os ${merged.length} registros`}</button></li>
          )}
        </ul>
      )}
      {/* Em caso de sucesso o aviso genérico é dispensado; vazio, falha e espera mantêm o aviso, com a origem em tag. */}
      {list.consultations.filter((item) => !succeeded(item)).map((item) => (
        <p className="panel-note" key={item.source}>
          <span className="panel-source-tag">{sourceNames[item.source]}</span> {item.consultedAt ? '' : 'Ainda não consultado. '}{item.notice}
        </p>
      ))}
      {message && <p className="panel-note" role="status">{message}</p>}
      <div className="panel-actions">
        {list.available && <button type="button" onClick={() => void act('', 'Consulta pedida. Ela roda em segundo plano e o resultado aparece aqui.')}>Consultar agora</button>}
        {hasNews && <button type="button" onClick={() => void act('/seen', null)}>Marcar como visto</button>}
      </div>
    </section>
  );
}
