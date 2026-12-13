'use client';

import { tipProps } from '../hint-layer';
import Button from '../action-button';
import type { LawMessageChannelCode, LawMessageChannelState, LawMessagePreview, LawNotification, LawNotificationList, LawNotificationType } from '@fokus/contracts';
import { ConfidentialityBadge, EmptyState, LoadingState } from '@fokus/ui';
import Link from 'next/link';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { PanelHeading } from '../gsap/panel-heading';
import { useFlipReflow } from '../gsap/use-gsap';
import { ToolMenu } from './tool-menu';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { ActionMenu } from './task-table';
import { Count, percent, stagger } from '../analytics/charts';
import {
  NOTICE_DISCLAIMER,
  NOTICE_NATURE,
  inboxEmptyCopy,
  inboxViewState,
  isInboxFocusKey,
  isMarkReadKey,
  loadFailure,
  markReadFailure,
  markReadSuccess,
  moveInboxFocus,
  noticeReadLabel,
  noticeRowLabel,
  type InboxFeedback,
} from './notification-inbox-model';
import { GlyphText, StreamIcon, type StreamIconName } from '../stream-icon';
import { DEADLINE_ICON, deadlineState } from './deadline-state';

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' });
const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' });

/** Today, yesterday or the date, in the unit calendar. */
function dayLabel(iso: string, now: Date): string {
  const key = dayKey.format(new Date(iso));
  if (key === dayKey.format(now)) return 'Hoje';
  if (key === dayKey.format(new Date(now.getTime() - 86_400_000))) return 'Ontem';
  return day.format(new Date(iso));
}

/** Ícone do aviso: prazos seguem o padrão calendário (próximo, vencido, vencido há mais de 3 dias). */
function noticeIcon(item: LawNotification): StreamIconName {
  if (item.type === 'overdue') {
    return DEADLINE_ICON[deadlineState({ dueStatus: 'overdue', daysUntilDue: item.daysUntilDue })];
  }
  return glyph[item.type] as StreamIconName;
}

const glyph: Record<LawNotificationType, string> = { signature: 'Single-Man-Actions-Edit-1--Streamline-Ultimate.png', overdue: 'Single-Man-Actions-Warning--Streamline-Ultimate.png', due_soon: DEADLINE_ICON.near, confirmation: 'Single-Man-Actions-Check-1--Streamline-Ultimate.png', assignment: 'Keyboard-Arrow-Right--Streamline-Ultimate.png', priority_raised: 'Single-Man-Actions-Warning--Streamline-Ultimate.png', stage_overdue: 'Single-Man-Actions-Warning--Streamline-Ultimate.png', sector_unattended: 'Single-Man-Actions-Warning--Streamline-Ultimate.png' };
const tone: Record<LawNotificationType, string> = {
  signature: 'pu', overdue: 'red', due_soon: 'ol', confirmation: 'pu', assignment: 'pu', priority_raised: 'red', stage_overdue: 'red', sector_unattended: 'red',
};

const titles: Record<LawNotificationType, string> = {
  signature: 'Aguarda a sua assinatura',
  overdue: 'Prazo vencido',
  due_soon: 'Prazo próximo',
  confirmation: 'Indicação aguarda confirmação',
  assignment: 'Tarefa atribuída a você',
  priority_raised: 'Prioridade elevada por atraso',
  stage_overdue: 'Etapa acima do tempo máximo',
  sector_unattended: 'Setor sem responsável',
};

/** Order of the groups on the screen, each with the types it holds. */
const groupOf: [string, LawNotificationType[]][] = [
  ['Prazos', ['overdue', 'due_soon', 'priority_raised', 'stage_overdue']],
  ['Assinaturas', ['signature']],
  ['Atribuições', ['assignment', 'confirmation']],
  ['Setores', ['sector_unattended']],
];

/** Closes the row menu once one of its actions is chosen. */
function closeRowMenu(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest('details')?.removeAttribute('open');
}

/** Most keys the API accepts in one request. */
const readBatch = 500;

const due = (item: LawNotification) => item.dueAt ? ` · prazo ${day.format(new Date(item.dueAt))}` : '';

