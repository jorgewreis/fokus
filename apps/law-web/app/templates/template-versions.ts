import { templateCondition, templateQuestion, templateSteps, type LawTaskDeadlineRule, type LawExpeditionConditionInput, type LawTemplateQuestion, type LawTemplateQuestionInput } from '@fokus/contracts';

/** Regras de um modelo de expedição, espelhando o contrato da API (título até 500, prazo de 1 a 3650 dias). */
export const MAX_TEMPLATE_NAME = 160;
export const MAX_TEMPLATE_TASKS = 100;
export const MAX_TASK_TITLE = 500;
export const MAX_DUE_IN_DAYS = 3650;

export type TaskEntry = 'always' | 'optional' | 'conditional';
export const ENTRY_NAMES: Record<TaskEntry, string> = { always: 'Sempre', optional: 'Opcional', conditional: 'Depende' };
/** `question` é o índice (de 0) da pergunta do modelo; `option`, a opção dela (de 1); `join` liga a condição à anterior e falta na primeira. */
export type DraftCondition = { question: number; option: number; join?: 'and' | 'or' };
export const MAX_CONDITIONS = 6;
export type DraftTask = { title: string; dueInDays: number; taskModelId?: string; deadlineRule?: LawTaskDeadlineRule; entry?: TaskEntry; conditions?: readonly DraftCondition[]; startsWithPrevious?: boolean };
export const MAX_QUESTIONS = 20;
export const MAX_QUESTION_TEXT = 200;
export const MAX_OPTIONS = 10;
export const MAX_OPTION_TEXT = 80;

export type TaskChange =
  | { kind: 'added'; title: string; to: number }
  | { kind: 'removed'; title: string; from: number }
  | { kind: 'changed'; title: string; from: number; to: number }
  | { kind: 'unchanged'; title: string; to: number };

/** Como os dias são contados. Sem regra, ou com a de sempre, dias corridos. */
export const countingLabel = (rule?: LawTaskDeadlineRule): string => (rule === 'CPC_219' ? 'dias úteis' : rule === 'COMPETENCE' ? 'dias contados pela competência do processo' : 'dias corridos');

/** "3 dias úteis", "3 dias corridos" ou "3 dias, pela competência do processo", conforme o modelo de tarefa; sem modelo, só "3 dias". */
export function daysLabel(days: number, rule?: LawTaskDeadlineRule): string {
  const one = days === 1;
  if (rule === 'COMPETENCE') return `${days} ${one ? 'dia' : 'dias'}, pela competência do processo`;
  const kind = rule === 'CPC_219' ? (one ? ' útil' : ' úteis') : rule ? (one ? ' corrido' : ' corridos') : '';
  return `${days} ${one ? 'dia' : 'dias'}${kind}`;
}

