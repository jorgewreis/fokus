import type { LawExpeditionStep } from '@fokus/contracts';
import { shortTaskTitle } from './task-code-display';

/** Acima disto os traços ficam finos demais para contar: a barra vira contínua. */
const MAX_MARKS = 10;

export function stepLabel(step: LawExpeditionStep): string {
  return `Etapa ${step.position} de ${step.total}`;
}

/** O que está sendo feito agora na expedição, com quantas outras tarefas correm juntas. */
export function stepTasks(step: LawExpeditionStep): string {
  return `${shortTaskTitle(step.title)}${step.others > 0 ? ` e mais ${step.others}` : ''}`;
}

/** Um traço por etapa: as feitas, a atual e as que faltam. Nulo quando são tantas que cabe só a barra contínua. */
export function stepMarks(step: LawExpeditionStep): readonly ('done' | 'current' | 'next')[] | null {
  if (step.total > MAX_MARKS) return null;
  return Array.from({ length: step.total }, (_, index) => (index + 1 < step.position ? 'done' : index + 1 === step.position ? 'current' : 'next'));
}
