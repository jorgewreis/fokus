'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LAW_NOTICE_CHANNELS, LAW_NOTICE_FREQUENCIES, LAW_NOTICE_PREFERENCE_TYPES, LAW_NOTICE_TYPE_LABELS, lawNoticeFrequencyAllowed,
  type LawNoticeBell as Bell, type LawNoticeChannel, type LawNoticeFrequency, type LawNoticePreference, type LawNoticePreferenceType,
} from '@fokus/contracts';
import { lawSend } from '../lib/law-api';
import { lawQuery, lawQueryKey } from '../lib/law-query';
import { formatCourtMoment } from '../lib/dates';
import { BELL_PATH, CHANNEL_LABELS, FREQUENCY_LABELS } from './notice-bell-model';
import './notice-bell-panel.css';

const PREFERENCES_PATH = '/me/notice-preferences';

/** Conteúdo da central de avisos. Só é baixado quando a pessoa abre o sino. */
export default function NoticeBellPanel({ data, failed, onClose }: { data: Bell | undefined; failed: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<'notices' | 'preferences'>('notices');
  const client = useQueryClient();
  const unreadIds = data?.notices.filter((notice) => !notice.read).map((notice) => notice.id) ?? [];

  async function markAllRead() {
    if (!unreadIds.length) return;
    await lawSend('POST', '/notices/read', { ids: unreadIds }).catch(() => undefined);
    await client.invalidateQueries({ queryKey: lawQueryKey(BELL_PATH) });
  }

  return (
    <div id="notice-bell-panel" className="notice-bell__panel" role="region" aria-label="Central de avisos">
      <div className="notice-bell__tabs" role="tablist" aria-label="Central de avisos">
        <button type="button" role="tab" aria-selected={tab === 'notices'} onClick={() => setTab('notices')}>Avisos</button>
        <button type="button" role="tab" aria-selected={tab === 'preferences'} onClick={() => setTab('preferences')}>Preferências</button>
      </div>
      {tab === 'notices' ? (
        <div role="tabpanel" className="notice-bell__body">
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
          {unreadIds.length > 0 && <button type="button" className="fs-btn act-mark act-sm notice-bell__action" onClick={markAllRead}>Marcar todos como lidos</button>}
        </div>
      ) : <NoticePreferences />}
    </div>
  );
}

function NoticePreferences() {
  const preferences = useQuery(lawQuery<LawNoticePreference[]>(PREFERENCES_PATH));
  const client = useQueryClient();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'tested'>('idle');
  const valueOf = (type: LawNoticePreferenceType, channel: LawNoticeChannel) =>
    preferences.data?.find((item) => item.type === type && item.channel === channel)?.frequency ?? 'off';

  async function change(type: LawNoticePreferenceType, channel: LawNoticeChannel, frequency: LawNoticeFrequency) {
    setState('saving');
    const response = await lawSend('PUT', PREFERENCES_PATH, { preferences: [{ type, channel, frequency }] }).catch(() => null);
    setState(response?.ok ? 'saved' : 'failed');
    await client.invalidateQueries({ queryKey: lawQueryKey(PREFERENCES_PATH) });
  }

  async function test() {
    const response = await lawSend('POST', '/notices/test').catch(() => null);
    setState(response?.ok ? 'tested' : 'failed');
    await client.invalidateQueries({ queryKey: lawQueryKey(BELL_PATH) });
  }

  if (preferences.isError) return <p className="notice-bell__empty" role="alert">Não foi possível carregar as preferências.</p>;
  if (!preferences.data) return <p className="notice-bell__empty">Carregando…</p>;
  return (
    <div role="tabpanel" className="notice-bell__body">
      <table className="notice-bell__grid">
        <caption className="visually-hidden">Como receber cada tipo de aviso fora do sistema</caption>
        <thead><tr><th scope="col">Aviso</th>{LAW_NOTICE_CHANNELS.map((channel) => <th key={channel} scope="col">{CHANNEL_LABELS[channel]}</th>)}</tr></thead>
        <tbody>
          {LAW_NOTICE_PREFERENCE_TYPES.filter((type) => type !== 'test').map((type) => (
            <tr key={type}>
              <th scope="row">{LAW_NOTICE_TYPE_LABELS[type]}</th>
              {LAW_NOTICE_CHANNELS.map((channel) => (
                <td key={channel}>
                  <select aria-label={`${LAW_NOTICE_TYPE_LABELS[type]} por ${CHANNEL_LABELS[channel]}`} value={valueOf(type, channel)}
                    disabled={state === 'saving'} onChange={(event) => change(type, channel, event.target.value as LawNoticeFrequency)}>
                    {LAW_NOTICE_FREQUENCIES.filter((frequency) => lawNoticeFrequencyAllowed(type, frequency))
                      .map((frequency) => <option key={frequency} value={frequency}>{FREQUENCY_LABELS[frequency]}</option>)}
                  </select>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="notice-bell__hint">Os canais só enviam para contatos verificados. O sino mostra os avisos de qualquer forma.</p>
      <button type="button" className="fs-btn act-open act-sm notice-bell__action" onClick={test}>Enviar aviso de teste</button>
      <p className="notice-bell__hint" role="status">
        {state === 'saved' ? 'Preferência salva.' : state === 'failed' ? 'Não foi possível salvar. Tente de novo.' : state === 'tested' ? 'Aviso de teste enviado ao sino.' : ''}
      </p>
    </div>
  );
}
