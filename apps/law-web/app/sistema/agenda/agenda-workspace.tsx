'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getLawQueryClient, invalidateLaw, lawQuery, lawQueryKey, unitMembersQuery } from '../../../lib/law-query';
import { useMemo, useState, type FormEvent } from 'react';
import { DataTable, Dialog, Field, LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { LawApiError, lawSend, type LawUnitMemberView } from '../../../lib/law-api';
import { useLawSession } from '../../session-context';
import { nationalHolidays, type Coverage, type EventKind } from './holidays';
import '../sistema.css';
import './agenda.css';
import { addDays, civilDay, courtMidnight, daysInMonth, monthStart, todayInCourt, weekdayOf } from '../../../lib/dates';

type CalendarEvent = { id: string; kind: EventKind; startsOn: string; endsOn: string; description: string; coverage: Coverage; suspendsDeadlines?: boolean | null };
/** Política de suspensão dos prazos (REI-841): padrão pela abrangência, ou a decisão gravada no evento. */
type Suspension = 'default' | 'yes' | 'no';
const suspensionOf = (value: boolean | null | undefined): Suspension => (value === true ? 'yes' : value === false ? 'no' : 'default');
type AbsenceKind = 'vacation' | 'medical_leave' | 'license' | 'training' | 'travel' | 'other';
/** Quem só consulta recebe pessoa e período; tipo, motivo e observação existem só para quem gerencia afastamentos. */
type Absence = { id: string; subject: string; displayName: string | null; startsOn: string; endsOn: string; kind?: AbsenceKind; reason?: string | null; note?: string | null };

const eventKindLabels: Record<EventKind, string> = {
  national_holiday: 'Feriado nacional', state_holiday: 'Feriado estadual', municipal_holiday: 'Feriado municipal',
  optional_point: 'Ponto facultativo', recess: 'Recesso', no_office_day: 'Dia sem expediente',
};
const absenceKindLabels: Record<AbsenceKind, string> = {
  vacation: 'Férias', medical_leave: 'Licença médica', license: 'Licença', training: 'Capacitação', travel: 'Viagem a serviço', other: 'Outro',
};
const monthNames = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const toIso = civilDay;
const daysIn = daysInMonth;
const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** A grade em semanas de sete dias: cada uma vira uma linha (role=row) para leitores de tela. */
const weeksOf = <T,>(days: T[]): T[][] => Array.from({ length: Math.ceil(days.length / 7) }, (_, week) => days.slice(week * 7, week * 7 + 7));
const periodLabel = (from: string, to: string) => (from === to ? dayLabel(from) : `${dayLabel(from)} a ${dayLabel(to)}`);
/** Hoje no fuso da unidade, igual ao que o servidor usa para recusar data retroativa. */
const today = () => todayInCourt();
function saveFailure(failure: unknown): string {
  return failure instanceof LawApiError && failure.detail === 'retroactive' ? retroactiveMessage : 'Não foi possível salvar. Confira os dados e tente novamente.';
}
const plusDays = addDays;
const UPCOMING_DAYS = 15;
const sundayOf = (iso: string) => plusDays(iso, -weekdayOf(iso));
const latest = (left: string, right: string) => (left > right ? left : right);
const retroactiveMessage = 'Não é possível cadastrar data anterior a hoje. Escolha hoje ou uma data futura.';
/** Menor início aceito: hoje; ao editar, o início já gravado pode ser mantido mesmo que tenha passado. */
const minStart = (kept?: string) => (kept && kept < today() ? kept : today());
/** Menor fim aceito: hoje; ao editar, o fim já gravado pode ser mantido mesmo que o registro já tenha terminado. */
const minEnd = (startsOn: string, kept?: string) => latest(startsOn, kept && kept < today() ? kept : today());
const covers = (item: { startsOn: string; endsOn: string }, iso: string) => item.startsOn <= iso && iso <= item.endsOn;

type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
/** Pedido do próprio afastamento. A chefia vê os pedidos em aberto de todos; os demais, só os seus. */
type AbsenceRequest = {
  id: string; subject: string; displayName: string | null; startsOn: string; endsOn: string; kind: AbsenceKind; reason: string | null; note: string | null;
  status: RequestStatus; absenceId: string | null; createdAt: string;
};
const requestStatusLabels: Record<RequestStatus, string> = { pending: 'Aguardando a chefia', approved: 'Aprovado', rejected: 'Recusado', cancelled: 'Cancelado' };

type Panel =
  | { type: 'request' }
  | { type: 'event'; event: CalendarEvent | null }
  | { type: 'absence'; absence: Absence | null }
  | { type: 'holidays' }
  | { type: 'follow-up'; absenceId: string };

/**
 * Agenda (REI-716): feriados, dias sem expediente e afastamentos da unidade. Todos consultam; a chefia edita.
 * Sem a permissão de gerenciar afastamentos a tela não recebe nem mostra o tipo e o motivo.
 */
/** Lista vazia estável, para os `?? none` não criarem um array novo a cada renderização. */
const none: never[] = [];

export function AgendaWorkspace() {
  const start = today();
  const [year, setYear] = useState(Number(start.slice(0, 4)));
  const [month, setMonth] = useState(Number(start.slice(5, 7)) - 1);
  const [view, setView] = useState<'month' | 'week' | 'list'>('month');
  // Semana (domingo a sábado, como a grade do mês): o domingo da semana exibida.
  const [weekStart, setWeekStart] = useState(() => sundayOf(today()));
  const [kindFilter, setKindFilter] = useState('all');
  const [personFilter, setPersonFilter] = useState('all');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const first = toIso(year, month, 1);
  const last = toIso(year, month, daysIn(year, month));

  // A semana pode cruzar dois meses: na visão Semana a consulta cobre os sete dias, não o mês.
  const rangeFrom = view === 'week' ? weekStart : first;
  const rangeTo = view === 'week' ? plusDays(weekStart, 6) : last;
  const day = today();

  // Cada leitura tem a sua chave. Ao trocar de mês ou de semana, o período anterior fica na tela até chegar o novo
  // (keepPreviousData), como antes; os avisos do topo não dependem do período e não são lidos de novo.
  const eventsQuery = useQuery({ ...lawQuery<CalendarEvent[]>(`/agenda/events?from=${rangeFrom}&to=${rangeTo}`), placeholderData: keepPreviousData });
  const absencesQuery = useQuery({ ...lawQuery<Absence[]>(`/agenda/absences?from=${rangeFrom}&to=${rangeTo}`), placeholderData: keepPreviousData });
  const absentQuery = useQuery(lawQuery<Absence[]>(`/agenda/absent?date=${day}`));
  // Afastamentos que começam nos próximos 15 dias (o aviso do topo só aparece com alguém afastado ou prestes a se afastar).
  const upcomingQuery = useQuery({
    ...lawQuery<Absence[]>(`/agenda/absences?from=${plusDays(day, 1)}&to=${plusDays(day, UPCOMING_DAYS)}`),
    select: (list) => list.filter((absence) => absence.startsOn > day),
  });
  // Os pedidos são um complemento: se falharem, a agenda continua inteira, sem esperar repetições.
  const requestsQuery = useQuery({ ...lawQuery<AbsenceRequest[]>('/agenda/absence-requests'), retry: false });

  // A autorização vem da sessão, já lida ao abrir a página (no servidor, quando possível).
  const { authorization } = useLawSession();
  const canManageEvents = Boolean(authorization?.permissions.includes('agenda.manage'));
  const canManageAbsences = Boolean(authorization?.permissions.includes('absences.manage'));
  // A lista de pessoas só serve ao formulário de afastamento, que é de quem gerencia afastamentos.
  const membersQuery = useQuery({
    ...unitMembersQuery(), enabled: canManageAbsences,
    select: (list) => list.filter((member) => member.status === 'active'),
  });

  const required = [eventsQuery, absencesQuery, absentQuery, upcomingQuery];
  // Falha é não ter o que mostrar: uma releitura que falha mantém a agenda já carregada.
  const failed = required.some((query) => query.isError && !query.data);
  const loaded = required.every((query) => query.data !== undefined);
  const events = eventsQuery.data ?? none;
  const absences = absencesQuery.data ?? none;
  const absentToday = absentQuery.data ?? none;
  const upcoming = upcomingQuery.data ?? none;
  const requests = requestsQuery.data ?? none;
  const members = membersQuery.data ?? none;

  /** Relê tudo o que a agenda mostra depois de uma gravação (eventos, afastamentos, pedidos e acompanhamentos). */
  const reload = () => invalidateLaw('/agenda/');

  function retry() {
    for (const query of required) if (query.isError) void query.refetch();
  }

  function move(delta: number) {
    if (view === 'week') { setWeekStart(plusDays(weekStart, delta * 7)); return; }
    const next = monthStart(civilDay(year, month, 1), delta);
    setYear(Number(next.slice(0, 4)));
    setMonth(Number(next.slice(5, 7)) - 1);
  }

  function goToday() {
    setYear(Number(start.slice(0, 4)));
    setMonth(Number(start.slice(5, 7)) - 1);
    setWeekStart(sundayOf(start));
  }

  function changeView(next: 'month' | 'week' | 'list') {
    if (next === 'week' && view !== 'week') {
      // Ao abrir a Semana, mostra a semana de hoje se ela está no mês exibido; senão, a primeira semana do mês.
      setWeekStart(sundayOf(start.slice(0, 7) === first.slice(0, 7) ? start : first));
    } else if (view === 'week' && next !== 'week') {
      const middle = plusDays(weekStart, 3);
      setYear(Number(middle.slice(0, 4)));
      setMonth(Number(middle.slice(5, 7)) - 1);
    }
    setView(next);
  }

  const visibleEvents = useMemo(() => events.filter((event) => kindFilter === 'all' || kindFilter === event.kind), [events, kindFilter]);
  const visibleAbsences = useMemo(() => (kindFilter === 'all' || kindFilter === 'absences' ? absences : [])
    .filter((absence) => personFilter === 'all' || absence.subject === personFilter), [absences, kindFilter, personFilter]);
  const people = useMemo(() => [...new Map(absences.map((absence) => [absence.subject, absence.displayName ?? absence.subject])).entries()]
    .sort((left, right) => left[1].localeCompare(right[1], 'pt-BR')), [absences]);

  async function send(action: () => Promise<unknown>, success: string) {
    setSaving(true);
    try {
      await action();
      setPanel(null);
      await reload();
      setNotice(success);
    } catch (failure) {
      setNotice(saveFailure(failure));
    } finally { setSaving(false); }
  }

  /** Depois de salvar um afastamento, a chefia vê o que ele afeta: tarefas abertas e, se for de chefia, o substituto (REI-718). */
  async function saveAbsence(input: Record<string, unknown>, existing: Absence | null) {
    setSaving(true);
    try {
      const response = existing ? await lawSend('PUT', `/agenda/absences/${existing.id}`, { ...input, subject: undefined }) : await lawSend('POST', '/agenda/absences', input);
      const saved = await response.json() as { id: string };
      await reload();
      setNotice(existing ? 'Afastamento atualizado e auditado.' : 'Afastamento registrado e auditado.');
      setPanel({ type: 'follow-up', absenceId: saved.id });
    } catch (failure) {
      setNotice(saveFailure(failure));
    } finally { setSaving(false); }
  }

  async function answerRequest(item: AbsenceRequest, decision: 'approve' | 'reject') {
    setSaving(true);
    try {
      const response = await lawSend('POST', `/agenda/absence-requests/${item.id}/${decision}`);
      const result = await response.json() as { absence: { id: string } | null };
      await reload();
      const name = item.displayName ?? item.subject;
      setNotice(decision === 'approve' ? `Afastamento de ${name} aprovado e registrado na agenda.` : `Pedido de ${name} recusado.`);
      if (result.absence) setPanel({ type: 'follow-up', absenceId: result.absence.id });
    } catch {
      setNotice('Não foi possível responder ao pedido. Atualize a página e tente novamente.');
    } finally { setSaving(false); }
  }

  const heading = <PageHeading title="Agenda" description="Feriados, dias sem expediente e afastamentos da unidade. Prazos e distribuição leem daqui." />;

  if (failed) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar a agenda desta unidade. Confira sua conexão e tente novamente.</p>
      <button className="fs-btn act-retry" type="button" onClick={retry}>Tentar novamente</button>
    </PageShell>;
  }

  const monthTitle = `${monthNames[month]} de ${year}`;
  const weekEnd = plusDays(weekStart, 6);
  const weekTitle = `${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)} – ${dayLabel(weekEnd)}`;
  const periodTitle = view === 'week' ? weekTitle : monthTitle;
  const cells: Array<string | null> = [
    ...Array.from({ length: weekdayOf(first) }, () => null),
    ...Array.from({ length: daysIn(year, month) }, (_, index) => toIso(year, month, index + 1)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <PageShell className="permissions-page perm-page ag-page">
      {heading}

      <div className="ag-actions" role="group" aria-label="Ações da agenda">
        {loaded && !canManageAbsences && <button type="button" className="fs-btn act-create" onClick={() => setPanel({ type: 'request' })}>Solicitar afastamento</button>}
        {canManageEvents && <button type="button" className="fs-btn act-create" onClick={() => setPanel({ type: 'event', event: null })}>Novo evento</button>}
        {canManageAbsences && <button type="button" className="fs-btn act-create" onClick={() => setPanel({ type: 'absence', absence: null })}>Novo afastamento</button>}
        {canManageEvents && <button type="button" className="fs-btn act-add" onClick={() => setPanel({ type: 'holidays' })}>Carregar feriados nacionais</button>}
      </div>

      {requests.length > 0 && (
        <section className="perm-card ag-card" aria-labelledby="ag-requests-title">
          <h2 id="ag-requests-title" className="ag-plain-title">{canManageAbsences ? 'Pedidos de afastamento' : 'Meus pedidos de afastamento'}</h2>
          <p className="ag-sub">{canManageAbsences ? 'Aprovar registra o afastamento na agenda, em nome de quem pediu.' : 'A chefia responde aos pedidos. Nada entra na agenda antes disso.'}</p>
          <ul className="ag-requests">
            {requests.map((item) => <li key={item.id}>
              <div>
                <strong>{canManageAbsences ? item.displayName ?? item.subject : absenceKindLabels[item.kind]}</strong>
                <span>{periodLabel(item.startsOn, item.endsOn)}{canManageAbsences ? ` · ${absenceKindLabels[item.kind]}` : ''}</span>
                {canManageAbsences && item.reason && <small>Motivo: {item.reason}</small>}
              </div>
              {canManageAbsences ? (
                <div className="ag-request-actions">
                  <button type="button" className="fs-btn act-interrupt" disabled={saving} aria-label={`Recusar o pedido de ${item.displayName ?? item.subject}`} onClick={() => void answerRequest(item, 'reject')}>Recusar</button>
                  <button type="button" className="fs-btn act-confirm" disabled={saving} aria-label={`Aprovar o pedido de ${item.displayName ?? item.subject}`} onClick={() => void answerRequest(item, 'approve')}>Aprovar</button>
                </div>
              ) : (
                <div className="ag-request-actions">
                  <span className={`ag-status ag-status--${item.status}`}>{requestStatusLabels[item.status]}</span>
                  {item.status === 'pending' && <button type="button" className="fs-btn act-interrupt" disabled={saving} aria-label="Cancelar o pedido" onClick={() => void send(() => lawSend('DELETE', `/agenda/absence-requests/${item.id}`), 'Pedido cancelado.')}>Cancelar pedido</button>}
                </div>
              )}
            </li>)}
          </ul>
        </section>
      )}

      {loaded && (absentToday.length > 0 || upcoming.length > 0) && (
        <section className="ag-today" aria-label="Aviso de afastamentos">
          {absentToday.length > 0 && <><strong>Afastados hoje</strong>
            <span>{absentToday.map((absence) => absence.displayName ?? absence.subject).join(', ')}</span></>}
          {upcoming.length > 0 && <><strong>Próximos {UPCOMING_DAYS} dias</strong>
            <span>{upcoming.map((absence) => `${absence.displayName ?? absence.subject} (${periodLabel(absence.startsOn, absence.endsOn)})`).join(', ')}</span></>}
        </section>
      )}

      <section className="perm-card ag-card" aria-labelledby="ag-title">
        <div className="ag-toolbar">
          <div className="ag-month">
            <button type="button" aria-label={view === 'week' ? 'Semana anterior' : 'Mês anterior'} onClick={() => move(-1)}>‹</button>
            <h2 id="ag-title" aria-live="polite">{periodTitle}</h2>
            <button type="button" aria-label={view === 'week' ? 'Próxima semana' : 'Próximo mês'} onClick={() => move(1)}>›</button>
            <button type="button" className="fs-btn act-step" onClick={goToday}>Hoje</button>
          </div>
          <div className="ag-filters">
            <label>Tipo
              <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
                <option value="all">Todos</option>
                {(Object.keys(eventKindLabels) as EventKind[]).map((kind) => <option key={kind} value={kind}>{eventKindLabels[kind]}</option>)}
                <option value="absences">Afastamentos</option>
              </select>
            </label>
            <label>Pessoa
              <select value={personFilter} onChange={(event) => setPersonFilter(event.target.value)}>
                <option value="all">Todas</option>
                {people.map(([subject, name]) => <option key={subject} value={subject}>{name}</option>)}
              </select>
            </label>
            <div className="ag-views" role="group" aria-label="Visão">
              <button type="button" aria-pressed={view === 'month'} onClick={() => changeView('month')}>Mês</button>
              <button type="button" aria-pressed={view === 'week'} onClick={() => changeView('week')}>Semana</button>
              <button type="button" aria-pressed={view === 'list'} onClick={() => changeView('list')}>Lista</button>
            </div>
          </div>
        </div>

        {!loaded ? <LoadingState variant="lines" label="Carregando a agenda…" count={6} />
          : view !== 'list' ? (
            <div className="ag-grid" role="grid" aria-label={`Calendário de ${periodTitle}`}>
              <div role="row" className="ag-row">{weekdays.map((name) => <div key={name} role="columnheader" className="ag-weekday">{name}</div>)}</div>
              {weeksOf(view === 'week' ? Array.from({ length: 7 }, (_, index) => plusDays(weekStart, index)) : cells).map((week, row) => <div key={row} role="row" className="ag-row">{week.map((iso, column) => {
                const index = row * 7 + column;
                if (!iso) return <div key={`blank-${index}`} role="gridcell" className="ag-cell ag-cell--blank" />;
                const dayEvents = visibleEvents.filter((event) => covers(event, iso));
                const dayAbsences = visibleAbsences.filter((absence) => covers(absence, iso));
                const closed = [0, 6].includes(weekdayOf(iso)) || events.some((event) => event.coverage === 'full' && covers(event, iso));
                return <div key={iso} role="gridcell" className={`ag-cell${view === 'week' ? ' ag-cell--week' : ''}${closed ? ' is-closed' : ''}${iso === start ? ' is-today' : ''}`}>
                  <span className="ag-day" aria-hidden="true">{Number(iso.slice(8, 10))}</span>
                  <span className="visually-hidden">{dayLabel(iso)}</span>
                  {dayEvents.map((event) => <button key={event.id} type="button" className={`ag-chip ag-chip--${event.kind}`}
                    onClick={() => setPanel({ type: 'event', event })}>{event.description}{event.coverage === 'half' ? ' (meio expediente)' : ''}</button>)}
                  {dayAbsences.slice(0, view === 'week' ? dayAbsences.length : 2).map((absence) => <button key={absence.id} type="button" className="ag-chip ag-chip--absence"
                    onClick={() => setPanel({ type: 'absence', absence })}>{absence.displayName ?? absence.subject}</button>)}
                  {view !== 'week' && dayAbsences.length > 2 && <span className="ag-more">+{dayAbsences.length - 2} afastados</span>}
                </div>;
              })}</div>)}
            </div>
          ) : (
            <div className="permissions-table-scroll">
              {visibleEvents.length + visibleAbsences.length === 0 ? <p className="ag-empty">Nada na agenda neste mês.</p> : (
                <DataTable className="permissions-table" getRowId={(row) => row.key}
                  rows={[...visibleEvents.map((event) => ({ key: `e-${event.id}`, from: event.startsOn, to: event.endsOn,
                    label: event.description + (event.coverage === 'half' ? ' (meio expediente)' : ''), type: eventKindLabels[event.kind], open: () => setPanel({ type: 'event', event }) })),
                  ...visibleAbsences.map((absence) => ({ key: `a-${absence.id}`, from: absence.startsOn, to: absence.endsOn,
                    label: absence.displayName ?? absence.subject, type: absence.kind ? absenceKindLabels[absence.kind] : 'Afastamento', open: () => setPanel({ type: 'absence', absence }) }))]
                    .sort((left, right) => left.from.localeCompare(right.from) || left.label.localeCompare(right.label, 'pt-BR'))}
                  columns={[
                    { id: 'period', header: 'Período', cell: (row) => periodLabel(row.from, row.to) },
                    { id: 'what', header: 'O quê', cell: (row) => <button type="button" className="ag-link" onClick={row.open}>{row.label}</button> },
                    { id: 'type', header: 'Tipo', cell: (row) => row.type },
                  ]} />
              )}
            </div>
          )}
      </section>

      {loaded && view !== 'week' && visibleAbsences.length > 0 && (
        <section className="perm-card ag-card" aria-labelledby="ag-scale-title">
          <h2 id="ag-scale-title">Escala de afastamentos</h2>
          <p className="ag-sub">Quem está fora em {monthTitle}.</p>
          <div className="ag-scale" style={{ ['--days' as string]: daysIn(year, month) }}>
            {[...new Map(visibleAbsences.map((absence) => [absence.subject, absence.displayName ?? absence.subject])).entries()].map(([subject, name]) => <div key={subject} className="ag-scale-row">
              <span className="ag-scale-name">{name}</span>
              <div className="ag-scale-track">
                {visibleAbsences.filter((absence) => absence.subject === subject).map((absence) => {
                  const from = Math.max(1, absence.startsOn < first ? 1 : Number(absence.startsOn.slice(8, 10)));
                  const to = absence.endsOn > last ? daysIn(year, month) : Number(absence.endsOn.slice(8, 10));
                  return <button key={absence.id} type="button" className="ag-scale-bar" style={{ gridColumn: `${from} / ${to + 1}` }}
                    aria-label={`${name}: ${periodLabel(absence.startsOn, absence.endsOn)}`} onClick={() => setPanel({ type: 'absence', absence })} />;
                })}
              </div>
            </div>)}
          </div>
        </section>
      )}

      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}

      {panel?.type === 'request' && <RequestPanel saving={saving} defaultDate={latest(first, today())} onClose={() => setPanel(null)}
        onSave={(input) => void send(() => lawSend('POST', '/agenda/absence-requests', input), 'Pedido enviado à chefia. Você acompanha a resposta nesta tela.')} />}
      {panel?.type === 'event' && <EventPanel key={panel.event?.id ?? 'new'} event={panel.event} canManage={canManageEvents} saving={saving} onClose={() => setPanel(null)}
        onSave={(input) => void send(() => panel.event ? lawSend('PUT', `/agenda/events/${panel.event.id}`, input) : lawSend('POST', '/agenda/events', input),
          panel.event ? 'Evento atualizado e auditado.' : 'Evento criado e auditado.')}
        onDelete={panel.event ? () => void send(() => lawSend('DELETE', `/agenda/events/${panel.event!.id}`), 'Evento excluído e auditado.') : undefined} />}
      {panel?.type === 'absence' && <AbsencePanel key={panel.absence?.id ?? 'new'} absence={panel.absence} canManage={canManageAbsences} members={members} saving={saving}
        defaultDate={latest(first, today())} onClose={() => setPanel(null)}
        onSave={(input) => void saveAbsence(input, panel.absence)}
        onDelete={panel.absence ? () => void send(() => lawSend('DELETE', `/agenda/absences/${panel.absence!.id}`), 'Afastamento excluído e auditado.') : undefined} />}
      {panel?.type === 'follow-up' && <FollowUpPanel absenceId={panel.absenceId} onClose={() => setPanel(null)} />}
      {panel?.type === 'holidays' && <HolidaysPanel year={year} existing={events} saving={saving} onClose={() => setPanel(null)}
        onSave={(items) => void send(async () => { for (const item of items) await lawSend('POST', '/agenda/events?holidayLoad=true', item); },
          `${items.length} ${items.length === 1 ? 'feriado salvo' : 'feriados salvos'} e auditados.`)} />}
    </PageShell>
  );
}

