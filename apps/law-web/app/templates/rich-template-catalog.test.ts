import { afterEach, describe, expect, it } from 'vitest';
import {
  addRichModel,
  addRichTask,
  findRichModelForApiTemplate,
  getRichTemplateCatalog,
  moveRichModelTask,
  removeRichTask,
  resetRichTemplateCatalog,
  tasksOfModel,
} from './rich-template-catalog';

afterEach(() => {
  resetRichTemplateCatalog();
});

describe('rich template catalog', () => {
  it('seeds complete tasks with ordered stages and a composed model', () => {
    const catalog = getRichTemplateCatalog();
    expect(catalog.tasks).toHaveLength(2);
    expect(catalog.tasks[0]?.stages.map((stage) => stage.name)).toEqual(['Reunir autos', 'Redigir', 'Conferir']);
    const model = findRichModelForApiTemplate('template');
    expect(model?.name).toBe('Modelo sintético');
    expect(tasksOfModel(model!).map((task) => task.title)).toEqual(['Minutar', 'Expedir']);
  });

  it('creates a richer task with stages and composes a model by choosing and ordering them', () => {
    expect(addRichTask({
      title: 'Certificar',
      dueInDays: 3,
      stages: [
        { name: 'Coletar', does: 'Reúne comprovantes.' },
        { name: 'Assinar', does: 'Registra a certificação.' },
      ],
    })).toEqual({ ok: true });
    const taskId = getRichTemplateCatalog().tasks.at(-1)!.id;
    expect(addRichModel({ name: 'Modelo de certificação', taskIds: ['task-minutar', taskId] })).toEqual({ ok: true });
    const model = getRichTemplateCatalog().models.at(-1)!;
    expect(moveRichModelTask(model.id, taskId, -1)).toEqual({ ok: true });
    expect(getRichTemplateCatalog().models.at(-1)?.taskIds).toEqual([taskId, 'task-minutar']);
  });

  it('keeps tasks used by models until they are removed from composition', () => {
    expect(removeRichTask('task-minutar')).toEqual({
      ok: false,
      error: 'Remova a tarefa dos modelos antes de excluí-la.',
    });
  });
});
