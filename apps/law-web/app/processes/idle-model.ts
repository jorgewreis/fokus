import { LAW_IDLE_PAUSE_LABELS, LAW_IDLE_PAUSES, type LawIdleFilter, type LawIdleLevel, type LawIdlePause, type LawProcessIdle } from '@fokus/contracts';
import { formatCivilDay } from '../../lib/dates';
import type { DoubleTagTone } from './double-tag';

const TONES: Record<LawIdleLevel, DoubleTagTone> = { attention: 'warn', near: 'warn', over: 'late', official: 'critical' };
const PAUSES = { suspended: 'suspenso', archived: 'arquivado', appeal: 'em recurso' } as const;
const days = (count: number) => (count === 1 ? '1 dia' : `${count} dias`);

/** A etiqueta dupla do processo parado; nula quando ele está dentro do prazo, pausado ou sem informação. */
export function idleTag(idle: LawProcessIdle | null | undefined): { tone: DoubleTagTone; count: string; fact: string; mark: string } | null {
  if (!idle?.level || idle.days === null || idle.mark === null) return null;
  return { tone: TONES[idle.level], count: days(idle.days), fact: `Parado há ${days(idle.days)}`, mark: idle.level === 'near' ? `perto de ${idle.mark}` : `passou de ${idle.mark}` };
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

/** Os pausados pelo motivo, em uma frase curta. */
export function pauseBreakdown(pauses: Record<LawIdlePause, number> | undefined): string {
  if (!pauses) return 'suspensos, arquivados ou em recurso';
  return LAW_IDLE_PAUSES.map((pause) => `${LAW_IDLE_PAUSE_LABELS[pause].toLowerCase()}: ${pauses[pause]}`).join('; ');
}

/** Nome de cada filtro, com os prazos em uso na unidade. */
export function idleFilterLabels(limits: { idle_attention: number; idle_over: number; idle_official: number } | undefined): Record<LawIdleFilter, string> {
  const more = (value: number | undefined, fallback: string) => (value === undefined ? fallback : `Mais de ${value} dias`);
  return {
    attention: more(limits?.idle_attention, 'Acima do primeiro alerta'),
    near: limits ? `Perto de ${limits.idle_over} dias` : 'Perto do limite',
    over: more(limits?.idle_over, 'Acima do limite'),
    official: more(limits?.idle_official, 'Acima do prazo do CNJ'),
    paused: 'Pausados',
    unknown: 'Sem informação',
  };
}