type FollowUp = {
  absence: { id: string; subject: string; displayName: string | null; startsOn: string; endsOn: string };
  openTaskCount: number; moreTasks: boolean; tasks: Array<{ id: string; title: string; dueAt: string | null }>;
  isLead: boolean; canAssignSubstitute: boolean; candidates: Array<{ subject: string; displayName: string | null }>; substituteSubject: string | null;
};


/** Aviso à chefia depois do afastamento: tarefas que a pessoa segura e a indicação do substituto, que a chefia confirma. */
function FollowUpPanel({ absenceId, onClose }: { absenceId: string; onClose: () => void }) {
  const followUp = useQuery(lawQuery<FollowUp>(`/agenda/absences/${absenceId}/follow-up`));
  const data = followUp.data ?? null;
  const failed = followUp.isError && !followUp.data;
  const [candidate, setCandidate] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function indicate() {
    if (!data || !candidate) return;
    setBusy(true);
    try {
      // O dia inteiro do afastamento, no horário da unidade: do começo do primeiro dia ao começo do dia seguinte ao último.
      await lawSend('POST', '/authorization/substitutes', {
        leadSubject: data.absence.subject, substituteSubject: candidate, absenceId,
        validFrom: courtMidnight(data.absence.startsOn), validUntil: courtMidnight(addDays(data.absence.endsOn, 1)),
      });
      // A indicação já está gravada: o cache passa a mostrá-la sem uma leitura a mais.
      getLawQueryClient().setQueryData(lawQueryKey(`/agenda/absences/${absenceId}/follow-up`), { ...data, substituteSubject: candidate });
      setMessage('Substituição indicada para o mesmo período e auditada.');
    } catch {
      setMessage('Não foi possível indicar o substituto. A política da unidade pode não permitir substituições.');
    } finally { setBusy(false); }
  }

  const name = data ? data.absence.displayName ?? data.absence.subject : '';
  return <Drawer title="Efeitos do afastamento" subtitle={data ? `${name}: ${periodLabel(data.absence.startsOn, data.absence.endsOn)}` : undefined} onClose={onClose}>
    {failed && <p role="alert">Não foi possível carregar o acompanhamento. O afastamento já está salvo.</p>}
    {!data && !failed && <LoadingState variant="lines" label="Carregando o acompanhamento…" />}
    {data && <div className="ag-form" aria-label="Acompanhamento do afastamento">
      <p>Durante o afastamento, {name} deixa de receber tarefas por sorteio ou por regra de alocação.</p>
      {data.openTaskCount === 0 ? <p>Não há tarefas abertas atribuídas a esta pessoa.</p> : <>
        <p role="status"><strong>{data.moreTasks ? 'Mais de 20 tarefas abertas' : `${data.openTaskCount} ${data.openTaskCount === 1 ? 'tarefa aberta' : 'tarefas abertas'}`}</strong> atribuídas a {name}. Reatribua o que não puder esperar.</p>
        <ul className="ag-follow-tasks">{data.tasks.map((task) => <li key={task.id}>{task.title}{task.dueAt ? ` · vence em ${dayLabel(task.dueAt.slice(0, 10))}` : ''}</li>)}</ul>
      </>}
      {data.isLead && (data.substituteSubject
        ? <p role="status">Substituto indicado para este período.</p>
        : data.canAssignSubstitute
          ? <div className="ag-substitute">
            <Field className="permissions-field" label="Substituto no mesmo período">{(control) => <select {...control} value={candidate} onChange={(changed) => setCandidate(changed.target.value)}>
                <option value="">Escolha um servidor disponível</option>
                {data.candidates.map((item) => <option key={item.subject} value={item.subject}>{item.displayName ?? item.subject}</option>)}
              </select>}</Field>
            {data.candidates.length === 0 && <p>Nenhum servidor está livre durante todo o período.</p>}
            <button type="button" className="fs-btn act-confirm" disabled={busy || !candidate} onClick={() => void indicate()}>{busy ? 'Indicando…' : 'Indicar substituto'}</button>
          </div>
          : <p>Quem se afasta é de chefia. A indicação do substituto é feita pela própria chefia ou pelo administrador, em Usuários.</p>)}
      {message && <p role="status">{message}</p>}
    </div>}
    <div className="permissions-form-actions"><button type="button" className="fs-btn act-confirm" onClick={onClose}>Concluir</button></div>
  </Drawer>;
}

