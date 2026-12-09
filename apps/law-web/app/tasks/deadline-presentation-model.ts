import type { LawTaskDueStatus } from '@fokus/contracts';
import { dueLabel, plural } from './format';

const TIME_ZONE = 'America/Bahia';
const DAY_MS = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE });

/** Kind of managerial deadline origin in the pilot. */
export type DeadlineKind = 'standalone' | 'expedition';

export const DEADLINE_NATURE = 'Prazo gerencial em dias corridos.';

export const DEADLINE_DISCLAIMER =
  'Este prazo é gerencial e não substitui prazo processual.';

/** Origin of the count: standalone from creation; joint from the expedition's initial date (creation). */
export function deadlineOriginLine(kind: DeadlineKind): string {
  if (kind === 'standalone') {
    return 'Origem: a contagem começa na criação da tarefa avulsa.';
  }
  return 'Origem: a contagem começa na data inicial da expedição conjunta, definida na criação do conjunto.';
}

/** Short creation-form hint without internal decision dates. */
export function deadlineCreationHint(kind: DeadlineKind): string {
  if (kind === 'standalone') {
    return 'Prazo gerencial: dias corridos contados a partir da criação desta tarefa.';
  }
  return 'Prazo gerencial: dias corridos contados a partir da data inicial da expedição (criação deste conjunto). Não há seletor de data inicial.';
}

/** Concrete example with dates, for teaching the calendar-day rule. */
export function deadlineExampleLine(start: Date, days: number): string {
  if (!Number.isFinite(days) || days < 0 || Number.isNaN(start.getTime())) {
    return 'Informe os dias corridos para ver um exemplo de conclusão prevista.';
  }
  const conclusion = new Date(start.getTime() + days * DAY_MS);
  return `Exemplo: ${plural(days, 'dia corrido', 'dias corridos')} a partir de ${dayFormat.format(start)} → conclusão prevista ${dayFormat.format(conclusion)}.`;
}

export function formatDeadlineDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  return dayFormat.format(new Date(time));
}

export type DeadlineStatusInput = {
  dueAt: string | null;
  dueStatus: LawTaskDueStatus;
  daysUntilDue: number | null;
};

/** Absolute date plus relative status, or the empty managerial case. */
export function deadlineStatusLine(input: DeadlineStatusInput): string {
  if (input.daysUntilDue === null || !input.dueAt) {
    return 'Sem prazo gerencial definido.';
  }
  const day = formatDeadlineDay(input.dueAt);
  const relative = dueLabel(input);
  return day ? `Data-limite gerencial: ${day} · ${relative}` : `Data-limite gerencial · ${relative}`;
}

export type DeadlineDetailModel = {
  fieldLabel: string;
  nature: string;
  origin: string;
  status: string;
  disclaimer: string;
  adjustmentNote: string;
};

/** Readable block under the task detail date field. */
export function deadlineDetailModel(
  kind: DeadlineKind,
  input: DeadlineStatusInput,
): DeadlineDetailModel {
  return {
    fieldLabel: 'Prazo gerencial de cumprimento',
    nature: DEADLINE_NATURE,
    origin: deadlineOriginLine(kind),
    status: deadlineStatusLine(input),
    disclaimer: DEADLINE_DISCLAIMER,
    adjustmentNote: input.daysUntilDue === null || !input.dueAt
      ? 'Sem data-limite: o campo vazio significa ausência de prazo gerencial, não efeito processual.'
      : 'Ajuste manual da data altera só o controle gerencial; a contagem original segue dias corridos.',
  };
}

/** Compact tooltip/title for list and board cells. */
export function deadlineListHint(
  kind: DeadlineKind,
  input: DeadlineStatusInput,
): string {
  const parts = [
    'Prazo gerencial',
    'dias corridos',
    kind === 'standalone' ? 'origem: criação da tarefa' : 'origem: data inicial da expedição (criação)',
  ];
  if (input.daysUntilDue === null || !input.dueAt) {
    parts.push('situação: sem prazo');
  } else {
    const day = formatDeadlineDay(input.dueAt);
    if (day) parts.push(`data-limite: ${day}`);
    parts.push(dueLabel(input));
  }
  return parts.join(' · ');
}

export function deadlineKindFromExpedition(expeditionId: string | null | undefined): DeadlineKind {
  return expeditionId ? 'expedition' : 'standalone';
}
