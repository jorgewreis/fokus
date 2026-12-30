import type { Pool, PoolConnection } from 'mysql2/promise';
import { LAW_DEADLINE_RULES, LAW_TASK_DEADLINE_RULES, type LawDeadlineRule, type LawTaskDeadlineRule } from '@fokus/contracts';
import type { UnitCalendar } from './agenda.js';
import { addCivilDays } from './unit-time-zone.js';
import { calendarDayOf, countDeadline, loadUnitCalendar, type UnitScope } from './unit-calendar.js';

/**
 * Motor de prazos (REI-841). Uma só contagem para a competência criminal e a cível, servida pela Agenda da unidade
 * (ADR-0004). O dia em que "o prazo corre" segue a política de suspensão de cada evento da Agenda; o fuso é o da unidade.
 *
 * - CPP_798: dias corridos a partir do início; o vencimento que cai em dia sem prazo passa ao próximo dia em que corre
 *   (CPP, art. 798, § 3º). O recesso registrado na Agenda suspende a contagem (art. 798-A); feriado, não. É a regra de sempre do sistema e o padrão.
 * - CPC_219: só os dias em que o prazo corre entram na conta (CPC, art. 219), sem o dia do começo (art. 224). O vencimento
 *   em dia de expediente reduzido passa ao próximo dia de expediente normal (art. 224, § 1º).
 *
 * Nos dois casos o vencimento mantém a hora do relógio da unidade do instante de início.
 */
export type DeadlineRule = LawDeadlineRule;
export const DEADLINE_RULES = LAW_DEADLINE_RULES;
export const DEFAULT_DEADLINE_RULE: DeadlineRule = 'CPP_798';
export const isDeadlineRule = (value: unknown): value is DeadlineRule => typeof value === 'string' && (LAW_DEADLINE_RULES as readonly string[]).includes(value);
/** O que o modelo de tarefa guarda: uma das regras do motor ou `COMPETENCE`, que o processo resolve na criação da tarefa. */
export type TaskDeadlineRule = LawTaskDeadlineRule;
export const isTaskDeadlineRule = (value: unknown): value is TaskDeadlineRule => typeof value === 'string' && (LAW_TASK_DEADLINE_RULES as readonly string[]).includes(value);
/** A regra concreta de uma tarefa, com a do processo já conhecida. */
export function concreteRule(rule: TaskDeadlineRule, ofProcess: DeadlineRule): DeadlineRule;
export function concreteRule(rule: TaskDeadlineRule | undefined, ofProcess: DeadlineRule): DeadlineRule | undefined;
export function concreteRule(rule: TaskDeadlineRule | undefined, ofProcess: DeadlineRule): DeadlineRule | undefined {
  return rule === 'COMPETENCE' ? ofProcess : rule;
}

/** Dias além do prazo em que se procura o vencimento: cobre um recesso de um ano inteiro. */
const LOOKAHEAD_DAYS = 400;

export { countDeadline };

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

/** Calendário da unidade que cobre a contagem inteira a partir de `start`. */
export async function deadlineCalendar(db: Queryable, scope: UnitScope, start: Date, days: number): Promise<UnitCalendar> {
  const from = addCivilDays(calendarDayOf(start), -1);
  // Dias úteis pedem mais folga: a cada semana há dois dias sem prazo, e um recesso pode somar um mês.
  return loadUnitCalendar(db, scope, from, addCivilDays(from, days * 2 + LOOKAHEAD_DAYS));
}

/** `count(start, n, rule)` com o calendário da unidade carregado na hora. */
export class DeadlineEngine {
  constructor(private readonly db: Queryable) {}

  /** `runsInRecess`: o processo corre no recesso (`processRunsInRecess`). */
  async count(scope: UnitScope, start: Date, days: number, rule: DeadlineRule = DEFAULT_DEADLINE_RULE, runsInRecess = false): Promise<Date> {
    const calendar = await deadlineCalendar(this.db, scope, start, days);
    return countDeadline(runsInRecess ? calendar.withoutRecess() : calendar, start, days, rule);
  }
}
