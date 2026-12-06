/** Regras de um modelo de expedição, espelhando o contrato da API (título até 500, prazo de 1 a 3650 dias). */
export const MAX_TEMPLATE_NAME = 160;
export const MAX_TEMPLATE_TASKS = 100;
export const MAX_TASK_TITLE = 500;
export const MAX_DUE_IN_DAYS = 3650;

export type DraftTask = { title: string; dueInDays: number };

export type TaskChange =
  | { kind: 'added'; title: string; to: number }
  | { kind: 'removed'; title: string; from: number }
  | { kind: 'changed'; title: string; from: number; to: number }
  | { kind: 'unchanged'; title: string; to: number };

/** Mensagem do primeiro problema encontrado no rascunho, ou null quando ele pode ser publicado. */
export function validateDraft(name: string, tasks: readonly DraftTask[]): string | null {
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
  return null;
}

/** Cópia editável das tarefas de uma versão publicada; a versão original não é alterada. */
export function draftFromVersion(tasks: readonly DraftTask[]): DraftTask[] {
  return tasks.map((task) => ({ title: task.title, dueInDays: task.dueInDays }));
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
