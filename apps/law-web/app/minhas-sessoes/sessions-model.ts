/** Minhas sessões (REI-845): textos da tela, sem React, para os testes. */
export type SessionItem = {
  id: string; current: boolean; unitName: string | null; client: string | null; ip: string | null;
  startedAt: string; lastSeenAt: string | null; expiresAt: string | null;
};

/** Linha principal: navegador e sistema, ou um texto neutro quando não foi possível identificar. */
export const deviceLabel = (item: SessionItem): string => item.client ?? 'Navegador não identificado';

/** A atual primeiro; as outras da mais recente para a mais antiga. */
export function orderSessions(items: readonly SessionItem[]): SessionItem[] {
  return [...items].sort((a, b) => Number(b.current) - Number(a.current) || b.startedAt.localeCompare(a.startedAt));
}

export function revokedText(count: number): string {
  if (count === 0) return 'Não havia outras sessões abertas.';
  return count === 1 ? 'A outra sessão foi encerrada.' : `${count} sessões foram encerradas.`;
}
