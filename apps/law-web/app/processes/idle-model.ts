import { LAW_IDLE_PAUSE_LABELS, LAW_IDLE_PAUSES, type LawIdleListFilter, type LawIdleLevel, type LawIdlePause, type LawProcessIdle } from '@fokus/contracts';
import { formatCivilDay } from '../../lib/dates';
import type { DoubleTagTone } from './double-tag';

const TONES: Record<LawIdleLevel, DoubleTagTone> = { attention: 'warn', near: 'warn', over: 'late', official: 'critical' };
const PAUSES = { suspended: 'suspenso', archived: 'arquivado', appeal: 'em recurso' } as const;
const days = (count: number) => (count === 1 ? '1 dia' : `${count} dias`);

/** Quantos dias antes do próximo limite a etiqueta passa a dizer quanto falta. */
const COUNTDOWN_DAYS = 10;

/**
 * A etiqueta do processo parado; nula quando ele está dentro do prazo, pausado ou sem informação. O limite que já passou não é dito, porque
 * o número de dias já o mostra (Jorge, 31/12/2026): a segunda parte só aparece quando o próximo limite está perto, com o que falta.
 */
export function idleTag(idle: LawProcessIdle | null | undefined): { tone: DoubleTagTone; count: string; fact: string; mark: string | null } | null {
  if (!idle?.level || idle.days === null) return null;
  const left = idle.next == null ? null : idle.next - idle.days;
  const mark = left === null || left > COUNTDOWN_DAYS ? null : left <= 0 ? `hoje chega a ${idle.next}` : `${left === 1 ? 'falta 1' : `faltam ${left}`} para ${idle.next}`;
  return { tone: TONES[idle.level], count: days(idle.days), fact: `Parado há ${days(idle.days)}`, mark };
}

/** Texto curto para quem não recebe a etiqueta. Falta de informação é dita com todas as letras. */
export function idleText(idle: LawProcessIdle): string {
  if (idle.state === 'unknown') return 'Sem informação';
  if (idle.state === 'paused') return `Pausado: ${idle.pause ? PAUSES[idle.pause] : 'suspenso'}`;
  return idle.days === 0 ? 'Hoje' : `Há ${days(idle.days ?? 0)}`;
}

/** De onde saiu a contagem, para quem quer conferir. */
export function idleOrigin(idle: LawProcessIdle): string {
  if (!idle.since) return 'Não há andamento do DataJud nem ato registrado pela unidade. Registre a data do último despacho, decisão ou sentença.';
  const since = formatCivilDay(idle.since);
  if (idle.basis === 'first_movement') return `Nenhum despacho, decisão ou sentença nos andamentos do DataJud. Contado do andamento mais antigo, de ${since}.`;
  return `${idle.act} em ${since}, ${idle.basis === 'manual' ? 'registrado pela unidade' : 'pelo DataJud'}.`;
}

/** O segundo relógio: qualquer andamento. Nulo sem andamento do DataJud ou quando ele é o próprio ato do juiz. */
export function movementText(idle: LawProcessIdle): string | null {
  if (!idle.movementOn || idle.movementDays == null || idle.movementOn === idle.since) return null;
  return `Último andamento em ${formatCivilDay(idle.movementOn)}, ${idle.movementDays === 0 ? 'hoje' : `há ${days(idle.movementDays)}`}.`;
}

/**
 * A expedição em espera do processo parado (Jorge, 31/12/2026): `short` vai sob a etiqueta da lista, que só a mostra quando
 * há; `full`, na ficha, com o nome dela. Nulo quando o processo não está em alerta ou o perfil não lê expedições.
 */
export function waitingText(idle: LawProcessIdle | null | undefined): { short: string; full: string; none: boolean } | null {
  if (!idle?.level || idle.expedition === undefined) return null;
  if (idle.expedition === null) return { short: 'Sem expedição em espera', full: 'Nenhuma expedição em espera neste processo.', none: true };
  const { title, since, days: waited, overdue, others } = idle.expedition;
  return {
    short: `Expedição em espera ${waited === 0 ? 'desde hoje' : `há ${days(waited)}`}`, none: false,
    full: `Expedição em espera: ${title}, aberta em ${formatCivilDay(since)}${overdue ? ', com prazo vencido' : ''}${others === 0 ? '' : others === 1 ? ', e mais 1' : `, e mais ${others}`}.`,
  };
}

/** Os pausados pelo motivo, em uma frase curta. */
export function pauseBreakdown(pauses: Record<LawIdlePause, number> | undefined): string {
  if (!pauses) return 'suspensos, arquivados ou em recurso';
  return LAW_IDLE_PAUSES.map((pause) => `${LAW_IDLE_PAUSE_LABELS[pause].toLowerCase()}: ${pauses[pause]}`).join('; ');
}

/** Nome de cada filtro, com os prazos em uso na unidade. */
export function idleFilterLabels(limits: { idle_attention: number; idle_over: number; idle_official: number } | undefined): Record<LawIdleListFilter, string> {
  const more = (value: number | undefined, fallback: string) => (value === undefined ? fallback : `Mais de ${value} dias`);
  return {
    attention: more(limits?.idle_attention, 'Acima do primeiro alerta'),
    near: limits ? `Perto de ${limits.idle_over} dias` : 'Perto do limite',
    over: more(limits?.idle_over, 'Acima do limite'),
    official: more(limits?.idle_official, 'Acima do prazo do CNJ'),
    paused: 'Pausados',
    unknown: 'Sem informação',
    forgotten: 'Sem expedição em espera',
  };
}
