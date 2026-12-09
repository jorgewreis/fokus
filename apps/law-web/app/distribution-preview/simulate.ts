/** Pessoa fictícia da prévia; produção é total de amostra, sem recalcular fórmula. */
export type PreviewPerson = Readonly<{
  id: string;
  name: string;
  score: number;
  pending: number;
  /** Dias desde o último sorteio; Infinity = nenhum sorteio desde a implantação. */
  days: number;
  enabledByDefault: boolean;
}>;

export type PreviewOutcome =
  | { kind: 'idle'; title: string; message: string }
  | { kind: 'invalid_limit'; title: string; message: string }
  | { kind: 'empty'; title: string; message: string }
  | { kind: 'suggestion'; title: string; message: string; name: string }
  | { kind: 'confirmed'; title: string; message: string }
  | { kind: 'cancelled'; title: string; message: string }
  | { kind: 'conflict'; title: string; message: string }
  | { kind: 'invalidated'; title: string; message: string };

/** Amostra fixa da prévia aprovada; valores ilustrativos, sem API. */
export const SAMPLE_PEOPLE: readonly PreviewPerson[] = [
  { id: 'ana', name: 'Ana (exemplo)', score: 18, pending: 4, days: 6, enabledByDefault: true },
  { id: 'bruno', name: 'Bruno (exemplo)', score: 12, pending: 3, days: 4, enabledByDefault: true },
  { id: 'carla', name: 'Carla (exemplo)', score: 12, pending: 6, days: 9, enabledByDefault: true },
  { id: 'daniela', name: 'Daniela (exemplo)', score: 12, pending: 3, days: 6, enabledByDefault: false },
  { id: 'elisa', name: 'Elisa (exemplo)', score: 12, pending: 3, days: 6, enabledByDefault: false },
  { id: 'fabio', name: 'Fábio (exemplo)', score: 12, pending: 3, days: Number.POSITIVE_INFINITY, enabledByDefault: false },
];

export const idleOutcome = (): PreviewOutcome => ({
  kind: 'idle',
  title: 'Nenhuma simulação realizada',
  message: 'O resultado aparecerá aqui.',
});

export const confirmedOutcome = (): PreviewOutcome => ({
  kind: 'confirmed',
  title: 'Confirmação simulada',
  message: 'Esta é uma prévia: nenhuma tarefa foi atribuída.',
});

export const cancelledOutcome = (): PreviewOutcome => ({
  kind: 'cancelled',
  title: 'Prévia cancelada',
  message: 'Nenhuma tarefa foi atribuída.',
});

export const conflictOutcome = (): PreviewOutcome => ({
  kind: 'conflict',
  title: 'A distribuição mudou',
  message: 'Este exemplo simula um conflito. Atualize os dados e simule novamente. Nenhuma tarefa foi atribuída.',
});

export const invalidatedOutcome = (): PreviewOutcome => ({
  kind: 'invalidated',
  title: 'Critérios alterados',
  message: 'Simule novamente para obter uma nova sugestão. Nenhuma tarefa foi atribuída.',
});

/**
 * Seleciona sugestão: menor produção, menos pendências, maior intervalo desde o último sorteio;
 * empate integral sorteia. `taskScore` é a soma da tarefa de exemplo pela fórmula definida.
 */
export function simulateSuggestion(
  selected: readonly PreviewPerson[],
  limit: number,
  taskScore: number,
  chooseIndex: (upperBound: number) => number = (upper) => Math.floor(Math.random() * upper),
): PreviewOutcome {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return { kind: 'invalid_limit', title: 'Informe um limite válido', message: 'Use um número inteiro entre 1 e 50.' };
  }
  if (selected.length === 0) {
    return { kind: 'empty', title: 'Nenhuma pessoa habilitada', message: 'Selecione pelo menos uma pessoa para simular.' };
  }
  const below = selected.filter((person) => person.pending < limit);
  const candidates = below.length ? below : selected;
  const ranked = [...candidates].sort((a, b) => a.score - b.score || a.pending - b.pending || b.days - a.days);
  const first = ranked[0]!;
  const tied = ranked.filter((person) => person.score === first.score && person.pending === first.pending && person.days === first.days);
  const index = tied.length === 1 ? 0 : chooseIndex(tied.length);
  const winner = tied[index] ?? first;
  const taskLabel = taskScore.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return {
    kind: 'suggestion',
    name: winner.name,
    title: `Sugestão: ${winner.name}`,
    message: `${below.length ? 'Amostra abaixo do limite.' : 'Todas as pessoas selecionadas estão no limite ou acima.'} Produção: ${winner.score} pontos; pendências: ${winner.pending}. Tarefa de exemplo: ${taskLabel} pontos pela fórmula (ct + pt + pp + p) / (total possível / 5).`,
  };
}
