import { LAW_NOTICE_FREQUENCIES, lawNoticeFrequencyAllowed, type LawNoticeBell, type LawNoticeChannel, type LawNoticeFrequency, type LawNoticePreferenceType } from '@fokus/contracts';

// Textos do sino de avisos (REI-840), fora do componente para os testes.
export const BELL_PATH = '/notices';
/** O sino e a faixa de avisos do Cloud leem a mesma consulta, a cada minuto. */
export const BELL_REFRESH_MS = 60_000;

export const CHANNEL_LABELS: Record<LawNoticeChannel, string> = { email: 'E-mail', telegram: 'Telegram', whatsapp: 'WhatsApp' };
export const FREQUENCY_LABELS: Record<LawNoticeFrequency, string> = { immediate: 'Na hora', digest: 'Resumo do dia', off: 'Desligado' };

/** Tipos de aviso na ordem da tela de Notificações. O aviso de teste não tem preferência. */
export const NOTICE_GROUPS: readonly { title: string; types: readonly LawNoticePreferenceType[] }[] = [
  { title: 'Tarefas e prazos', types: ['tasks', 'deadline_adjusted', 'control_report', 'prescription', 'idle_process', 'custody_signal'] },
  { title: 'Unidade', types: ['calendar_changed', 'consultation_failed', 'message_credits'] },
  { title: 'Seu acesso', types: ['invite', 'permission_changed', 'access_lifecycle'] },
  { title: 'Fokus Law', types: ['suggestion', 'beta_reminder'] },
];

/** A próxima opção ao tocar na célula, na ordem na hora, resumo do dia e desligado, sem as que o tipo não aceita. */
export function nextFrequency(type: LawNoticePreferenceType, current: LawNoticeFrequency): LawNoticeFrequency {
  const allowed = LAW_NOTICE_FREQUENCIES.filter((frequency) => lawNoticeFrequencyAllowed(type, frequency));
  return allowed[(allowed.indexOf(current) + 1) % allowed.length]!;
}

/** O sino sem o aviso removido, com o contador já corrigido, para a tela responder antes do servidor. */
export function withoutNotice(bell: LawNoticeBell, id: string): LawNoticeBell {
  const removed = bell.notices.find((notice) => notice.id === id);
  if (!removed) return bell;
  return { ...bell, unread: bell.unread - (removed.read ? 0 : 1), notices: bell.notices.filter((notice) => notice.id !== id) };
}

/** Texto do contador para leitores de tela e para o selo visível (acima de 99 vira "99+"). */
export function bellLabel(unread: number): { badge: string | null; label: string } {
  if (unread <= 0) return { badge: null, label: 'Avisos, nenhum novo' };
  return { badge: unread > 99 ? '99+' : String(unread), label: `Avisos, ${unread} ${unread === 1 ? 'novo' : 'novos'}` };
}
