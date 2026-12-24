'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { formatCourtMoment } from '../../lib/dates';
import { lawSend } from '../../lib/law-api';
import { lawQuery } from '../../lib/law-query';
import { deviceLabel, orderSessions, revokedText, type SessionItem } from './sessions-model';
import '../sistema/sistema.css';
import './minhas-sessoes.css';

/**
 * Minhas sessões (REI-845, E5): onde a pessoa vê em que navegadores está com o Law aberto e encerra as que não reconhece.
 * O IP aparece mascarado; o completo fica só na auditoria do login.
 */
export function SessionsWorkspace() {
  const sessions = useQuery(lawQuery<{ sessions: SessionItem[] }>('/me/sessions'));
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const heading = <PageHeading title="Minhas sessões" description="Os navegadores em que você está com o Fokus Law aberto. Encerre qualquer um que você não reconheça." />;

  async function run(key: string, action: () => Promise<Response>, done: (response: Response) => Promise<string>) {
    setBusy(key);
    setNotice('');
    try {
      const response = await action();
      if (!response.ok) throw new Error('rejected');
      setNotice(await done(response));
      await sessions.refetch();
    } catch {
      setNotice('Não foi possível encerrar agora. Tente de novo.');
    } finally {
      setBusy(null);
    }
  }

  if (sessions.isPending) return <PageShell className="permissions-page perm-page">{heading}<LoadingState variant="lines" label="Carregando…" /></PageShell>;
  if (sessions.isError) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar as sessões.</p>
      <button className="fs-btn act-retry" type="button" onClick={() => void sessions.refetch()}>Tentar novamente</button>
    </PageShell>;
  }
  const list = orderSessions(sessions.data.sessions);
  const others = list.filter((item) => !item.current).length;

  return (
    <PageShell className="permissions-page perm-page ms-page">
      {heading}
      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}
      <section className="perm-card" aria-labelledby="ms-title">
        <div className="ms-head">
          <h2 id="ms-title">Sessões abertas</h2>
          <Button action="interrupt" isDisabled={others === 0 || busy !== null}
            onClick={() => void run('others', () => lawSend('POST', '/me/sessions/revoke-others'),
              async (response) => revokedText(((await response.json()) as { revoked: number }).revoked))}>
            Encerrar as outras ({others})
          </Button>
        </div>
        <ul className="ms-list">
          {list.map((item) => (
            <li key={item.id} className={item.current ? 'is-current' : undefined}>
              <div>
                <strong>{deviceLabel(item)}</strong>
                {item.current && <span className="ms-badge">Esta sessão</span>}
                <p className="ms-sub">
                  {[item.unitName, item.ip ? `IP ${item.ip}` : null, `entrou em ${formatCourtMoment(item.startedAt)}`,
                    item.lastSeenAt ? `último uso em ${formatCourtMoment(item.lastSeenAt)}` : null].filter(Boolean).join(' · ')}
                </p>
              </div>
              {!item.current && (
                <Button action="interrupt" isDisabled={busy !== null}
                  onClick={() => void run(item.id, () => lawSend('DELETE', `/me/sessions/${item.id}`), async () => 'A sessão foi encerrada.')}>
                  Encerrar
                </Button>
              )}
            </li>
          ))}
        </ul>
        <p className="ms-sub">Para sair desta sessão, use “Sair” no menu do seu perfil. O acesso também termina sozinho após 1 hora sem uso.</p>
      </section>
    </PageShell>
  );
}