const channelNames: Record<LawMessageChannelCode, string> = { email: 'E-mail', whatsapp: 'WhatsApp', telegram: 'Telegram' };
const channelOrder: LawMessageChannelCode[] = ['email', 'whatsapp', 'telegram'];
const stateCopy: Record<LawMessageChannelState['state'], { label: string; tone: string; reason: string | null }> = {
  ready: { label: 'Pronto', tone: 'ok', reason: 'Texto e destinatário prontos. Nada é enviado nesta tela.' },
  failed: { label: 'Falha', tone: 'err', reason: null },
  not_configured: { label: 'Não configurado', tone: 'muted', reason: 'O serviço do canal não está ligado neste ambiente. Nada é enviado.' },
  no_contact: { label: 'Sem destinatário', tone: 'muted', reason: 'Você ainda não cadastrou um contato neste canal; o aviso fica só na caixa de entrada.' },
  unverified: { label: 'Não verificado', tone: 'info', reason: 'O contato ainda não foi verificado; nada sai antes disso.' },
  disabled: { label: 'Desligado', tone: 'muted', reason: 'Você desligou este canal.' },
};
const failureCopy: Record<string, string> = {
  rejected: 'O provedor recusou a mensagem.', transport: 'Não foi possível falar com o servidor de e-mail.', unexpected: 'Falha inesperada no envio.',
};
/** http_401 e semelhantes: o código do provedor vira uma frase. */
function failureText(code: string | null): string {
  if (code && failureCopy[code]) return failureCopy[code]!;
  const http = /^http_(\d{3})$/.exec(code ?? '');
  if (http) return http[1] === '401' || http[1] === '403' ? 'O provedor recusou as credenciais do canal.' : `O provedor respondeu com erro ${http[1]}.`;
  return 'A última tentativa de envio falhou.';
}

