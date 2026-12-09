'use client';

import { useSyncExternalStore } from 'react';

export type RichStage = {
  id: string;
  name: string;
  order: number;
  /** O que a etapa faz, em linguagem operacional. */
  does: string;
};

export type RichTask = {
  id: string;
  title: string;
  dueInDays: number;
  stages: RichStage[];
};

export type RichExpeditionModel = {
  id: string;
  name: string;
  /** Ordem das tarefas compostas. */
  taskIds: string[];
  /** Liga o modelo sintético a um template da API, quando houver. */
  apiTemplateId: string | null;
};

type Catalog = {
  tasks: RichTask[];
  models: RichExpeditionModel[];
};

const id = () => `rich-${Math.random().toString(36).slice(2, 10)}`;

const seedTasks: RichTask[] = [
  {
    id: 'task-minutar',
    title: 'Minutar',
    dueInDays: 2,
    stages: [
      { id: 'st-min-1', name: 'Reunir autos', order: 1, does: 'Localiza peças e anotações necessárias à minuta.' },
      { id: 'st-min-2', name: 'Redigir', order: 2, does: 'Elabora o texto da determinação no modelo da unidade.' },
      { id: 'st-min-3', name: 'Conferir', order: 3, does: 'Revisa partes, prazos e endereçamento antes de seguir.' },
    ],
  },
  {
    id: 'task-expedir',
    title: 'Expedir',
    dueInDays: 5,
    stages: [
      { id: 'st-exp-1', name: 'Preparar expediente', order: 1, does: 'Organiza o expediente e os anexos para saída.' },
      { id: 'st-exp-2', name: 'Enviar', order: 2, does: 'Protocola ou encaminha o expediente ao destino.' },
      { id: 'st-exp-3', name: 'Registrar', order: 3, does: 'Registra a expedição no controle gerencial da unidade.' },
    ],
  },
];

const seedModels: RichExpeditionModel[] = [
  {
    id: 'model-sintetico',
    name: 'Modelo sintético',
    taskIds: ['task-minutar', 'task-expedir'],
    apiTemplateId: 'template',
  },
];

let catalog: Catalog = {
  tasks: seedTasks.map((task) => ({ ...task, stages: task.stages.map((stage) => ({ ...stage })) })),
  models: seedModels.map((model) => ({ ...model, taskIds: [...model.taskIds] })),
};

const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

export function getRichTemplateCatalog(): Catalog {
  return catalog;
}

export function subscribeRichTemplateCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetRichTemplateCatalog(): void {
  catalog = {
    tasks: seedTasks.map((task) => ({ ...task, stages: task.stages.map((stage) => ({ ...stage })) })),
    models: seedModels.map((model) => ({ ...model, taskIds: [...model.taskIds] })),
  };
  emit();
}

export function useRichTemplateCatalog(): Catalog {
  return useSyncExternalStore(subscribeRichTemplateCatalog, getRichTemplateCatalog, getRichTemplateCatalog);
}

export type CatalogResult = { ok: true } | { ok: false; error: string };

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');

export function addRichTask(input: { title: string; dueInDays: number; stages: { name: string; does: string }[] }): CatalogResult {
  const title = normalize(input.title);
  if (!title) return { ok: false, error: 'Informe o título da tarefa.' };
  if (!Number.isInteger(input.dueInDays) || input.dueInDays < 1 || input.dueInDays > 3650) {
    return { ok: false, error: 'O prazo deve ser um número inteiro de 1 a 3650 dias.' };
  }
  if (input.stages.length === 0) return { ok: false, error: 'Inclua pelo menos uma etapa.' };
  const stages: RichStage[] = [];
  for (const [index, stage] of input.stages.entries()) {
    const name = normalize(stage.name);
    const does = normalize(stage.does);
    if (!name) return { ok: false, error: `Informe o nome da etapa ${index + 1}.` };
    if (!does) return { ok: false, error: `Descreva o que a etapa ${index + 1} faz.` };
    stages.push({ id: id(), name, order: index + 1, does });
  }
  catalog = { ...catalog, tasks: [...catalog.tasks, { id: id(), title, dueInDays: input.dueInDays, stages }] };
  emit();
  return { ok: true };
}

export function removeRichTask(taskId: string): CatalogResult {
  if (catalog.models.some((model) => model.taskIds.includes(taskId))) {
    return { ok: false, error: 'Remova a tarefa dos modelos antes de excluí-la.' };
  }
  if (!catalog.tasks.some((task) => task.id === taskId)) return { ok: false, error: 'A tarefa não existe mais.' };
  catalog = { ...catalog, tasks: catalog.tasks.filter((task) => task.id !== taskId) };
  emit();
  return { ok: true };
}

export function addRichModel(input: { name: string; taskIds: string[] }): CatalogResult {
  const name = normalize(input.name);
  if (!name) return { ok: false, error: 'Informe o nome do modelo.' };
  if (input.taskIds.length === 0) return { ok: false, error: 'Escolha pelo menos uma tarefa.' };
  for (const taskId of input.taskIds) {
    if (!catalog.tasks.some((task) => task.id === taskId)) return { ok: false, error: 'Uma das tarefas escolhidas não existe mais.' };
  }
  catalog = {
    ...catalog,
    models: [...catalog.models, { id: id(), name, taskIds: [...input.taskIds], apiTemplateId: null }],
  };
  emit();
  return { ok: true };
}

export function removeRichModel(modelId: string): CatalogResult {
  if (!catalog.models.some((model) => model.id === modelId)) return { ok: false, error: 'O modelo não existe mais.' };
  catalog = { ...catalog, models: catalog.models.filter((model) => model.id !== modelId) };
  emit();
  return { ok: true };
}

export function moveRichModelTask(modelId: string, taskId: string, direction: -1 | 1): CatalogResult {
  const model = catalog.models.find((item) => item.id === modelId);
  if (!model) return { ok: false, error: 'O modelo não existe mais.' };
  const index = model.taskIds.indexOf(taskId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= model.taskIds.length) return { ok: false, error: 'Não é possível mover nesta direção.' };
  const taskIds = [...model.taskIds];
  [taskIds[index], taskIds[target]] = [taskIds[target]!, taskIds[index]!];
  catalog = {
    ...catalog,
    models: catalog.models.map((item) => (item.id === modelId ? { ...item, taskIds } : item)),
  };
  emit();
  return { ok: true };
}

export function tasksOfModel(model: RichExpeditionModel, tasks = catalog.tasks): RichTask[] {
  return model.taskIds
    .map((taskId) => tasks.find((task) => task.id === taskId))
    .filter((task): task is RichTask => Boolean(task));
}

export function findRichModelForApiTemplate(apiTemplateId: string): RichExpeditionModel | undefined {
  return catalog.models.find((model) => model.apiTemplateId === apiTemplateId);
}
