import type { LawDeadlineRule } from '@fokus/contracts';

/** Regras de um modelo de expedição, espelhando o contrato da API (título até 500, prazo de 1 a 3650 dias). */
export const MAX_TEMPLATE_NAME = 160;
export const MAX_TEMPLATE_TASKS = 100;
export const MAX_TASK_TITLE = 500;
export const MAX_DUE_IN_DAYS = 3650;

export type TaskEntry = 'always' | 'optional' | 'conditional';
export const ENTRY_NAMES: Record<TaskEntry, string> = { always: 'Sempre', optional: 'Opcional (quem cria marca)', conditional: 'Condicional' };
/** `question` é o índice (de 0) da pergunta do modelo; `join` liga a condição à anterior e falta na primeira. */
export type DraftCondition = { question: number; answer: 'yes' | 'no'; join?: 'and' | 'or' };
export const MAX_CONDITIONS = 6;
export type DraftTask = { title: string; dueInDays: number; taskModelId?: string; deadlineRule?: LawDeadlineRule; entry?: TaskEntry; conditions?: readonly DraftCondition[] };
export const MAX_QUESTIONS = 20;
export const MAX_QUESTION_TEXT = 200;

export type TaskChange =
  | { kind: 'added'; title: string; to: number }
  | { kind: 'removed'; title: string; from: number }
  | { kind: 'changed'; title: string; from: number; to: number }
  | { kind: 'unchanged'; title: string; to: number };

/** "3 dias úteis" ou "3 dias corridos", pela contagem do modelo de tarefa; sem modelo, só "3 dias". */
export function daysLabel(days: number, rule?: LawDeadlineRule): string {
  const one = days === 1;
  const kind = rule === 'CPC_219' ? (one ? ' útil' : ' úteis') : rule ? (one ? ' corrido' : ' corridos') : '';
  return `${days} ${one ? 'dia' : 'dias'}${kind}`;
}

/** Mensagem do primeiro problema encontrado no rascunho, ou null quando ele pode ser publicado. */
export function validateDraft(name: string, tasks: readonly DraftTask[], questions: readonly string[] = []): string | null {
  const trimmedName = name.trim();
  if (!trimmedName) return 'Dê um nome ao modelo.';
  if (trimmedName.length > MAX_TEMPLATE_NAME) return `O nome pode ter até ${MAX_TEMPLATE_NAME} caracteres.`;
  if (tasks.length === 0) return 'Inclua pelo menos uma tarefa.';
  if (tasks.length > MAX_TEMPLATE_TASKS) return `Um modelo pode ter até ${MAX_TEMPLATE_TASKS} tarefas.`;
  for (const [index, task] of tasks.entries()) {
    const title = task.title.trim();
    if (!title) return `Dê um título à tarefa ${index + 1}.`;
    if (title.length > MAX_TASK_TITLE) return `O título da tarefa ${index + 1} pode ter até ${MAX_TASK_TITLE} caracteres.`;
    if (!Number.isInteger(task.dueInDays) || task.dueInDays < 1 || task.dueInDays > MAX_DUE_IN_DAYS) {
      return `O prazo da tarefa ${index + 1} deve ser de 1 a ${MAX_DUE_IN_DAYS} dias.`;
    }
  }
  const texts = new Set<string>();
  for (const [index, question] of questions.entries()) {
    const text = question.trim();
    if (!text) return `Escreva a pergunta ${index + 1} ou remova-a.`;
    if (text.length > MAX_QUESTION_TEXT) return `A pergunta ${index + 1} pode ter até ${MAX_QUESTION_TEXT} caracteres.`;
    if (texts.has(text.toLowerCase())) return `Há duas perguntas iguais: "${text}".`;
    texts.add(text.toLowerCase());
  }
  for (const [index, task] of tasks.entries()) {
    if (task.entry !== 'conditional') continue;
    const conditions = task.conditions ?? [];
    if (conditions.length < 1 || conditions.length > MAX_CONDITIONS
      || conditions.some((condition) => condition.question < 0 || condition.question >= questions.length)) {
      return `Escolha a pergunta da tarefa condicional ${index + 1}.`;
    }
    if (conditions.some((condition, position) => position > 0 && condition.join !== 'and' && condition.join !== 'or')) {
      return `Escolha "e" ou "ou" entre as condições da tarefa ${index + 1}.`;
    }
  }
  if (!tasks.some((task) => (task.entry ?? 'always') === 'always')) return 'Ao menos uma tarefa deve entrar sempre.';
  return null;
}

