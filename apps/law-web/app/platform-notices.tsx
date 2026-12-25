'use client';

import { useQuery } from '@tanstack/react-query';
import type { LawNoticeBell, LawPlatformNoticeKind } from '@fokus/contracts';
import { Icon, type IconName } from '@fokus/ui';
import { lawQuery } from '../lib/law-query';
import { BELL_PATH, BELL_REFRESH_MS } from './notice-bell-model';
import './platform-notices.css';

const KINDS: Record<LawPlatformNoticeKind, { label: string; icon: IconName }> = {
  manutencao: { label: 'Manutenção programada', icon: 'triangle-alert' },
  instabilidade: { label: 'Instabilidade', icon: 'circle-alert' },
  comunicado: { label: 'Comunicado', icon: 'info' },
};

/** Avisos da equipe do Fokus Cloud, no período marcado. Vêm com o sino, na mesma consulta. */
export function PlatformNotices() {
  const { data } = useQuery({ ...lawQuery<LawNoticeBell>(BELL_PATH), refetchInterval: BELL_REFRESH_MS });
  // A região existe mesmo vazia: o leitor de tela só anuncia o que entra em uma região já presente. A API da versão anterior não manda a lista.
  return (
    <div className="platform-notices" aria-live="polite">
      {(data?.platform ?? []).map(({ id, kind, message }) => (
        <p key={id} className={`platform-notice platform-notice--${kind}`}>
          <Icon name={KINDS[kind].icon} size={18} />
          <span><strong>{KINDS[kind].label}.</strong> {message}</span>
        </p>
      ))}
    </div>
  );
}