/** Mensagem do primeiro problema encontrado no rascunho, ou null quando ele pode ser publicado. */
export function validateDraft(name: string, tasks: readonly DraftTask[], questions: readonly LawTemplateQuestionInput[] = []): string | null {
  const trimmedName = name.trim();
  if (!trimmedName) return 'Dê um nome ao modelo.';
  if (trimmedName.length > MAX_TEMPLATE_NAME) return `O nome pode ter até ${MAX_TEMPLATE_NAME} caracteres.`;
  if (tasks.length === 0) return 'Inclua pelo menos uma tarefa.';
  if (tasks.length > MAX_TEMPLATE_TASKS) return `Um modelo pode ter até ${MAX_TEMPLATE_TASKS} tarefas.`;
  for (const [index, task] of tasks.entries()) {
    const title = task.title.trim();
    if (!title) return `Escolha a tarefa ${index + 1} ou remova-a.`;
    if (title.length > MAX_TASK_TITLE) return `O título da tarefa ${index + 1} pode ter até ${MAX_TASK_TITLE} caracteres.`;
    if (!Number.isInteger(task.dueInDays) || task.dueInDays < 1 || task.dueInDays > MAX_DUE_IN_DAYS) {
      return `O prazo da tarefa ${index + 1} deve ser de 1 a ${MAX_DUE_IN_DAYS} dias.`;
    }
  }
  const texts = new Set<string>();
  for (const [index, question] of questions.map(templateQuestion).entries()) {
    const text = question.text.trim();
    if (!text) return `Escreva a pergunta ${index + 1} ou remova-a.`;
    if (text.length > MAX_QUESTION_TEXT) return `A pergunta ${index + 1} pode ter até ${MAX_QUESTION_TEXT} caracteres.`;
    if (texts.has(text.toLowerCase())) return `Há duas perguntas iguais: "${text}".`;
    texts.add(text.toLowerCase());
    const options = question.options.map((option) => option.trim());
    if (options.length < 2) return `A pergunta ${index + 1} precisa de pelo menos duas opções.`;
    if (options.some((option) => !option)) return `Escreva todas as opções da pergunta ${index + 1} ou remova a que está vazia.`;
    if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) return `A pergunta ${index + 1} tem duas opções iguais.`;
  }
  for (const [index, task] of tasks.entries()) {
    if (task.entry !== 'conditional') continue;
    const conditions = task.conditions ?? [];
    if (conditions.length < 1 || conditions.length > MAX_CONDITIONS
      || conditions.some((condition) => condition.question < 0 || condition.question >= questions.length
        || condition.option < 1 || condition.option > templateQuestion(questions[condition.question]!).options.length)) {
      return `Escolha a pergunta e a resposta de que a tarefa ${index + 1} depende.`;
    }
    if (conditions.some((condition, position) => position > 0 && condition.join !== 'and' && condition.join !== 'or')) {
      return `Escolha "e" ou "ou" entre as condições da tarefa ${index + 1}.`;
    }
  }
  if (!tasks.some((task) => (task.entry ?? 'always') === 'always')) return 'Ao menos uma tarefa deve entrar sempre.';
  return null;
}

/** Cópia editável das tarefas de uma versão publicada; a versão original não é alterada. */
export function draftFromVersion(tasks: readonly { title: string; dueInDays: number; taskModelId?: string; deadlineRule?: LawTaskDeadlineRule; entry?: TaskEntry; question?: number;
  conditions?: readonly LawExpeditionConditionInput[]; startsWithPrevious?: boolean }[]): DraftTask[] {
  // A API conta as perguntas a partir de 1; o rascunho, a partir de 0. Versões antigas têm só a pergunta única, com resposta sim.
  return tasks.map((task) => {
    const conditions = task.conditions ?? (task.question !== undefined ? [{ question: task.question, option: 1 }] : []);
    return {
      title: task.title, dueInDays: task.dueInDays, entry: task.entry ?? 'always',
      ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}), ...(task.deadlineRule ? { deadlineRule: task.deadlineRule } : {}),
      ...(task.startsWithPrevious ? { startsWithPrevious: true } : {}),
      ...(task.entry === 'conditional' && conditions.length
        ? { conditions: conditions.map(templateCondition).map((condition, index) => ({ question: condition.question - 1, option: condition.option, ...(index > 0 ? { join: condition.join ?? 'and' } : {}) })) }
        : {}),
    };
  });
}

