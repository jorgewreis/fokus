/** Pessoa fictícia da prévia; produção é total de amostra, sem recalcular fórmula. */
export type PreviewPerson = Readonly<{
  id: string;
  name: string;
  score: number;
  pending: number;
  /** Dias desde o último sorteio; Infinity = nenhum sorteio desde a implantação. */
  days: number;
  enabledByDefault: boolean;
  /** false = aparece na lista, mas não pode receber nesta amostra. */
  eligible: boolean;
  /** Motivo fictício de inelegibilidade; null quando elegível. */
  ineligibilityReason: string | null;
}>;

export type PreviewTone = 'neutral' | 'suggestion' | 'success' | 'blocked' | 'conflict';

type BaseOutcome = {
  title: string;
  message: string;
  tone: PreviewTone;
  /** Motivo legível do bloqueio ou conflito; null nos estados comuns. */
  reason: string | null;
  /** Alternativa de revisão para a chefia. */
  reviewAlternative: string | null;
  /** Reforça que não houve atribuição silenciosa. */
  noAssignment: string | null;
};

export type PreviewOutcome =
  | (BaseOutcome & { kind: 'idle' })
  | (BaseOutcome & { kind: 'invalid_limit' })
  | (BaseOutcome & { kind: 'empty' })
  | (BaseOutcome & { kind: 'unavailable' })
  | (BaseOutcome & { kind: 'suggestion'; name: string })
  | (BaseOutcome & { kind: 'confirmed' })
  | (BaseOutcome & { kind: 'cancelled' })
  | (BaseOutcome & { kind: 'conflict' })
  | (BaseOutcome & { kind: 'invalidated' });

const NO_ASSIGNMENT =
  'Nenhuma tarefa foi atribuída. A aprovação humana continua obrigatória nesta prévia.';

function plain(kind: PreviewOutcome['kind'], title: string, message: string, tone: PreviewTone): PreviewOutcome {
  return { kind, title, message, tone, reason: null, reviewAlternative: null, noAssignment: null } as PreviewOutcome;
}

/** Amostra fixa da prévia aprovada; valores ilustrativos, sem API. */
export const SAMPLE_PEOPLE: readonly PreviewPerson[] = [
  { id: 'ana', name: 'Ana (exemplo)', score: 18, pending: 4, days: 6, enabledByDefault: true, eligible: true, ineligibilityReason: null },
  { id: 'bruno', name: 'Bruno (exemplo)', score: 12, pending: 3, days: 4, enabledByDefault: true, eligible: true, ineligibilityReason: null },
  { id: 'carla', name: 'Carla (exemplo)', score: 12, pending: 6, days: 9, enabledByDefault: true, eligible: true, ineligibilityReason: null },
  { id: 'daniela', name: 'Daniela (exemplo)', score: 12, pending: 3, days: 6, enabledByDefault: false, eligible: true, ineligibilityReason: null },
  { id: 'elisa', name: 'Elisa (exemplo)', score: 12, pending: 3, days: 6, enabledByDefault: false, eligible: true, ineligibilityReason: null },
  { id: 'fabio', name: 'Fábio (exemplo)', score: 12, pending: 3, days: Number.POSITIVE_INFINITY, enabledByDefault: false, eligible: true, ineligibilityReason: null },
  {
    id: 'gisele',
    name: 'Gisele (exemplo)',
    score: 10,
    pending: 2,
    days: 12,
    enabledByDefault: false,
    eligible: false,
    ineligibilityReason: 'Sem acesso ao processo neste exemplo.',
  },
  {
    id: 'heitor',
    name: 'Heitor (exemplo)',
    score: 9,
    pending: 1,
    days: 20,
    enabledByDefault: false,
    eligible: false,
    ineligibilityReason: 'Não habilitado pela chefia para receber tarefas neste exemplo.',
  },
];

export const idleOutcome = (): PreviewOutcome =>
  plain('idle', 'Nenhuma simulação realizada', 'O resultado aparecerá aqui.', 'neutral');

export const confirmedOutcome = (): PreviewOutcome => ({
  kind: 'confirmed',
  title: 'Confirmação simulada',
  message: 'Esta é uma prévia: nenhuma tarefa foi atribuída.',
  tone: 'success',
  reason: null,
  reviewAlternative: null,
  noAssignment: NO_ASSIGNMENT,
});