function Drawer({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return <Dialog placement="side" dismissOnBackdrop className="permissions-dialog ag-drawer law-panel" aria-label={title} onDismiss={onClose}>
      <div className="permissions-dialog-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" aria-label="Fechar" onClick={onClose}>×</button></div>
      {children}
  </Dialog>;
}

function EventPanel({ event, canManage, saving, onClose, onSave, onDelete }: {
  event: CalendarEvent | null; canManage: boolean; saving: boolean; onClose: () => void;
  onSave: (input: Omit<CalendarEvent, 'id'>) => void; onDelete?: () => void;
}) {
  const [kind, setKind] = useState<EventKind>(event?.kind ?? 'municipal_holiday');
  const [startsOn, setStartsOn] = useState(event?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(event?.endsOn ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [coverage, setCoverage] = useState<Coverage>(event?.coverage ?? 'full');
  const [suspension, setSuspension] = useState<Suspension>(suspensionOf(event?.suspendsDeadlines));

  if (!canManage && event) {
    return <Drawer title={event.description} subtitle={eventKindLabels[event.kind]} onClose={onClose}>
      <p>{periodLabel(event.startsOn, event.endsOn)} · {event.coverage === 'half' ? 'meio expediente' : 'sem expediente'}</p>
    </Drawer>;
  }

  function submit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    onSave({ kind, startsOn, endsOn: endsOn || startsOn, description: description.trim(), coverage,
      suspendsDeadlines: suspension === 'default' ? null : suspension === 'yes' });
  }

  return <Drawer title={event ? 'Editar evento' : 'Novo evento'} subtitle="Feriado, ponto facultativo, recesso ou dia sem expediente." onClose={onClose}>
    <form onSubmit={submit} className="ag-form">
      <Field className="permissions-field" label="Tipo">{(control) => <select {...control} value={kind} onChange={(changed) => setKind(changed.target.value as EventKind)}>
          {(Object.keys(eventKindLabels) as EventKind[]).map((value) => <option key={value} value={value}>{eventKindLabels[value]}</option>)}
        </select>}</Field>
      <Field className="permissions-field" label="Descrição">{(control) => <input {...control} required maxLength={160} value={description} onChange={(changed) => setDescription(changed.target.value)} placeholder="Ex.: Dois de Julho" />}</Field>
      <div className="ag-dates">
        <Field className="permissions-field" label="Início">{(control) => <input {...control} type="date" required value={startsOn} min={minStart(event?.startsOn)} onChange={(changed) => setStartsOn(changed.target.value)} />}</Field>
        <Field className="permissions-field" label="Fim">{(control) => <input {...control} type="date" value={endsOn} min={minEnd(startsOn, event?.endsOn)} onChange={(changed) => setEndsOn(changed.target.value)} />}</Field>
      </div>
      <Field className="permissions-field" label="Abrangência">{(control) => <select {...control} value={coverage} onChange={(changed) => setCoverage(changed.target.value as Coverage)}>
          <option value="full">Expediente integral (sem expediente)</option>
          <option value="half">Meio expediente (continua dia útil)</option>
        </select>}</Field>
      <Field className="permissions-field" label="Prazos">{(control) => <select {...control} value={suspension} onChange={(changed) => setSuspension(changed.target.value as Suspension)}>
          <option value="default">{coverage === 'full' ? 'Padrão: suspende os prazos' : 'Padrão: os prazos correm'}</option>
          <option value="yes">Suspende os prazos</option>
          <option value="no">Os prazos correm</option>
        </select>}</Field>
      <div className="permissions-form-actions">
        {onDelete && <button type="button" className="fs-btn act-delete" disabled={saving} onClick={onDelete}>Excluir</button>}
        <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving}>{saving ? 'Salvando…' : 'Salvar evento'}</button>
      </div>
    </form>
  </Drawer>;
}

function AbsencePanel({ absence, canManage, members, saving, defaultDate, onClose, onSave, onDelete }: {
  absence: Absence | null; canManage: boolean; members: LawUnitMemberView[]; saving: boolean; defaultDate: string; onClose: () => void;
  onSave: (input: { subject: string; kind: AbsenceKind; startsOn: string; endsOn: string; reason: string | null; note: string | null }) => void; onDelete?: () => void;
}) {
  const [subject, setSubject] = useState(absence?.subject ?? '');
  const [kind, setKind] = useState<AbsenceKind>(absence?.kind ?? 'vacation');
  const [startsOn, setStartsOn] = useState(absence?.startsOn ?? defaultDate);
  const [endsOn, setEndsOn] = useState(absence?.endsOn ?? '');
  const [reason, setReason] = useState(absence?.reason ?? '');
  const [note, setNote] = useState(absence?.note ?? '');

  // Sem a permissão, só pessoa e período: o tipo e o motivo nem chegam ao navegador.
  if (!canManage && absence) {
    return <Drawer title={absence.displayName ?? absence.subject} subtitle="Afastado no período" onClose={onClose}>
      <p>{periodLabel(absence.startsOn, absence.endsOn)}</p>
    </Drawer>;
  }

  function submit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    onSave({ subject, kind, startsOn, endsOn: endsOn || startsOn, reason: reason.trim() || null, note: note.trim() || null });
  }

  return <Drawer title={absence ? 'Editar afastamento' : 'Novo afastamento'} subtitle="O tipo, o motivo e a observação só aparecem para quem gerencia afastamentos." onClose={onClose}>
    <form onSubmit={submit} className="ag-form">
      {absence ? <p><strong>{absence.displayName ?? absence.subject}</strong></p> : (
        <Field className="permissions-field" label="Pessoa">{(control) => <select {...control} required value={subject} onChange={(changed) => setSubject(changed.target.value)}>
            <option value="">Escolha uma pessoa</option>
            {members.map((member) => <option key={member.subject} value={member.subject}>{member.displayName ?? member.userIdentifier}</option>)}
          </select>}</Field>
      )}
      <Field className="permissions-field" label="Tipo">{(control) => <select {...control} value={kind} onChange={(changed) => setKind(changed.target.value as AbsenceKind)}>
          {(Object.keys(absenceKindLabels) as AbsenceKind[]).map((value) => <option key={value} value={value}>{absenceKindLabels[value]}</option>)}
        </select>}</Field>
      <div className="ag-dates">
        <Field className="permissions-field" label="Início">{(control) => <input {...control} type="date" required value={startsOn} min={minStart(absence?.startsOn)} onChange={(changed) => setStartsOn(changed.target.value)} />}</Field>
        <Field className="permissions-field" label="Fim">{(control) => <input {...control} type="date" required value={endsOn} min={minEnd(startsOn, absence?.endsOn)} onChange={(changed) => setEndsOn(changed.target.value)} />}</Field>
      </div>
      <Field className="permissions-field" label="Motivo (visível só à chefia)">{(control) => <input {...control} maxLength={200} value={reason} onChange={(changed) => setReason(changed.target.value)} />}</Field>
      <Field className="permissions-field" label="Observação (visível só à chefia)">{(control) => <textarea {...control} maxLength={500} rows={3} value={note} onChange={(changed) => setNote(changed.target.value)} />}</Field>
      <div className="permissions-form-actions">
        {onDelete && <button type="button" className="fs-btn act-delete" disabled={saving} onClick={onDelete}>Excluir</button>}
        <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving || (!absence && !subject)}>{saving ? 'Salvando…' : 'Salvar afastamento'}</button>
      </div>
    </form>
  </Drawer>;
}

