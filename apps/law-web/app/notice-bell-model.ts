import type { LawNoticeChannel, LawNoticeFrequency } from '@fokus/contracts';

// Textos do sino de avisos (REI-840), fora do componente para os testes.
export const BELL_PATH = '/notices';

export const CHANNEL_LABELS: Record<LawNoticeChannel, string> = { email: 'E-mail', telegram: 'Telegram', whatsapp: 'WhatsApp' };
export const FREQUENCY_LABELS: Record<LawNoticeFrequency, string> = { immediate: 'Na hora', digest: 'Resumo do dia', off: 'Desligado' };

/** Texto do contador para leitores de tela e para o selo visível (acima de 99 vira "99+"). */
export function bellLabel(unread: number): { badge: string | null; label: string } {
  if (unread <= 0) return { badge: null, label: 'Avisos, nenhum novo' };
  return { badge: unread > 99 ? '99+' : String(unread), label: `Avisos, ${unread} ${unread === 1 ? 'novo' : 'novos'}` };
}
