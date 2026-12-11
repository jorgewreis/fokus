export type SubscriptionStatus = 'active' | 'grace' | 'suspended' | 'cancelled' | 'none';
export type ModuleStatus = 'active' | 'suspended' | 'expired';

export const subscriptionStatusLabels: Record<SubscriptionStatus, string> = {
  active: 'Ativa', grace: 'Em tolerância', suspended: 'Suspensa', cancelled: 'Encerrada', none: 'Sem assinatura',
};
export const moduleStatusLabels: Record<ModuleStatus, string> = { active: 'Ativo', suspended: 'Suspenso', expired: 'Vencido' };

/** Dias inteiros entre hoje e a data de validade (negativo quando já venceu); datas de calendário, sem horário. */
export function daysUntil(validUntil: string, today: string): number {
  return Math.round((Date.parse(`${validUntil}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export const EXPIRY_WARNING_DAYS = 30;

/** Aviso mostrado no topo da tela, ou null quando não há o que avisar. */
export function expiryNotice(status: SubscriptionStatus, validUntil: string | null, graceUntil: string | null, today: string): string | null {
  if (status === 'suspended') return 'A assinatura está suspensa. Procure o administrador do portal para regularizá-la.';
  if (status === 'cancelled') return 'A assinatura foi encerrada.';
  if (status === 'grace') {
    return graceUntil ? `A assinatura está em período de tolerância até ${format(graceUntil)}. Regularize no portal para não perder o acesso.`
      : 'A assinatura está em período de tolerância. Regularize no portal para não perder o acesso.';
  }
  if (status !== 'active' || !validUntil) return null;
  const left = daysUntil(validUntil, today);
  if (left < 0) return `A validade terminou em ${format(validUntil)}.`;
  if (left <= EXPIRY_WARNING_DAYS) return left === 0 ? 'A assinatura vence hoje.' : `A assinatura vence em ${left} ${left === 1 ? 'dia' : 'dias'} (${format(validUntil)}).`;
  return null;
}

export const format = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