/** Quem não gerencia afastamentos pede o próprio: tipo, período e, se quiser, motivo e observação, que só a chefia lê. */
function RequestPanel({ saving, defaultDate, onClose, onSave }: {
  saving: boolean; defaultDate: string; onClose: () => void;
  onSave: (input: { kind: AbsenceKind; startsOn: string; endsOn: string; reason: string | null; note: string | null }) => void;
}) {
  const [kind, setKind] = useState<AbsenceKind>('vacation');
  const [startsOn, setStartsOn] = useState(defaultDate);
  const [endsOn, setEndsOn] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  function submit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    onSave({ kind, startsOn, endsOn: endsOn || startsOn, reason: reason.trim() || null, note: note.trim() || null });
  }
  return <Drawer title="Solicitar afastamento" subtitle="O pedido vai para a chefia. Só depois de aprovado o afastamento aparece na agenda." onClose={onClose}>
    <form onSubmit={submit} className="ag-form">
      <Field className="permissions-field" label="Tipo">{(control) => <select {...control} value={kind} onChange={(changed) => setKind(changed.target.value as AbsenceKind)}>
          {(Object.keys(absenceKindLabels) as AbsenceKind[]).map((value) => <option key={value} value={value}>{absenceKindLabels[value]}</option>)}
        </select>}</Field>
      <div className="ag-dates">
        <Field className="permissions-field" label="Início">{(control) => <input {...control} type="date" required value={startsOn} min={minStart()} onChange={(changed) => setStartsOn(changed.target.value)} />}</Field>
        <Field className="permissions-field" label="Fim">{(control) => <input {...control} type="date" required value={endsOn} min={latest(startsOn, today())} onChange={(changed) => setEndsOn(changed.target.value)} />}</Field>
      </div>
      <Field className="permissions-field" label="Motivo (visível só à chefia)">{(control) => <input {...control} maxLength={200} value={reason} onChange={(changed) => setReason(changed.target.value)} />}</Field>
      <Field className="permissions-field" label="Observação (visível só à chefia)">{(control) => <textarea {...control} maxLength={500} rows={3} value={note} onChange={(changed) => setNote(changed.target.value)} />}</Field>
      <div className="permissions-form-actions">
        <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
        <button type="submit" className="fs-btn act-confirm" disabled={saving || !startsOn}>{saving ? 'Enviando…' : 'Enviar pedido'}</button>
      </div>
    </form>
  </Drawer>;
}