export const cancelledOutcome = (): PreviewOutcome => ({
  kind: 'cancelled',
  title: 'Prévia cancelada',
  message: 'Nenhuma tarefa foi atribuída.',
  tone: 'neutral',
  reason: null,
  reviewAlternative: null,
  noAssignment: NO_ASSIGNMENT,
});

export const conflictOutcome = (): PreviewOutcome => ({
  kind: 'conflict',
  title: 'Conflito de alocação simulado',
  message: 'A sugestão anterior deixou de ser válida antes da confirmação.',
  tone: 'conflict',
  reason:
    'Neste exemplo, outra operação teria alterado a carga ou a seleção enquanto a chefia ainda revisava. A sugestão antiga não pode ser confirmada.',
  reviewAlternative:
    'Revise os habilitados e simule de novo. Não confirme com base na sugestão antiga; a atribuição só ocorre após nova aprovação humana.',
  noAssignment: NO_ASSIGNMENT,
});

export const invalidatedOutcome = (): PreviewOutcome => ({
  kind: 'invalidated',
  title: 'Critérios alterados',
  message: 'Simule novamente para obter uma nova sugestão. Nenhuma tarefa foi atribuída.',
  tone: 'neutral',
  reason: null,
  reviewAlternative: 'Ajuste os critérios e execute uma nova simulação antes de confirmar.',
  noAssignment: NO_ASSIGNMENT,
});

export function emptyOutcome(): PreviewOutcome {
  return {
    kind: 'empty',
    title: 'Nenhuma pessoa selecionada',
    message: 'Não há participantes marcados para esta simulação.',
    tone: 'blocked',
    reason: 'A prévia precisa de pelo menos uma pessoa na amostra para propor responsável.',
    reviewAlternative: 'Marque participantes elegíveis na lista e simule novamente.',
    noAssignment: NO_ASSIGNMENT,
  };
}

export function unavailableOutcome(blocked: readonly PreviewPerson[]): PreviewOutcome {
  const details = blocked
    .map((person) => `${person.name}: ${person.ineligibilityReason ?? 'Inelegível neste exemplo.'}`)
    .join(' ');
  return {
    kind: 'unavailable',
    title: 'Nenhum responsável elegível',
    message: 'Ninguém entre as pessoas selecionadas pode receber a tarefa neste exemplo.',
    tone: 'blocked',
    reason: details || 'Nenhuma pessoa selecionada atende aos critérios fictícios de elegibilidade (ativa, habilitada e com acesso ao processo).',
    reviewAlternative:
      'Revise quem está ativo, habilitado pela chefia e com acesso ao processo, depois simule novamente. A atribuição manual também exige confirmação humana.',
    noAssignment: NO_ASSIGNMENT,
  };
}

/**
 * Seleciona sugestão: menor produção, menos pendências, maior intervalo desde o último sorteio;
 * empate integral sorteia. `taskScore` é a soma da tarefa de exemplo pela fórmula definida.
 * Pessoas inelegíveis entram no resultado de indisponibilidade, nunca na sugestão.
 */
export function simulateSuggestion(
  selected: readonly PreviewPerson[],
  limit: number,
  taskScore: number,
  chooseIndex: (upperBound: number) => number = (upper) => Math.floor(Math.random() * upper),
): PreviewOutcome {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return {
      kind: 'invalid_limit',
      title: 'Informe um limite válido',
      message: 'Use um número inteiro entre 1 e 50.',
      tone: 'blocked',
      reason: 'O limite de pendências deste exemplo está fora da faixa permitida.',
      reviewAlternative: 'Ajuste o limite entre 1 e 50 e simule novamente.',
      noAssignment: NO_ASSIGNMENT,
    };
  }
  if (selected.length === 0) return emptyOutcome();

  const eligible = selected.filter((person) => person.eligible);
  if (eligible.length === 0) return unavailableOutcome(selected);

  const below = eligible.filter((person) => person.pending < limit);
  const candidates = below.length ? below : eligible;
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
    message: `${below.length ? 'Amostra abaixo do limite.' : 'Todas as pessoas elegíveis selecionadas estão no limite ou acima.'} Produção: ${winner.score} pontos; pendências: ${winner.pending}. Tarefa de exemplo: ${taskLabel} pontos pela fórmula (ct + pt + pp + p) / (total possível / 5).`,
    tone: 'suggestion',
    reason: null,
    reviewAlternative: 'Confirme somente se a sugestão ainda fizer sentido; cancelar ou simular conflito descarta a proposta sem atribuir.',
    noAssignment: null,
  };
}
