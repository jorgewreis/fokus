'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageShell } from '@fokus/ui';
import { lawGet, lawGetText } from '../../../lib/law-api';
import { Audit } from '../../audit/audit-workspace';
import { useLawSession } from '../../session-context';
import '../../settings/permissions/permissions-panel.css';
import '../unidade/unidade.css';
import './auditoria.css';

type Change = { label: string; before: string; after: string };
type AuditEvent = {
  id: string; occurredAt: string; topic: string; topicLabel: string; text: string;
  actor: { subject: string; name: string }; affected: { subject: string; name: string } | null; changes: Change[];
};
type AuditList = { events: AuditEvent[]; truncated: boolean; people: Array<{ subject: string; name: string }>; topics: Array<{ id: string; label: string }> };
type Filters = { from: string; to: string; topic: string; actor: string; person: string };

const empty: Filters = { from: '', to: '', topic: '', actor: '', person: '' };
const moment = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'short' });

function queryOf(filters: Filters, format?: 'csv'): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (format) params.set('format', format);
  const text = params.toString();
  return `/unit/audit${text ? `?${text}` : ''}`;
}

/**
 * Auditoria (REI-722): o que mudou na unidade (acessos, perfis, substituições, agenda, afastamentos e políticas), com filtros
 * e CSV, e a trilha de expedições e tarefas que já existia, em outra aba.
 */
export function SistemaAuditoria() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.moduleEnabled && authorization.permissions.includes('audit.read'));
  const [tab, setTab] = useState<'unit' | 'tasks'>('unit');
  return (
    <PageShell className="tasks audit">
      <header className="tasks-heading">
        <h1>Auditoria</h1>
        <p>O que mudou na unidade e a trilha de alocação das tarefas.</p>
      </header>
      {!allowed ? (
        <section className="route-state fs-card" role="status">
          <h2>Sem permissão para consultar a auditoria</h2>
          <p>Somente os perfis de auditoria consultam esta tela.</p>
        </section>
      ) : (
        <>
          <div className="au-tabs" role="tablist" aria-label="Tipo de auditoria">
            <button type="button" role="tab" aria-selected={tab === 'unit'} onClick={() => setTab('unit')}>Alterações da unidade</button>
            <button type="button" role="tab" aria-selected={tab === 'tasks'} onClick={() => setTab('tasks')}>Expedições e tarefas</button>
          </div>
          {tab === 'unit' ? <UnitChanges /> : <Audit />}
        </>
      )}
    </PageShell>
  );
}

function UnitChanges() {
  const [filters, setFilters] = useState<Filters>(empty);
  const [data, setData] = useState<AuditList | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const path = useMemo(() => queryOf(filters), [filters]);

  const load = useCallback(() => lawGet<AuditList>(path).then(setData), [path]);
  useEffect(() => {
    let active = true;
    void lawGet<AuditList>(path).then((next) => { if (active) { setData(next); setFailed(false); } }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [path]);

  const set = (key: keyof Filters) => (value: string) => { setOpen(null); setFilters((current) => ({ ...current, [key]: value })); };

  async function exportCsv() {
    setExporting(true);
    try {
      const text = await lawGetText(queryOf(filters, 'csv'));
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url; link.download = 'auditoria-sistema.csv'; link.click();
      URL.revokeObjectURL(url);
    } catch { setFailed(true); } finally { setExporting(false); }
  }

  if (failed) {
    return (
      <section className="route-state fs-card" role="alert">
        <h2>Não foi possível carregar a auditoria</h2>
        <button className="permissions-secondary-button" type="button" onClick={() => { setFailed(false); void load().catch(() => setFailed(true)); }}>Tentar novamente</button>
      </section>
    );
  }

  return (
    <div className="tasks-panel">
      <form className="au-filters" aria-label="Filtros da auditoria" onSubmit={(event) => event.preventDefault()}>
        <label>De<input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => set('from')(event.target.value)} /></label>
        <label>Até<input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => set('to')(event.target.value)} /></label>
        <label>Assunto
          <select value={filters.topic} onChange={(event) => set('topic')(event.target.value)}>
            <option value="">Todos</option>
            {data?.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.label}</option>)}
          </select>
        </label>
        <label>Quem fez
          <select value={filters.actor} onChange={(event) => set('actor')(event.target.value)}>
            <option value="">Qualquer pessoa</option>
            {data?.people.map((person) => <option key={person.subject} value={person.subject}>{person.name}</option>)}
          </select>
        </label>
        <label>Pessoa afetada
          <select value={filters.person} onChange={(event) => set('person')(event.target.value)}>
            <option value="">Qualquer pessoa</option>
            {data?.people.map((person) => <option key={person.subject} value={person.subject}>{person.name}</option>)}
          </select>
        </label>
        <div className="au-actions">
          <button type="button" className="perm-secondary-button" onClick={() => { setOpen(null); setFilters(empty); }}>Limpar filtros</button>
          <button type="button" className="perm-primary-button" disabled={exporting || !data?.events.length} onClick={() => void exportCsv()}>Exportar CSV</button>
        </div>
      </form>
      {!data ? <p className="audit-note" role="status">Carregando registros…</p> : data.events.length === 0 ? (
        <section className="route-state fs-card"><h2>Nenhum registro</h2><p>Nenhuma alteração corresponde aos filtros escolhidos.</p></section>
      ) : (
        <section className="audit-list">
          <header className="audit-list__head">
            <h2>Alterações</h2>
            <p>{data.events.length} {data.events.length === 1 ? 'registro' : 'registros'}, do mais recente ao mais antigo{data.truncated ? '. Há mais registros: use os filtros para refinar.' : ''}</p>
          </header>
          <ul className="audit-records au-events" aria-label="Alterações da unidade">
            {data.events.map((event) => (
              <li key={event.id}>
                <button type="button" aria-expanded={open === event.id} onClick={() => setOpen(open === event.id ? null : event.id)}>
                  <strong>{event.text}</strong>
                  <span>{event.topicLabel} · {moment(event.occurredAt)}</span>
                </button>
                {open === event.id && (
                  <div className="au-detail">
                    <p><b>Quem fez:</b> {event.actor.name}{event.affected ? ` · ` : ''}{event.affected && <><b>Pessoa afetada:</b> {event.affected.name}</>}</p>
                    {event.changes.length === 0 ? <p>Este registro não guarda valores anteriores.</p> : (
                      <table>
                        <thead><tr><th scope="col">Item</th><th scope="col">Antes</th><th scope="col">Depois</th></tr></thead>
                        <tbody>{event.changes.map((change) => <tr key={change.label}><td>{change.label}</td><td>{change.before}</td><td>{change.after}</td></tr>)}</tbody>
                      </table>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