function HolidaysPanel({ year, existing, saving, onClose, onSave }: {
  year: number; existing: CalendarEvent[]; saving: boolean; onClose: () => void; onSave: (items: Array<Omit<CalendarEvent, 'id'>>) => void;
}) {
  const [targetYear, setTargetYear] = useState(year);
  const suggestions = useMemo(() => nationalHolidays(targetYear), [targetYear]);
  const taken = (item: { startsOn: string; description: string }) => existing.some((event) => event.startsOn === item.startsOn && event.description === item.description);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const key = (item: { startsOn: string; description: string }) => `${item.startsOn}|${item.description}`;
  const isOn = (item: { startsOn: string; description: string; optional?: boolean }) => !taken(item) && (item.optional ? unchecked.has(`on:${key(item)}`) : !unchecked.has(key(item)));
  const chosen = suggestions.filter(isOn);

  function toggle(item: { startsOn: string; description: string; optional?: boolean }) {
    setUnchecked((current) => {
      const next = new Set(current);
      const flag = item.optional ? `on:${key(item)}` : key(item);
      if (next.has(flag)) next.delete(flag); else next.add(flag);
      return next;
    });
  }

  return <Drawer title="Carregar feriados nacionais" subtitle="Revise a lista antes de salvar. Feriados estaduais e municipais da comarca se cadastram à mão." onClose={onClose}>
    <Field className="permissions-field" label="Ano">{(control) => <input {...control} type="number" min={2000} max={2100} value={targetYear} onChange={(changed) => { setTargetYear(Number(changed.target.value) || year); setUnchecked(new Set()); }} />}</Field>
    <ul className="ag-suggestions">
      {suggestions.map((item) => <li key={key(item)}>
        <label>
          <input type="checkbox" checked={isOn(item)} disabled={taken(item)} onChange={() => toggle(item)} />
          <span><strong>{item.description}</strong> · {periodLabel(item.startsOn, item.endsOn)}
            <small>{eventKindLabels[item.kind]}{item.coverage === 'half' ? ' · meio expediente' : ''}{taken(item) ? ' · já cadastrado' : ''}{item.optional ? ' · confira o regimento do tribunal' : ''}</small></span>
        </label>
      </li>)}
    </ul>
    <div className="permissions-form-actions">
      <button type="button" className="fs-btn act-cancel" onClick={onClose}>Cancelar</button>
      <button type="button" className="fs-btn act-confirm" disabled={saving || chosen.length === 0}
        onClick={() => onSave(chosen.map(({ startsOn, endsOn, kind, description, coverage }) => ({ startsOn, endsOn, kind, description, coverage })))}>
        {saving ? 'Salvando…' : `Salvar ${chosen.length} ${chosen.length === 1 ? 'feriado' : 'feriados'}`}</button>
    </div>
  </Drawer>;
}
