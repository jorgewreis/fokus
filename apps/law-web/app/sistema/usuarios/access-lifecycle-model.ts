import { LAW_BOND_TYPE_LABELS, type LawBondType } from '@fokus/contracts';
import { courtDay, daysBetween, formatCourtDate } from '../../../lib/dates';

/** Ciclo de vida do acesso na tela de Usuários (REI-845): textos e checagens, sem React. */

export const bondLabel = (code: string | null | undefined): string =>
  (code ? LAW_BOND_TYPE_LABELS[code as LawBondType] ?? code : 'Não informado');

/** Validade da lotação, com o aviso quando faltam 30 dias ou menos. `today` é o dia civil da unidade. */
export function validityLabel(validUntil: string | null | undefined, today: string): { text: string; soon: boolean } {
  if (!validUntil) return { text: 'Sem data de término', soon: false };
  const days = daysBetween(today, validUntil);
  const date = formatCourtDate(`${validUntil}T12:00:00Z`);
  if (days < 0) return { text: `Venceu em ${date}`, soon: true };
  if (days === 0) return { text: `Vence hoje (${date})`, soon: true };
  return { text: days <= 30 ? `Até ${date} (${days === 1 ? 'falta 1 dia' : `faltam ${days} dias`})` : `Até ${date}`, soon: days <= 30 };
}

/** O motivo do encerramento é obrigatório e vai para a auditoria (Decisão 8). */
export const revokeReasonProblem = (reason: string): string | null =>
  (reason.trim().length < 10 ? 'Descreva o motivo com ao menos 10 caracteres. Ele fica na auditoria.' : null);

export const todayOfUnit = (): string => courtDay(new Date());
