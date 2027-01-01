import type { LawTaskDeadlineRule } from '@fokus/contracts';
import type { TaskModel } from './task-models.js';

const same = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** Modelo de tarefa em uso: o apontado pelo identificador ou, na tarefa anterior à migração 089, o ativo de mesmo nome. */
export function modelOfTemplateTask(models: readonly TaskModel[], task: { title: string; taskModelId?: string }): TaskModel | undefined {
  const model = task.taskModelId ? models.find((item) => item.id === task.taskModelId) : models.find((item) => item.status === 'active' && same(item.name, task.title));
  return model?.status === 'active' ? model : undefined;
}

/**
 * A tarefa do modelo de expedição com o nome, o prazo e a contagem que o modelo de tarefa tem agora. O modelo de expedição
 * guarda uma cópia do dia em que foi publicado; quem manda é o modelo de tarefa. Sem modelo em uso, vale a cópia.
 */
export function withCurrentModel<Task extends { title: string; dueInDays: number; taskModelId?: string }>(
  models: readonly TaskModel[], task: Task): Task & { deadlineRule?: LawTaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean } {
  const model = modelOfTemplateTask(models, task);
  const current = model?.versions.find((version) => version.number === model.currentVersion);
  return model && current ? { ...task, taskModelId: model.id, title: model.name, dueInDays: current.maximumDays, deadlineRule: current.deadlineRule, ...(current.defenseTerm ? { defenseTerm: true } : {}), ...(current.publicTerm ? { publicTerm: true } : {}) } : task;
}
