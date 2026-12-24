import { describe, expect, it } from 'vitest';
import { stepLabel, stepMarks, stepTasks } from './expedition-step-model';

const step = { position: 2, total: 3, title: 'Enviar ofício', others: 0 };

describe('etapa da expedição', () => {
  it('diz o número da etapa e a tarefa da vez', () => {
    expect(stepLabel(step)).toBe('Etapa 2 de 3');
    expect(stepTasks(step)).toBe('Enviar ofício');
    expect(stepTasks({ ...step, others: 2 })).toBe('Enviar ofício e mais 2');
  });

  it('marca as etapas feitas, a atual e as que faltam, até o limite de traços', () => {
    expect(stepMarks(step)).toEqual(['done', 'current', 'next']);
    expect(stepMarks({ ...step, total: 24 })).toBeNull();
  });
});