function MessagePreview({ spaceId }: { spaceId: string }) {
  const [preview, setPreview] = useState<LawMessagePreview | null>(null);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<LawMessageChannelCode | null>('email');

  async function fetchPreview() {
    const path = `/workspaces/${encodeURIComponent(spaceId)}/notifications/message-preview`;
    try {
      return { preview: await lawGet<LawMessagePreview>(path), problem: '' };
    } catch (error) {
      return { preview: error instanceof LawApiError && error.status === 403 ? null : undefined, problem: 'Não foi possível montar a prévia.' };
    }
  }
  function apply(result: { preview: LawMessagePreview | null | undefined; problem: string }) {
    if (result.preview !== undefined) setPreview(result.preview);
    setProblem(result.problem);
  }
  async function read() { apply(await fetchPreview()); }
  useEffect(() => {
    let live = true;
    void fetchPreview().then((result) => { if (live) apply(result); });
    return () => { live = false; };
  }, [spaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const channels = preview?.channels ?? channelOrder.map((channel) => ({ channel, state: 'not_configured' as const, recipient: null, lastFailure: null }));
  const ordered = channelOrder.map((code) => channels.find((item) => item.channel === code)).filter((item): item is LawMessageChannelState => Boolean(item));
  const textOf = (code: LawMessageChannelCode): string | null => {
    if (!preview) return null;
    if (code === 'email') return preview.email ? `Assunto: ${preview.email.subject}\n\n${preview.email.body}` : null;
    return preview.messages.length ? preview.messages.map((message) => message.text).join('\n\n') : null;
  };
  const ready = ordered.filter((item) => item.state === 'ready').length;

  return (
    <section aria-label="Prévia das mensagens externas" className="message-preview">
      <header className="message-preview__head">
        <div>
          <h2>Mensagens externas</h2>
          <p className="task-muted">Estado de cada canal para você. Esta tela só mostra a prévia: nada é enviado.</p>
        </div>
        <Button onClick={() => void read()}>Atualizar prévia</Button>
      </header>
      {problem && <p role="alert">{problem}</p>}
      {preview && (
        <>
          <table className="message-preview__table">
            <thead><tr><th>Canal</th><th>Destinatário</th><th>Entrega</th><th>Motivo</th><th><span className="visually-hidden">Texto</span></th></tr></thead>
            <tbody>
              {ordered.map((item) => {
                const copy = stateCopy[item.state];
                const reason = item.state === 'failed' ? failureText(item.lastFailure) : copy.reason;
                const text = textOf(item.channel);
                const expanded = open === item.channel;
                return (
                  <Fragment key={item.channel}>
                    <tr>
                      <td><strong>{channelNames[item.channel]}</strong></td>
                      <td>{item.recipient ?? <span className="task-muted">—</span>}</td>
                      <td><span className={`message-preview__tag message-preview__tag--${copy.tone}`}>{copy.label}</span></td>
                      <td className="task-muted">{reason}</td>
                      <td className="message-preview__toggle">
                        <button type="button" aria-expanded={expanded} aria-controls={`mp-${item.channel}`} className="message-preview__link"
                          onClick={() => setOpen(expanded ? null : item.channel)}>{expanded ? 'Ocultar texto' : 'Ver texto'}<span className="visually-hidden"> de {channelNames[item.channel]}</span></button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr><td colSpan={5} id={`mp-${item.channel}`}>
                        {text ? <pre>{text}</pre> : <p role="status" className="task-muted">Não há aviso não lido para resumir.</p>}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="message-preview__insight">{ready === 0 ? 'Nenhum canal está pronto: o serviço ou o seu contato ainda não foram configurados.'
            : `${ready} de ${ordered.length} canais têm texto e destinatário prontos.`}</p>
        </>
      )}
    </section>
  );
}

/** Tipos de aviso são identidade: tons categóricos na ordem fixa dos grupos (o vermelho fica para prazo vencido). */
const meterTone: Record<string, string> = { Prazos: 'var(--law-chart-cat-1)', Assinaturas: 'var(--law-chart-cat-2)', Atribuições: 'var(--law-chart-cat-3)', Setores: 'var(--law-chart-cat-4)' };

/** Resumo dos não lidos: quatro números com unidade e contexto, a divisão por tipo e uma frase calculada. */
function Summary({ all, unread }: { all: LawNotification[]; unread: LawNotification[] }) {
  const kind = (item: LawNotification) => groupOf.find(([, types]) => types.includes(item.type))![0];
  const counts = groupOf.map(([heading]) => ({ heading, value: unread.filter((item) => kind(item) === heading).length }));
  const overdue = unread.filter((item) => item.type === 'overdue').length;
  const oldest = [...unread].sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt))[0];
  const cards = [
    { label: 'Não lidos', value: unread.length, unit: 'avisos', context: `de ${all.length} no total` },
    { label: 'Prazos', value: counts[0].value, unit: 'avisos', context: overdue > 0 ? `${overdue} com prazo vencido` : 'nenhum vencido' },
    { label: 'Assinaturas', value: counts[1].value, unit: 'a assinar', context: 'aguardam a sua assinatura' },
    { label: 'Atribuições', value: counts[2].value, unit: 'avisos', context: 'tarefas atribuídas ou a confirmar' },
  ];
  const text = unread.length === 0
    ? 'Nada pedindo a sua atenção agora. Marcar como lido não registra ciência formal.'
    : `${unread.length} ${unread.length === 1 ? 'aviso não lido' : 'avisos não lidos'}${overdue > 0 ? `, ${overdue} de prazo vencido` : ''}. O mais antigo chegou ${dayLabel(oldest.firstSeenAt, new Date()).toLowerCase()}.`;
  return (
    <div className="inbox__summary">
      <dl className="inbox__kpis">
        {cards.map((card, index) => (
          <div key={card.label} className="inbox__kpi" style={stagger(index)} tabIndex={0}>
            <dt>{card.label}</dt>
            <dd><Count value={card.value} /><small>{card.unit}</small></dd>
            <p>{card.context}</p>
          </div>
        ))}
      </dl>
      <div className="inbox__split" aria-label="Não lidos por tipo">
        <ul className="analytics__legend">
          {counts.map((entry) => <li key={entry.heading}><i style={{ background: meterTone[entry.heading] }} aria-hidden="true" />{entry.heading}<b>{entry.value}</b></li>)}
        </ul>
        <span className="inbox__meter" role="img" aria-label={counts.map((entry) => `${entry.heading} ${percent(entry.value, unread.length)}%`).join(', ')}>
          {counts.filter((entry) => entry.value > 0).map((entry) => (
            <span key={entry.heading} {...tipProps(`${entry.heading}: ${entry.value}`)} style={{ flexGrow: entry.value, background: meterTone[entry.heading] }} />
          ))}
        </span>
      </div>
      <p className="analytics__insight" role="note">
        <StreamIcon name="Information-Circle--Streamline-Ultimate.png" size={16} />
        {text}
      </p>
    </div>
  );
}

export type NotificationListProps = {
  spaceId: string;
  list: LawNotificationList | null;
  failed: boolean;
  onChanged: () => void;
  /** Opens the task of a notice; absent when the user cannot read tasks. */
  onOpenTask?: (item: LawNotification) => void;
};

/** The inbox of notices inside the system. Nothing here sends anything outside it. */
export function NotificationList({ spaceId, list, failed, onChanged, onOpenTask }: NotificationListProps) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<InboxFeedback | null>(null);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const [by, setBy] = useState<'day' | 'type'>('day');
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const [chosen, setChosen] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const listId = useId();
  // Abas, filtros de tipo e agrupamento reorganizam a lista: o Flip leva cada aviso da posição antiga à nova.
  const listRef = useRef<HTMLDivElement>(null);
  const reflow = useFlipReflow(listRef);
  const all = list?.items ?? [];
  const unread = all.filter((item) => !item.read);
  const view = inboxViewState(list, failed);
  const emptyAll = inboxEmptyCopy('all');
  const emptyUnread = inboxEmptyCopy('unread');
  const emptyFiltered = inboxEmptyCopy('filtered');

  async function mark(keys: string[]) {
    if (keys.length === 0) {
      setFeedback(markReadSuccess(0));
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      for (let from = 0; from < keys.length; from += readBatch) {
        await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/notifications/read`, { keys: keys.slice(from, from + readBatch) });
      }
      setFeedback(markReadSuccess(keys.length));
    } catch {
      setFeedback(markReadFailure());
    } finally {
      setSaving(false);
      onChanged();
    }
  }

  const kindOf = (item: LawNotification) => groupOf.find(([, types]) => types.includes(item.type))![0];
  const visible = (tab === 'unread' ? unread : all).filter((item) => !hidden.includes(kindOf(item)))
    .sort((left, right) => right.firstSeenAt.localeCompare(left.firstSeenAt));
  const selected = visible.find((item) => item.key === chosen) ?? visible[0];
  const selectedIndex = selected ? visible.findIndex((item) => item.key === selected.key) : -1;
  const now = new Date();
  const sections: { heading: string; items: LawNotification[] }[] = [];
  for (const item of visible) {
    const heading = by === 'day' ? dayLabel(item.firstSeenAt, now) : kindOf(item);
    const section = sections.find((entry) => entry.heading === heading);
    if (section) section.items.push(item); else sections.push({ heading, items: [item] });
  }
  if (by === 'type') sections.sort((a, b) => groupOf.findIndex(([name]) => name === a.heading) - groupOf.findIndex(([name]) => name === b.heading));

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (visible.length === 0 || selectedIndex < 0) return;
    if (isInboxFocusKey(event.key)) {
      const next = moveInboxFocus(visible.length, selectedIndex, event.key);
      if (next === null) return;
      event.preventDefault();
      const key = visible[next]!.key;
      setChosen(key);
      // By id, not by ref: right after a view switch React attaches refs late (its layout phase waits for the
      // view transition), while the rows are already on screen and answering the keyboard.
      queueMicrotask(() => document.getElementById(`${listId}-${key}`)?.focus({ preventScroll: true }));
      return;
    }
    if (isMarkReadKey(event.key) && selected && !selected.read && !saving) {
      event.preventDefault();
      void mark([selected.key]);
    }
  }

  const showUnreadEmpty = view === 'ready' && tab === 'unread' && unread.length === 0 && hidden.length === 0;
  const showFilteredEmpty = view === 'ready' && all.length > 0 && visible.length === 0 && !showUnreadEmpty;

  return (
    <section className="notices inbox" aria-label="Avisos">
      <div className="inbox__bar">
        <div role="group" aria-label="Quais avisos mostrar" className="inbox__tabs">
          <button type="button" aria-pressed={tab === 'unread'} onClick={() => { reflow(); setTab('unread'); }}>Não lidos · {unread.length}</button>
          <button type="button" aria-pressed={tab === 'all'} onClick={() => { reflow(); setTab('all'); }}>Todos · {all.length}</button>
        </div>
        <span className="inbox__spacer" />
        <ToolMenu label="Filtros">
          <div className="tool-menu__label">Tipo</div>
          {groupOf.map(([heading]) => (
            <button type="button" key={heading} aria-pressed={!hidden.includes(heading)}
              onClick={() => { reflow(); setHidden((current) => current.includes(heading) ? current.filter((name) => name !== heading) : [...current, heading]); }}>{heading}</button>
          ))}
        </ToolMenu>
        <ToolMenu label="Exibir">
          <div className="tool-menu__label">Agrupar por</div>
          <button type="button" aria-pressed={by === 'day'} data-close-menu onClick={() => { reflow(); setBy('day'); }}>Dia</button>
          <button type="button" aria-pressed={by === 'type'} data-close-menu onClick={() => { reflow(); setBy('type'); }}>Tipo</button>
        </ToolMenu>
        <ActionMenu label="Ações dos avisos">
          <li><button type="button" disabled={saving || unread.length === 0}
            onClick={(event) => { closeRowMenu(event); void mark(unread.map((item) => item.key)); }}>Marcar todos como lidos</button></li>
          <li><button type="button" aria-pressed={showPreview}
            onClick={(event) => { closeRowMenu(event); setShowPreview((value) => !value); }}>Prévia das mensagens externas</button></li>
        </ActionMenu>
      </div>
      <p className="inbox__note panel-note"><StreamIcon name="Alert-Circle--Streamline-Ultimate.png" /> {NOTICE_NATURE} {NOTICE_DISCLAIMER}</p>
      <p className="inbox__hint task-muted"><StreamIcon name="Question-Circle--Streamline-Ultimate.png" /> Teclado na lista: <GlyphText text="↑ ↓" /> Home End para mover; R marca o aviso focado como lido.</p>
      <div
        className="inbox__live"
        role={feedback?.tone === 'alert' ? 'alert' : 'status'}
        aria-live={feedback?.tone === 'alert' ? 'assertive' : 'polite'}
      >
        {feedback ? <p className={feedback.tone === 'alert' ? 'panel-error' : 'task-muted'}>{feedback.message}</p> : null}
      </div>
      {failed && (
        <div role="alert">
          <p>{loadFailure().message}</p>
          <Button onClick={onChanged}>Tentar novamente</Button>
        </div>
      )}
      {view === 'loading' && <LoadingState variant="list" label="Carregando avisos…" count={4} />}
      {view === 'empty' && (
        <EmptyState illustration="inbox" title={emptyAll.title}><p>{emptyAll.body}</p></EmptyState>
      )}
      {view === 'ready' && <Summary all={all} unread={unread} />}
      {showUnreadEmpty && (
        <EmptyState illustration="inbox" title={emptyUnread.title}><p>{emptyUnread.body}</p></EmptyState>
      )}
      {view === 'ready' && all.length > 0 && !showUnreadEmpty && (
        <div className="inbox__body">
          <div
            className="inbox__list"
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Caixa de entrada"
            aria-activedescendant={selected ? `${listId}-${selected.key}` : undefined}
            tabIndex={-1}
            onKeyDown={onListKeyDown}
          >
            <header className="inbox__listhead">
              <PanelHeading text="Caixa de entrada" />
              <p className="analytics__sub">{visible.length} de {all.length} {all.length === 1 ? 'aviso' : 'avisos'}, agrupados por {by === 'day' ? 'dia' : 'tipo'}</p>
            </header>
            {showFilteredEmpty && (
              <div className="inbox__none">
                <p className="task-muted" role="status"><strong>{emptyFiltered.title}.</strong> {emptyFiltered.body}</p>
              </div>
            )}
            {sections.map((section) => (
              <div key={section.heading}>
                <h3 className="inbox__day" data-flip-id={`grupo:${section.heading}`}>{section.heading} · {section.items.length}</h3>
                <ul className="inbox__rows">
                  {section.items.map((item) => {
                    const active = item.key === selected?.key;
                    return (
                      <li key={item.key} role="presentation" data-flip-id={item.key}>
                        <button
                          type="button"
                          id={`${listId}-${item.key}`}
                          role="option"
                          aria-selected={active}
                          tabIndex={active ? 0 : -1}
                          className={['inbox__row', item.read ? 'is-read' : 'is-unread', active ? 'is-selected' : ''].join(' ').trim()}
                          aria-label={noticeRowLabel(titles[item.type], item.title, item.read)}
                          data-read={item.read ? 'true' : 'false'}
                          onFocus={() => setChosen(item.key)}
                          onClick={() => setChosen(item.key)}
                        >
                          <span className={`inbox__icon inbox__icon--${tone[item.type]}`} aria-hidden="true"><StreamIcon name={noticeIcon(item)} /></span>
                          <span className="inbox__text">
                            <b>{titles[item.type]} · {item.title}</b>
                            <small>{item.sector ? 'Sem responsável nem suplente · avisado à chefia' : `${item.cnj}${due(item)}`} · {noticeReadLabel(item.read)}</small>
                          </span>
                          <span className={`inbox__state inbox__state--${item.read ? 'read' : 'unread'}`}>{noticeReadLabel(item.read)}</span>
                          <span className="inbox__tag">{kindOf(item)}</span>
                          <time className="inbox__time" dateTime={item.firstSeenAt}>{clock.format(new Date(item.firstSeenAt))}</time>
                          <span className={item.read ? 'inbox__dot inbox__dot--read' : 'inbox__dot'} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <aside className="inbox__detail" aria-label="Detalhe do aviso">
            <p className="inbox__overline">Detalhe do aviso</p>
            {selected ? (
              <>
                <div className="inbox__head">
                  <span className={`inbox__chip inbox__chip--${tone[selected.type]}`}>{titles[selected.type]}</span>
                  <time className="inbox__when" dateTime={selected.firstSeenAt}>{dayLabel(selected.firstSeenAt, now)}, {clock.format(new Date(selected.firstSeenAt))}</time>
                </div>
                <h2>{selected.title}</h2>
                {selected.sector ? (
                  <>
                    <p className="task-muted">{selected.sector.headTitle ? `Chefe: ${selected.sector.headTitle} · ` : ''}sem responsável ativo nem suplente</p>
                    <dl>
                      <div><dt>Desde</dt><dd>{dayLabel(selected.firstSeenAt, now)}, {clock.format(new Date(selected.firstSeenAt))}</dd></div>
                      <div><dt>Processos no setor</dt><dd>{selected.sector.processCount}</dd></div>
                      <div><dt>Avisado</dt><dd>Chefia, no mesmo dia</dd></div>
                      <div><dt>Situação</dt><dd><span className={`inbox__state inbox__state--${selected.read ? 'read' : 'unread'}`}>{noticeReadLabel(selected.read)}</span></dd></div>
                    </dl>
                    <div className="inbox__actions">
                      <Link className="inbox__primary" href="/sistema/setores">Definir responsável em Setores</Link>
                      {!selected.read && <Button isDisabled={saving} onClick={() => void mark([selected.key])}>Marcar como lido</Button>}
                    </div>
                  </>
                ) : (
                <>
                <p className="task-muted">{selected.cnj}</p>
                <dl>
                  <div><dt>Prazo</dt><dd>{selected.dueAt ? `${day.format(new Date(selected.dueAt))}${deadlineNote(selected)}` : 'Sem prazo'}</dd></div>
                  <div><dt>Responsável</dt><dd>{selected.assigneeName ?? 'Sem responsável'}</dd></div>
                  <div>
                    <dt>Situação</dt>
                    <dd>
                      <span className={`inbox__state inbox__state--${selected.read ? 'read' : 'unread'}`}>
                        {noticeReadLabel(selected.read)}
                      </span>
                    </dd>
                  </div>
                  {selected.confidentialityLevel > 0 && <div><dt>Sigilo</dt><dd><ConfidentialityBadge level={selected.confidentialityLevel} /></dd></div>}
                </dl>
                <p className="panel-note inbox__detail-note">{NOTICE_DISCLAIMER}</p>
                <div className="inbox__actions">
                  {onOpenTask && <button type="button" className="inbox__primary" onClick={() => onOpenTask(selected)}>Abrir tarefa</button>}
                  {!selected.read && (
                    <Button isDisabled={saving} onClick={() => void mark([selected.key])}>Marcar como lido</Button>
                  )}
                </div>
                </>
                )}
              </>
            ) : <p className="task-muted">Selecione um aviso para ver o detalhe.</p>}
          </aside>
        </div>
      )}
      {/* Leaves with the notices when access to them is refused, taking what it had read. */}
      {list && showPreview && <MessagePreview key={spaceId} spaceId={spaceId} />}
    </section>
  );
}

/** "· 7 dias de atraso" or "· em 2 dias" from the days until the deadline. */
function deadlineNote(item: LawNotification): string {
  const days = item.daysUntilDue;
  if (days === null) return '';
  if (days < 0) return ` · ${-days} ${days === -1 ? 'dia' : 'dias'} de atraso`;
  return days === 0 ? ' · hoje' : ` · em ${days} ${days === 1 ? 'dia' : 'dias'}`;
}
