import { describe, expect, it } from 'vitest';
import { stageProgressModel } from './stage-progress-model';

const stages = [
  { code: 'pending', name: 'Pendente', terminal: false },
  { code: 'in_progress', name: 'Em andamento', terminal: false },
  { code: 'awaiting_signature', name: 'Aguardando assinatura', terminal: false },
  { code: 'completed', name: 'Concluída', terminal: true },
  { code: 'cancelled', name: 'Cancelada', category: 'cancelled' as const, terminal: true },
];

describe('stageProgressModel', () => {
  it('marks current, next and blocked stages with text reasons', () => {
    const model = stageProgressModel(stages, {
      stage: { code: 'in_progress', name: 'Em andamento', category: 'active' },
      nextStages: [{ code: 'awaiting_signature', name: 'Aguardando assinatura' }],
    });

    expect(model.progressLabel).toBe('2 de 4');
    expect(model.currentName).toBe('Em andamento');
    expect(model.nextNames).toEqual(['Aguardando assinatura']);
    expect(model.summary).toContain('Atual: Em andamento');
    expect(model.summary).toContain('Próxima: Aguardando assinatura');
    expect(model.steps.map((step) => [step.code, step.kind, step.statusLabel])).toEqual([
      ['pending', 'done', 'Concluída'],
      ['in_progress', 'current', 'Atual'],
      ['awaiting_signature', 'next', 'Próxima'],
      ['completed', 'blocked', 'Bloqueada'],
    ]);
    const blocked = model.steps.find((step) => step.code === 'completed')!;
    expect(blocked.blockReason).toBe('Não disponível a partir de «Em andamento».');
    expect(blocked.accessibleName).toContain('Bloqueada');
    expect(blocked.accessibleName).toContain('Não disponível a partir de «Em andamento».');
    expect(model.steps.some((step) => step.code === 'cancelled')).toBe(false);
  });

  it('explains when there is no next stage while the task is still open', () => {
    const model = stageProgressModel(stages, {
      stage: { code: 'pending', name: 'Pendente', category: 'open' },
      nextStages: [],
    });

    expect(model.progressLabel).toBe('1 de 4');
    expect(model.summary).toContain('Sem próxima etapa liberada a partir de «Pendente»');
    expect(model.steps.filter((step) => step.kind === 'blocked').map((step) => step.name))
      .toEqual(['Em andamento', 'Aguardando assinatura', 'Concluída']);
  });

  it('shows completed progress without next stages when the task is closed', () => {
    const model = stageProgressModel(stages, {
      stage: { code: 'completed', name: 'Concluída', category: 'completed' },
      nextStages: [],
    });

    expect(model.percent).toBe(100);
    expect(model.progressLabel).toBe('4 de 4');
    expect(model.summary).toContain('Sem próxima etapa');
    expect(model.steps.at(-1)).toMatchObject({ kind: 'current', statusLabel: 'Atual' });
    expect(model.steps.filter((step) => step.kind === 'done')).toHaveLength(3);
  });
});
