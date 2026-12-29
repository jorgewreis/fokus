'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import type { LawNoticeBell as Bell } from '@fokus/contracts';
import { Icon } from '@fokus/ui';
import { lawSend } from '../lib/law-api';
import { lawQueryKey } from '../lib/law-query';
import { formatCourtMoment } from '../lib/dates';
import { BELL_PATH, withoutNotice } from './notice-bell-model';
import { useSeenNotices } from './use-seen-notices';
import './notice-bell-panel.css';

/** Conteúdo da central de avisos. Só é baixado quando a pessoa abre o sino. */
export default function NoticeBellPanel({ data, failed, onClose }: { data: Bell | undefined; failed: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const list = useRef<HTMLUListElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [status, setStatus] = useState('');
  const notices = data?.notices ?? [];
  const unreadIds = notices.filter((notice) => !notice.read).map((notice) => notice.id);

  const send = async (path: string, ids: string[]): Promise<boolean> => {
    const done = await lawSend('POST', path, { ids }).then(() => true, () => false);
    await client.invalidateQueries({ queryKey: lawQueryKey(BELL_PATH) });
    return done;
  };
  useSeenNotices(list, notices, (ids) => send('/notices/read', ids));

  // O aviso some na hora; se o servidor recusar, a nova leitura o traz de volta.
  async function dismiss(id: string) {
    const rows = [...list.current?.querySelectorAll<HTMLElement>('[data-notice-id]') ?? []];
    const index = rows.findIndex((row) => row.dataset.noticeId === id);
    const next = rows[index + 1] ?? rows[index - 1];
    (next?.querySelector<HTMLElement>('.notice-bell__remove') ?? title.current)?.focus({ preventScroll: true });
    await client.cancelQueries({ queryKey: lawQueryKey(BELL_PATH) });
    client.setQueryData<Bell>(lawQueryKey(BELL_PATH), (bell) => bell && withoutNotice(bell, id));
    setStatus(await send('/notices/dismiss', [id]) ? 'Aviso removido.' : 'Não foi possível remover o aviso. Tente de novo.');
  }

  return (
    <div id="notice-bell-panel" className="notice-bell__panel" role="region" aria-label="Central de avisos">
      <h2 ref={title} className="notice-bell__title" tabIndex={-1}>Avisos</h2>
      <div className="notice-bell__body">
        {failed && <p className="notice-bell__empty" role="alert">Não foi possível carregar os avisos.</p>}
        <p className={status.startsWith('Não') ? 'notice-bell__status' : 'visually-hidden'} role="status">{status}</p>
        {data && data.tasksUnread !== null && data.tasksUnread > 0 && (
          <Link className="notice-bell__tasks" href="/expedicoes/tarefas" onClick={() => onClose()}>
            {data.tasksUnread} {data.tasksUnread === 1 ? 'aviso de tarefa não lido' : 'avisos de tarefas não lidos'}
          </Link>
        )}
        {data && !notices.length && <p className="notice-bell__empty">Nenhum aviso do sistema.</p>}
        {notices.length > 0 && (
          <ul ref={list} className="notice-bell__list">
            {notices.map((notice) => (
              <li key={notice.id} data-notice-id={notice.id} className={notice.read ? 'notice-bell__item' : 'notice-bell__item is-unread'}>
                <div className="notice-bell__text">
                  {notice.link
                    ? <Link href={notice.link} onClick={() => onClose()}>{notice.title}</Link>
                    : <span>{notice.title}</span>}
                  <small>{!notice.read && <b>Novo</b>}<time dateTime={notice.createdAt} suppressHydrationWarning>{formatCourtMoment(notice.createdAt)}</time></small>
                </div>
                <button type="button" className="notice-bell__remove" aria-label={`Remover aviso: ${notice.title}`} title="Remover aviso" onClick={() => void dismiss(notice.id)}>
                  <Icon name="x" size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="notice-bell__foot">
          {unreadIds.length > 0 && <button type="button" className="fs-btn act-mark act-sm" onClick={() => void send('/notices/read', unreadIds)}>Marcar todos como lidos</button>}
          <Link className="fs-btn act-open act-sm" href="/sistema/notificacoes" onClick={() => onClose()}>Configurar notificações</Link>
        </div>
      </div>
    </div>
  );
}
