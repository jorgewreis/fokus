'use client';

import Button from '@atlaskit/button/default/button';
import type { LawMessagePreview, LawNotification, LawNotificationList, LawNotificationType } from '@fokus/contracts';
import { ConfidentialityBadge, EmptyState } from '@fokus/ui';
import { useState, type MouseEvent } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { ActionMenu } from './task-table';

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short' });

const titles: Record<LawNotificationType, string> = {
  signature: 'Aguarda a sua assinatura',
  overdue: 'Prazo vencido',
  due_soon: 'Prazo próximo',
  confirmation: 'Indicação aguarda confirmação',
  assignment: 'Tarefa atribuída a você',
};

/** Order of the groups on the screen, each with the types it holds. */
const groupOf: [string, LawNotificationType[]][] = [
  ['Prazos', ['overdue', 'due_soon']],
  ['Assinaturas', ['signature']],
  ['Atribuições', ['assignment', 'confirmation']],
];

/** Closes the row menu once one of its actions is chosen. */
function closeRowMenu(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest('details')?.removeAttribute('open');
}

/** Most keys the API accepts in one request. */
const readBatch = 500;

const due = (item: LawNotification) => item.dueAt ? ` · prazo ${day.format(new Date(item.dueAt))}` : '';

function MessagePreview({ spaceId }: { spaceId: string }) {
  const [preview, setPreview] = useState<LawMessagePreview | null>(null);
  const [problem, setProblem] = useState('');

  async function read() {
    setProblem('');
    try {
      setPreview(await lawGet<LawMessagePreview>(`/workspaces/${encodeURIComponent(spaceId)}/notifications/message-preview`));
    } catch (error) {
      if (error instanceof LawApiError && error.status === 403) setPreview(null);
      setProblem('Não foi possível montar a prévia.');
    }
  }

  return (
    <section aria-label="Prévia das mensagens externas" className="message-preview">
      <h2>Mensagens externas</h2>
      <p className="task-muted">Nada é enviado: ainda não há e-mail, WhatsApp ou Telegram configurado. A prévia mostra o texto dos avisos não lidos.</p>
      <Button onClick={() => void read()}>Ver prévia</Button>
      {problem && <p role="alert">{problem}</p>}
      {preview && !preview.email && <p role="status">Não há aviso não lido para resumir.</p>}
      {preview?.email && <pre>{`Assunto: ${preview.email.subject}\n\n${preview.email.body}`}</pre>}
      {preview?.messages.map((message) => <pre key={message.key}>{message.text}</pre>)}
    </section>
  );
}

export type NotificationListProps = {
  spaceId: string;
  list: LawNotificationList | null;
  failed: boolean;
  onChanged: () => void;
};

/** Notices inside the system. Nothing here sends anything outside it. */
export function NotificationList({ spaceId, list, failed, onChanged }: NotificationListProps) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const unread = list?.items.filter((item) => !item.read) ?? [];

  async function mark(keys: string[]) {
    setSaving(true);
    setProblem('');
    try {
      for (let from = 0; from < keys.length; from += readBatch) {
        await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/notifications/read`, { keys: keys.slice(from, from + readBatch) });
      }
    } catch {
      setProblem('Não foi possível marcar como lido. Tente novamente.');
    } finally {
      setSaving(false);
      onChanged();
    }
  }

  const groups = groupOf.map(([heading, types]) => ({
    heading,
    items: list?.items.filter((item) => types.includes(item.type)) ?? [],
  }));

  return (
    <section className="notices" aria-label="Avisos">
      <div className="notices__bar">
        <span className="notices__count">Não lidos · {unread.length}</span>
        <ActionMenu label="Ações dos avisos">
          <li><button type="button" disabled={saving || unread.length === 0}
            onClick={(event) => { closeRowMenu(event); void mark(unread.map((item) => item.key)); }}>Marcar todos como lidos</button></li>
        </ActionMenu>
      </div>
      {failed && <div role="alert"><p>Não foi possível carregar os avisos.</p><Button onClick={onChanged}>Tentar novamente</Button></div>}
      {!failed && !list && <p role="status">Carregando avisos…</p>}
      {problem && <p role="alert">{problem}</p>}
      {list?.items.length === 0 && <EmptyState title="Nenhum aviso"><p>Não há atribuições, prazos ou assinaturas pedindo a sua atenção.</p></EmptyState>}
      {list && list.items.length > 0 && groups.map((group) => (
        <div className="notices__group" key={group.heading}>
          <h3>{group.heading} · {group.items.length}</h3>
          {group.items.length === 0 && <p className="task-muted">Nada aqui.</p>}
          <ul className="notice-list">
            {group.items.map((item) => (
              <li key={item.key} className={item.read ? 'notice notice--read' : 'notice'}>
                <span className={`notice__dot notice__dot--${item.type}`} aria-hidden="true" />
                <span className="notice__text">
                  <b>{titles[item.type]}</b>{item.read && <span className="task-muted"> · lido</span>}
                  <span className="task-muted"> · {item.title} · {item.cnj}{due(item)}</span>
                  {item.confidentialityLevel > 0 && <ConfidentialityBadge level={item.confidentialityLevel} compact />}
                </span>
                {!item.read && (
                  <ActionMenu label={`Ações: ${titles[item.type]}, ${item.title}`}>
                    <li><button type="button" disabled={saving} aria-label={`Marcar como lido: ${titles[item.type]}, ${item.title}`}
                      onClick={(event) => { closeRowMenu(event); void mark([item.key]); }}>Marcar como lido</button></li>
                  </ActionMenu>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {/* Leaves with the notices when access to them is refused, taking what it had read. */}
      {list && <MessagePreview key={spaceId} spaceId={spaceId} />}
    </section>
  );
}