/** Corpo da API para as tarefas do rascunho. */
export function tasksPayload(tasks: readonly DraftTask[]) {
  return tasks.map((task, position) => ({
    title: task.title.trim(), dueInDays: task.dueInDays, ...(task.taskModelId ? { taskModelId: task.taskModelId } : {}),
    ...(position > 0 && task.startsWithPrevious ? { startsWithPrevious: true } : {}),
    ...(task.entry && task.entry !== 'always' ? { entry: task.entry } : {}),
    ...(task.entry === 'conditional' && task.conditions?.length
      ? { conditions: task.conditions.map((condition, index) => ({ question: condition.question + 1, option: condition.option, ...(index > 0 ? { join: condition.join ?? 'and' } : {}) })) }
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

/** As tarefas agrupadas por passo: as do mesmo grupo são feitas ao mesmo tempo. */
export function stepsOf<Task extends { startsWithPrevious?: boolean }>(tasks: readonly Task[]): { step: number; tasks: { task: Task; index: number }[] }[] {
  const groups = new Map<number, { task: Task; index: number }[]>();
  templateSteps(tasks).forEach((step, index) => { groups.set(step, [...(groups.get(step) ?? []), { task: tasks[index]!, index }]); });
  return [...groups].map(([step, own]) => ({ step, tasks: own }));
}

/** Quando a tarefa entra, em frase. As perguntas das condições contam de 1, como na API. */
export function entryText(task: { entry?: TaskEntry; question?: number; conditions?: readonly LawExpeditionConditionInput[] }, questions: readonly LawTemplateQuestion[]): string {
  if ((task.entry ?? 'always') === 'always') return 'Sempre';
  if (task.entry === 'optional') return 'Se quem cria marcar';
  const conditions = (task.conditions ?? (task.question ? [{ question: task.question, option: 1 }] : [])).map(templateCondition);
  let text = '';
  conditions.forEach((item, index) => {
    const question = questions[item.question - 1];
    const option = `“${question?.options[item.option - 1] || 'opção removida'}”`;
    const link = index === 0 ? 'Se ' : item.join === 'or' ? ' ou ' : ' e ';
    // "ou" com a mesma pergunta só acrescenta a opção, sem repetir a pergunta.
    text += index > 0 && item.join === 'or' && conditions[index - 1]!.question === item.question ? `${link}${option}` : `${link}“${question?.text || 'pergunta removida'}” for ${option}`;
  });
  return text;
}

/** Tira a pergunta `index`: a condição que a usava some, a seguinte vira a primeira, sem ligação, e as demais recuam um lugar. */
export const withoutQuestion = (tasks: readonly DraftTask[], index: number): DraftTask[] => mapConditions(tasks, (condition) =>
  (condition.question === index ? null : { ...condition, question: condition.question > index ? condition.question - 1 : condition.question }));

/** Tira a opção `option` (de 1) da pergunta: a condição que a esperava some, e as opções seguintes recuam um lugar. */
export const withoutOption = (tasks: readonly DraftTask[], question: number, option: number): DraftTask[] => mapConditions(tasks, (condition) =>
  (condition.question !== question ? condition : condition.option === option ? null : { ...condition, option: condition.option > option ? condition.option - 1 : condition.option }));

function mapConditions(tasks: readonly DraftTask[], change: (condition: DraftCondition) => DraftCondition | null): DraftTask[] {
  return tasks.map((task) => (task.conditions ? { ...task, conditions: firstUnjoined(task.conditions.map(change).filter((item): item is DraftCondition => item !== null)) } : task));
}
/** A primeira condição não tem a que se ligar. */
export const firstUnjoined = (conditions: readonly DraftCondition[]): DraftCondition[] => conditions.map((condition, index) => (index === 0
  ? { question: condition.question, option: condition.option } : { ...condition, join: condition.join ?? 'and' }));

/** Troca a tarefa de lugar. A primeira nunca começa junto com outra. */
export function movedTask(tasks: readonly DraftTask[], index: number, delta: number): DraftTask[] {
  const target = index + delta;
  if (target < 0 || target >= tasks.length) return [...tasks];
  const next = [...tasks];
  [next[index], next[target]] = [{ ...next[target]!, startsWithPrevious: next[index]!.startsWithPrevious }, { ...next[index]!, startsWithPrevious: next[target]!.startsWithPrevious }];
  return withFirstAlone(next);
}
export const withFirstAlone = (tasks: readonly DraftTask[]): DraftTask[] => tasks.map((task, index) => (index === 0 && task.startsWithPrevious ? { ...task, startsWithPrevious: false } : task));
