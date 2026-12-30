import { evaluateTemplateConditions, templateAnswer, templateCondition, templateSteps, type LawAllocationCreationMode, type LawExpedition, type LawExpeditionConditionInput, type LawExpeditionTemplate, type LawTemplateAnswer,
  type LawTemplateQuestion, YES_NO_OPTIONS } from '@fokus/contracts';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { concreteRule, type DeadlineRule } from './deadline-engine.js';

/**
 * Sequência da expedição (Jorge, 23/12/2026): a tarefa é a etapa. Só o primeiro passo nasce com a expedição; os outros ficam no plano
 * e são liberados quando o passo anterior termina, com o prazo contado da liberação. Expedição sem plano é anterior à sequência.
 */
type Database = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
export type ExpeditionScope = readonly [organizationId: string, unitId: string, spaceId: string, expeditionId: string];
type TemplateVersion = LawExpeditionTemplate['versions'][number];
/** Tarefa do modelo com a contagem já resolvida para o processo: o plano e a tarefa guardam sempre a regra concreta. */
export type ResolvedTask = Omit<TemplateVersion['tasks'][number], 'deadlineRule'> & { deadlineRule?: DeadlineRule };
export type PlannedTask = ResolvedTask & { step: number; allocation?: LawAllocationCreationMode };
export interface PlanRow { position: number; step: number; title: string; dueInDays: number; deadlineRule: DeadlineRule | null; taskModelId: string | null;
  /** Como quem criou a expedição pediu que a tarefa fosse distribuída; nulo segue o modelo. */
  allocation: LawAllocationCreationMode | null; taskId: string | null }

/** Condições de uma tarefa condicional: as informadas ou, nas versões antigas, a pergunta única com resposta sim. */
export const conditionsOf = (task: { question?: number; conditions?: readonly LawExpeditionConditionInput[] }) =>
  (task.conditions ?? (task.question !== undefined ? [{ question: task.question, option: 1 }] : [])).map(templateCondition);

/** As respostas pela opção escolhida; uma opção que a pergunta não tem é recusada. */
export function chosenOptions(questions: readonly LawTemplateQuestion[], answers: readonly LawTemplateAnswer[] | undefined): number[] {
  if (!answers) return [];
  if (answers.length !== questions.length) throw new TypeError('Answer every template question.');
  return answers.map((answer, index) => {
    const option = templateAnswer(answer);
    if (!Number.isInteger(option) || option < 1 || option > questions[index]!.options.length) throw new TypeError('Unknown answer to a template question.');
    return option;
  });
}

/** As tarefas da versão com a contagem do processo no lugar de `COMPETENCE`. */
export const resolvedTasks = (tasks: TemplateVersion['tasks'], ofProcess: DeadlineRule): ResolvedTask[] =>
  tasks.map(({ deadlineRule, ...task }) => ({ ...task, ...(deadlineRule ? { deadlineRule: concreteRule(deadlineRule, ofProcess) } : {}) }));

/** As tarefas que entram, com o passo de cada uma no modelo. O passo não é renumerado quando uma tarefa fica de fora. */
export function plannedTasks(tasks: readonly ResolvedTask[], answers: readonly (number | null)[], included: ReadonlySet<number>): PlannedTask[] {
  const steps = templateSteps(tasks);
  return tasks.map((task, index) => ({ ...task, step: steps[index]! })).filter((task) => {
    const entry = task.entry ?? 'always';
    return entry === 'always' || (entry === 'optional' ? included.has(task.position) : evaluateTemplateConditions(conditionsOf(task), answers) === true);
  });
}

/** Passo a partir do qual a resposta de cada pergunta não muda mais: o da primeira tarefa que depende dela. */
export function lockingStep(tasks: readonly { startsWithPrevious?: boolean; question?: number; conditions?: readonly LawExpeditionConditionInput[] }[], question: number): number {
  const steps = templateSteps(tasks);
  return Math.min(Infinity, ...tasks.flatMap((task, index) => (conditionsOf(task).some((condition) => condition.question === question) ? [steps[index]!] : [])));
}

/** Quem vai mudar o plano já travou a expedição. Travar também as linhas daqui prenderia as vizinhas, de outras expedições, e causaria impasse. */
export async function readPlan(db: Database, scope: ExpeditionScope): Promise<PlanRow[]> {
  const [rows] = await db.execute<Array<RowDataPacket & PlanRow>>(`SELECT position, step, title, due_in_days AS dueInDays, deadline_rule AS deadlineRule,
      task_model_id AS taskModelId, allocation_mode AS allocation, task_id AS taskId FROM law_expedition_plan_tasks
    WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ? ORDER BY step, position`, [...scope]);
  return rows.map((row) => ({ position: Number(row.position), step: Number(row.step), title: row.title, dueInDays: Number(row.dueInDays),
    deadlineRule: row.deadlineRule, taskModelId: row.taskModelId, allocation: row.allocation, taskId: row.taskId }));
}

export const currentStep = (plan: readonly PlanRow[]): number => Math.max(0, ...plan.filter((row) => row.taskId).map((row) => row.step));