/** Cópia editável das tarefas de uma versão publicada; a versão original não é alterada. */
export function draftFromVersion(tasks: readonly { title: string; dueInDays: number; taskModelId?: string; deadlineRule?: LawDeadlineRule; entry?: TaskEntry; question?: number;
  conditions?: readonly { question: number; answer: 'yes' | 'no'; join?: 'and' | 'or' }[] }[]): DraftTask[] {
  // A API conta as perguntas a partir de 1; o rascunho, a partir de 0. Versões antigas têm só a pergunta única, com resposta sim.
  return tasks.map((task) => {
    const conditions = task.conditions ?? (task.question !== undefined ? [{ question: task.question, answer: 'yes' as const }] : []);
    return {
      title: task.title, dueInDays: task.dueInDays, entry: task.entry ?? 'always',
      ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}), ...(task.deadlineRule ? { deadlineRule: task.deadlineRule } : {}),
      ...(task.entry === 'conditional' && conditions.length
        ? { conditions: conditions.map((condition, index) => ({ question: condition.question - 1, answer: condition.answer, ...(index > 0 ? { join: condition.join ?? 'and' } : {}) })) }
        : {}),
    };
  });
}

/** Corpo da API para as tarefas do rascunho. */
export function tasksPayload(tasks: readonly DraftTask[]) {
  return tasks.map((task) => ({
    title: task.title.trim(), dueInDays: task.dueInDays, ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}),
    ...(task.entry && task.entry !== 'always' ? { entry: task.entry } : {}),
    ...(task.entry === 'conditional' && task.conditions?.length
      ? { conditions: task.conditions.map((condition, index) => ({ question: condition.question + 1, answer: condition.answer, ...(index > 0 ? { join: condition.join ?? 'and' } : {}) })) }
      : {}),
  }));
}

/**
 * Compara duas versões pelo título das tarefas. Títulos repetidos são pareados pela ordem em que aparecem,
 * de modo que a segunda ocorrência de "Intimar" em uma versão corresponda à segunda na outra.
 */
export function compareVersions(before: readonly DraftTask[], after: readonly DraftTask[]): TaskChange[] {
  const keyed = (tasks: readonly DraftTask[]) => {
    const seen = new Map<string, number>();
    return tasks.map((task) => {
      const title = task.title.trim();
      const occurrence = (seen.get(title) ?? 0) + 1;
      seen.set(title, occurrence);
      return { key: `${title}\u0000${occurrence}`, title, dueInDays: task.dueInDays };
    });
  };
  const previous = keyed(before);
  const next = keyed(after);
  const previousByKey = new Map(previous.map((task) => [task.key, task]));
  const nextKeys = new Set(next.map((task) => task.key));
  const changes: TaskChange[] = next.map((task) => {
    const old = previousByKey.get(task.key);
    if (!old) return { kind: 'added', title: task.title, to: task.dueInDays };
    if (old.dueInDays !== task.dueInDays) return { kind: 'changed', title: task.title, from: old.dueInDays, to: task.dueInDays };
    return { kind: 'unchanged', title: task.title, to: task.dueInDays };
  });
  for (const task of previous) {
    if (!nextKeys.has(task.key)) changes.push({ kind: 'removed', title: task.title, from: task.dueInDays });
  }
  return changes;
}

export function summarizeChanges(changes: readonly TaskChange[]): { added: number; removed: number; changed: number } {
  return {
    added: changes.filter((change) => change.kind === 'added').length,
    removed: changes.filter((change) => change.kind === 'removed').length,
    changed: changes.filter((change) => change.kind === 'changed').length,
  };
}
