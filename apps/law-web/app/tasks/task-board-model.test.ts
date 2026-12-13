import { describe, expect, it } from 'vitest';
import {
  allowsStage,
  boardCardMovable,
  boardDragData,
  boardDropHint,
  boardLayout,
  boardMoveBlockedClient,
  boardMoveRefused,
  boardMoveSucceeded,
  boardPermissionNotice,
  boardRefusalReason,
  readBoardDragSource,
  resolveStageName,
  withOptimisticMove,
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

describe('withOptimisticMove', () => {
  const board = [
    { id: 'a', stage: { code: 'open', name: 'Aberta', category: 'open' as const } },
    { id: 'b', stage: { code: 'open', name: 'Aberta', category: 'open' as const } },
  ];

  it('places only the moved task in the target stage, with its category', () => {
    const shown = withOptimisticMove(board, { taskId: 'a', stage: { code: 'done', name: 'Encerrada', category: 'completed' } });
    expect(shown.map((row) => [row.id, row.stage.code, row.stage.name, row.stage.category])).toEqual([
      ['a', 'done', 'Encerrada', 'completed'],
      ['b', 'open', 'Aberta', 'open'],
    ]);
    expect(board[0]!.stage.code).toBe('open');
  });

  it('keeps the rows as they are without a move, for an unknown task or a stage they already have', () => {
    expect(withOptimisticMove(board, null)).toBe(board);
    expect(withOptimisticMove(board, { taskId: 'z', stage: { code: 'done', name: 'Encerrada' } })).toEqual(board);
    expect(withOptimisticMove(board, { taskId: 'a', stage: { code: 'open', name: 'Aberta' } })[0]).toBe(board[0]);
  });

  it('keeps the task category when the target stage does not say one', () => {
    expect(withOptimisticMove(board, { taskId: 'a', stage: { code: 'doing', name: 'Em andamento' } })[0]!.stage.category).toBe('open');
  });
});

describe('board drag', () => {
  const source = boardDragData({ id: 'a', stage: { code: 'open', name: 'Aberta', category: 'open' }, nextStages: [{ code: 'doing', name: 'Em andamento' }] });

  it('carries the task, its stage and the stages the server allows', () => {
    expect(source).toEqual({ taskId: 'a', from: 'open', allowed: ['doing'] });
    expect(readBoardDragSource({ ...source })).toEqual(source);
  });

  it('ignores drag data that is not a board card', () => {
    expect(readBoardDragSource({ taskId: 'a' })).toBeNull();
    expect(readBoardDragSource({ taskId: 1, from: 'open', allowed: [] })).toBeNull();
    expect(readBoardDragSource({ taskId: 'a', from: 'open', allowed: ['doing', 3] })).toEqual({ taskId: 'a', from: 'open', allowed: ['doing'] });
  });

  it('tells its own column, an allowed stage and a refused one apart', () => {
    expect(boardDropHint(source, 'open')).toBe('origin');
    expect(boardDropHint(source, 'doing')).toBe('allowed');
    expect(boardDropHint(source, 'done')).toBe('blocked');
  });
});
