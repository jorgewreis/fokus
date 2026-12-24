'use client';

import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import type { LawNoticeBell as Bell } from '@fokus/contracts';
import { lawSend } from '../lib/law-api';
import { lawQueryKey } from '../lib/law-query';
import { formatCourtMoment } from '../lib/dates';
import { BELL_PATH } from './notice-bell-model';
import './notice-bell-panel.css';

/** Conteúdo da central de avisos. Só é baixado quando a pessoa abre o sino. */
export default function NoticeBellPanel({ data, failed, onClose }: { data: Bell | undefined; failed: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const unreadIds = data?.notices.filter((notice) => !notice.read).map((notice) => notice.id) ?? [];

  async function markAllRead() {
    if (!unreadIds.length) return;
    await lawSend('POST', '/notices/read', { ids: unreadIds }).catch(() => undefined);
    await client.invalidateQueries({ queryKey: lawQueryKey(BELL_PATH) });
  }

  return (
    <div id="notice-bell-panel" className="notice-bell__panel" role="region" aria-label="Central de avisos">
      <h2 className="notice-bell__title">Avisos</h2>
      <div className="notice-bell__body">
        {failed && <p className="notice-bell__empty" role="alert">Não foi possível carregar os avisos.</p>}
        {data && data.tasksUnread !== null && data.tasksUnread > 0 && (
          <Link className="notice-bell__tasks" href="/expedicoes/tarefas" onClick={() => onClose()}>
            {data.tasksUnread} {data.tasksUnread === 1 ? 'aviso de tarefa não lido' : 'avisos de tarefas não lidos'}
          </Link>
        )}
        {data && !data.notices.length && <p className="notice-bell__empty">Nenhum aviso do sistema.</p>}
        {data && data.notices.length > 0 && (
          <ul className="notice-bell__list">
            {data.notices.map((notice) => (
              <li key={notice.id} className={notice.read ? 'notice-bell__item' : 'notice-bell__item is-unread'}>
                {notice.link
                  ? <Link href={notice.link} onClick={() => onClose()}>{notice.title}</Link>
                  : <span>{notice.title}</span>}
                <small suppressHydrationWarning>{formatCourtMoment(notice.createdAt)}</small>
              </li>
            ))}
          </ul>
        )}
        <div className="notice-bell__foot">
          {unreadIds.length > 0 && <button type="button" className="fs-btn act-mark act-sm" onClick={markAllRead}>Marcar todos como lidos</button>}
          <Link className="fs-btn act-open act-sm" href="/sistema/notificacoes" onClick={() => onClose()}>Configurar notificações</Link>
        </div>
      </div>
    </div>
  );
}