export async function insertPlan(db: Database, scope: ExpeditionScope, tasks: readonly PlannedTask[], taskIds: ReadonlyMap<number, string> = new Map()): Promise<void> {
  for (const task of tasks) {
    await db.execute(`INSERT INTO law_expedition_plan_tasks (organization_id, unit_id, space_id, expedition_id, position, step, title, due_in_days, deadline_rule,
      task_model_id, allocation_mode, task_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, task.position, task.step, task.title, task.dueInDays, task.deadlineRule ?? null,
      task.taskModelId ?? null, task.allocation ?? null, taskIds.get(task.position) ?? null]);
  }
}

export async function saveAnswers(db: Database, scope: ExpeditionScope, answers: readonly (number | null)[]): Promise<void> {
  for (const [index, option] of answers.entries()) {
    if (option !== null) await db.execute(`INSERT INTO law_expedition_answers (organization_id, unit_id, space_id, expedition_id, question_position, option_position)
      VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE option_position = VALUES(option_position)`, [...scope, index + 1, option]);
  }
}

export async function readAnswers(db: Database, scope: ExpeditionScope, questions: number): Promise<(number | null)[]> {
  const [rows] = await db.execute<Array<RowDataPacket & { question: number; option: number }>>(`SELECT question_position AS question, option_position AS \`option\`
    FROM law_expedition_answers WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND expedition_id = ?`, [...scope]);
  const byQuestion = new Map(rows.map((row) => [Number(row.question), Number(row.option)]));
  return Array.from({ length: questions }, (_, index) => byQuestion.get(index + 1) ?? null);
}

/** Perguntas de uma versão, com as opções; sem opções gravadas, é de sim ou não. */
export async function readQuestions(db: Database, [organizationId, unitId, spaceId]: readonly string[], templateId: string, version: number): Promise<LawTemplateQuestion[]> {
  const key = [organizationId!, unitId!, spaceId!, templateId, version];
  const [rows] = await db.execute<Array<RowDataPacket & { position: number; text: string; label: string | null }>>(`SELECT q.position, q.question_text AS text, o.label
    FROM law_expedition_template_version_questions AS q
    LEFT JOIN law_expedition_template_question_options AS o ON o.organization_id = q.organization_id AND o.unit_id = q.unit_id AND o.space_id = q.space_id
      AND o.template_id = q.template_id AND o.version_number = q.version_number AND o.question_position = q.position
    WHERE q.organization_id = ? AND q.unit_id = ? AND q.space_id = ? AND q.template_id = ? AND q.version_number = ? ORDER BY q.position, o.position`, key);
  const questions: Array<{ text: string; options: string[] }> = [];
  for (const row of rows) {
    const question = (questions[Number(row.position) - 1] ??= { text: row.text, options: [] });
    if (row.label !== null) question.options.push(row.label);
  }
  return questions.map(({ text, options }) => ({ text, options: options.length ? options : [...YES_NO_OPTIONS] }));
}

/** O que falta na sequência e as respostas, para a tela da expedição. Expedição sem plano não traz nada. */
export async function readSequence(db: Database, scope: ExpeditionScope, template: { id: string | null; version: number | null }): Promise<Pick<LawExpedition, 'upcoming' | 'questions'>> {
  const plan = await readPlan(db, scope);
  if (!plan.length || !template.id || !template.version) return {};
  const upcoming = plan.filter((row) => !row.taskId).map(({ position, step, title, dueInDays, deadlineRule }) => ({ position, step, title, dueInDays, deadlineRule }));
  const questions = await readQuestions(db, scope, template.id, template.version);
  if (!questions.length) return { upcoming, questions: [] };
  const [tasks] = await db.execute<Array<RowDataPacket & { position: number; startsWithPrevious: number; question: number | null }>>(`SELECT position, starts_with_previous AS startsWithPrevious, question_position AS question
    FROM law_expedition_template_version_tasks WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? AND version_number = ? ORDER BY position`,
  [scope[0], scope[1], scope[2], template.id, template.version]);
  const [conditions] = await db.execute<Array<RowDataPacket & { task: number; question: number }>>(`SELECT task_position AS task, question_position AS question
    FROM law_expedition_template_task_conditions WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND template_id = ? AND version_number = ?`,
  [scope[0], scope[1], scope[2], template.id, template.version]);
  // Versão publicada antes das condições múltiplas tem só a pergunta única, na própria tarefa.
  const shape = tasks.map((task) => {
    const own = conditions.filter((row) => Number(row.task) === Number(task.position)).map((row) => ({ question: Number(row.question), option: 1 }));
    return { startsWithPrevious: Boolean(task.startsWithPrevious), ...(own.length ? { conditions: own } : task.question === null ? {} : { question: Number(task.question) }) };
  });
  const answers = await readAnswers(db, scope, questions.length);
  const reached = currentStep(plan);
  return { upcoming, questions: questions.map((question, index) => ({ ...question, position: index + 1, answer: answers[index]!, changeable: lockingStep(shape, index + 1) > reached })) };
}
