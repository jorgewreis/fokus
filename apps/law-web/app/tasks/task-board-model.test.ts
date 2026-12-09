import { describe, expect, it } from 'vitest';
import {
  allowsStage,
  boardCardMovable,
  boardLayout,
  boardMoveBlockedClient,
  boardMoveRefused,
  boardMoveSucceeded,
  boardPermissionNotice,
  boardRefusalReason,
  resolveStageName,
} from './task-board-model';

const stages = [
  { code: 'open', name: 'Aberta' },
  { code: 'doing', name: 'Em andamento' },
  { code: 'done', name: 'Encerrada', category: 'completed' },
  { code: 'cancelled', name: 'Cancelada', category: 'cancelled' },
];

const rows = [
  { stage: { code: 'open', name: 'Aberta', category: 'open' as const } },
  { stage: { code: 'open', name: 'Aberta', category: 'open' as const } },
  { stage: { code: 'done', name: 'Encerrada', category: 'completed' as const } },
  { stage: { code: 'cancelled', name: 'Cancelada', category: 'cancelled' as const } },
  { stage: { code: 'waiting', name: 'Aguardando', category: 'active' as const } },
];

describe('boardLayout', () => {
  it('keeps column names, visible counts and drops cancelled', () => {
    const layout = boardLayout(stages, rows);

    expect(layout.columns.map((column) => [column.stage.code, column.count, column.regionLabel])).toEqual([
      ['open', 2, 'Aberta: 2 tarefas'],
      ['doing', 0, 'Em andamento: 0 tarefas'],
      ['done', 1, 'Encerrada: 1 tarefa'],
      ['waiting', 1, 'Aguardando: 1 tarefa'],
    ]);
    expect(layout.hiddenCancelled).toBe(1);
    expect(layout.hiddenNote).toContain('tarefa cancelada não aparece');
  });

  it('omits the cancelled footnote when none are loaded', () => {
    const layout = boardLayout(stages, rows.slice(0, 2));
    expect(layout.hiddenCancelled).toBe(0);
    expect(layout.hiddenNote).toBeNull();
  });
});

describe('board feedback and permissions', () => {
  it('announces a synthetic transition and a recoverable refusal', () => {
    expect(boardMoveSucceeded('Preparar mandado', 'Encerrada')).toEqual({
      message: '“Preparar mandado” movida para Encerrada.',
      tone: 'status',
      retry: null,
    });

    const refused = boardMoveRefused('Preparar mandado', boardRefusalReason('invalid_stage_transition'), {
      taskId: 'waiting',
      title: 'Preparar mandado',
      stageCode: 'done',
      stageName: 'Encerrada',
    });
    expect(refused.tone).toBe('alert');
    expect(refused.message).toContain('a etapa não permite essa mudança');
    expect(refused.retry?.stageCode).toBe('done');
  });

  it('represents missing move permission without authorizing anything', () => {
    expect(boardPermissionNotice(true)).toBeNull();
    expect(boardPermissionNotice(false)).toContain('apresentação sintética');
    expect(boardCardMovable(false, false, [{ code: 'done' }])).toBe(false);
    expect(boardCardMovable(true, false, [{ code: 'done' }])).toBe(true);
    expect(boardCardMovable(true, true, [{ code: 'done' }])).toBe(false);
    expect(boardCardMovable(true, false, [])).toBe(false);
  });

  it('maps permission_denied and resolves stage names for client blocks', () => {
    expect(boardRefusalReason('permission_denied')).toContain('perfil');
    const layout = boardLayout(stages, rows);
    expect(resolveStageName('doing', layout.columns, [])).toBe('Em andamento');
    expect(resolveStageName('extra', layout.columns, [{ code: 'extra', name: 'Extra' }])).toBe('Extra');
    expect(boardMoveBlockedClient('X', 'Encerrada', 'Aberta').message).toContain('a partir de Aberta');
    expect(allowsStage({ nextStages: [{ code: 'doing', name: 'Em andamento' }] }, 'doing')).toBe(true);
    expect(allowsStage({ nextStages: [{ code: 'doing', name: 'Em andamento' }] }, 'done')).toBe(false);
  });
});
