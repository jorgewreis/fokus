'use client';

import Button from '@atlaskit/button/default/button';
import type { LawNotification, LawNotificationList, LawNotificationType } from '@fokus/contracts';
import { ConfidentialityBadge, EmptyState } from '@fokus/ui';
import { useState } from 'react';
import { lawSend } from '../../lib/law-api';

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short' });

const titles: Record<LawNotificationType, string> = {
  signature: 'Aguarda a sua assinatura',
  overdue: 'Prazo vencido',
  due_soon: 'Prazo próximo',
  confirmation: 'Indicação aguarda confirmação',
  assignment: 'Tarefa atribuída a você',
};

/** Most keys the API accepts in one request. */
const readBatch = 500;

const due = (item: LawNotification) => item.dueAt ? ` · prazo ${day.format(new Date(item.dueAt))}` : '';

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

  return (
    <section className="signature-area" aria-label="Avisos">
      {failed && <div role="alert"><p>Não foi possível carregar os avisos.</p><Button onClick={onChanged}>Tentar novamente</Button></div>}
      {!failed && !list && <p role="status">Carregando avisos…</p>}
      {problem && <p role="alert">{problem}</p>}
      {list?.items.length === 0 && <EmptyState title="Nenhum aviso"><p>Não há atribuições, prazos ou assinaturas pedindo a sua atenção.</p></EmptyState>}
      {unread.length > 0 && <Button isDisabled={saving} onClick={() => void mark(unread.map((item) => item.key))}>Marcar todos como lidos</Button>}
      {list && list.items.length > 0 && (
        <ul className="notice-list">
          {list.items.map((item) => (
            <li key={item.key} className={item.read ? 'notice notice--read' : 'notice'}>
              <span>
                <b>{titles[item.type]}</b>{item.read && <span className="task-muted"> · lido</span>}
                <br />{item.title}
                <span className="task-muted"> · {item.cnj}{due(item)}</span>
                {item.confidentialityLevel > 0 && <ConfidentialityBadge level={item.confidentialityLevel} compact />}
              </span>
              {!item.read && (
                <Button appearance="subtle" isDisabled={saving} aria-label={`Marcar como lido: ${titles[item.type]}, ${item.title}`}
                  onClick={() => void mark([item.key])}>Marcar como lido</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
