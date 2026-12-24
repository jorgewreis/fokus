import type { LawTaskListRow } from '@fokus/contracts';
import { plural } from './format';
import { numberRefusals, signatureRefusals } from './signature-refusals';

export type BoardStage = { code: string; name: string; category?: string };

export type BoardColumn = {
  stage: BoardStage;
  count: number;
  /** Region name for assistive tech, including the visible count. */
  regionLabel: string;
};

export type BoardLayout = {
  columns: readonly BoardColumn[];
  hiddenCancelled: number;
  /** Footnote when cancelled cards were filtered out of the board. */
  hiddenNote: string | null;
};

export type BoardMoveRetry = {
  taskId: string;
  title: string;
  stageCode: string;
  stageName: string;
};

export type BoardFeedback = {
  /** Spoken and visible transition or refusal copy. */
  message: string;
  /** Assertive when the move was refused; polite for success / permission notice. */
  tone: 'status' | 'alert';
  /** Same move kept for a recoverable retry; null when nothing to retry. */
  retry: BoardMoveRetry | null;
};

const moveRefusals: Record<string, string> = {
  invalid_stage_transition: 'a etapa não permite essa mudança',
  permission_denied: 'seu perfil não permite essa mudança',
  work_item_not_found: 'a tarefa não foi encontrada',
  invalid_custom_field: 'faltam informações da conclusão; abra a tarefa e conclua pelo formulário',
  ...signatureRefusals,
  ...numberRefusals,
};

/** Maps a server refusal code to the short reason shown on the board. */
export function boardRefusalReason(code: string | undefined): string {
  if (!code) return 'não foi possível concluir';
  return moveRefusals[code] ?? 'não foi possível concluir';
}

/**
 * Builds the readable columns: catalog stages first, then any stage still present
 * on the loaded rows. Cancelled never becomes a drop column.
 */
export function boardLayout(
  stages: readonly BoardStage[],
  rows: readonly Pick<LawTaskListRow, 'stage'>[],
): BoardLayout {
  const known = new Map<string, BoardStage>();
  for (const stage of stages) known.set(stage.code, stage);
  for (const row of rows) {
    if (!known.has(row.stage.code)) known.set(row.stage.code, row.stage);
  }

  const columns: BoardColumn[] = [...known.values()]
    .filter((stage) => stage.code !== 'cancelled' && stage.category !== 'cancelled')
    .map((stage) => {
      const count = rows.filter((row) => row.stage.code === stage.code).length;
      return {
        stage,
        count,
        regionLabel: `${stage.name}: ${plural(count, 'tarefa', 'tarefas')}`,
      };
    });

  const hiddenCancelled = rows.filter(
    (row) => row.stage.code === 'cancelled' || row.stage.category === 'cancelled',
  ).length;

  return {
    columns,
    hiddenCancelled,
    hiddenNote: hiddenCancelled > 0
      ? `${plural(hiddenCancelled, 'tarefa cancelada não aparece', 'tarefas canceladas não aparecem')} no quadro.`
      : null,
  };
}

/** Whether this card may offer drag / keyboard moves in the current presentation. */
export function boardCardMovable(
  canMove: boolean,
  busy: boolean,
  nextStages: readonly unknown[],
): boolean {
  return canMove && !busy && nextStages.length > 0;
}

/**
 * Presentation-only notice when the synthetic authorization payload lacks
 * `work.update`. Does not authorize or deny anything on its own.
 */
export function boardPermissionNotice(canMove: boolean): string | null {
  if (canMove) return null;
  return 'Movimentação de etapa indisponível neste perfil (apresentação sintética; o servidor decide cada mudança).';
}

export function boardMoveSucceeded(title: string, stageName: string): BoardFeedback {
  return {
    message: `“${title}” movida para ${stageName}.`,
    tone: 'status',
    retry: null,
  };
}

export function boardMoveBlockedClient(
  title: string,
  stageName: string,
  fromName: string,
): BoardFeedback {
  return {
    message: `“${title}” não pode ir para ${stageName} a partir de ${fromName}.`,
    tone: 'alert',
    retry: null,
  };
}

export function boardMoveRefused(
  title: string,
  reason: string,
  retry: BoardMoveRetry,
): BoardFeedback {
  return {
    message: `“${title}” não foi movida: ${reason}.`,
    tone: 'alert',
    retry,
  };
}

export function resolveStageName(
  code: string,
  columns: readonly BoardColumn[],
  nextStages: readonly BoardStage[],
): string {
  return columns.find((column) => column.stage.code === code)?.stage.name
    ?? nextStages.find((stage) => stage.code === code)?.name
    ?? code;
}

export function allowsStage(row: Pick<LawTaskListRow, 'nextStages'>, stage: string): boolean {
  return row.nextStages.some((next) => next.code === stage);
}

/** A move shown before the server answers: the task already sits in the target column. */
export type OptimisticMove = { taskId: string; stage: BoardStage };

/** The rows as the board shows them while a move is pending or settling; the server's rows are not changed. */
export function withOptimisticMove<T extends Pick<LawTaskListRow, 'id' | 'stage'>>(rows: readonly T[], move: OptimisticMove | null): readonly T[] {
  if (!move) return rows;
  return rows.map((row) => (row.id === move.taskId && row.stage.code !== move.stage.code
    ? {
      ...row,
      stage: {
        ...row.stage,
        code: move.stage.code,
        name: move.stage.name,
        category: (move.stage.category ?? row.stage.category) as T['stage']['category'],
      },
    }
    : row));
}

/** What a dragged card carries: where it is and where the server says it may go. */
export type BoardDragSource = { taskId: string; from: string; allowed: readonly string[] };

export function boardDragData(row: Pick<LawTaskListRow, 'id' | 'stage' | 'nextStages'>): BoardDragSource {
  return { taskId: row.id, from: row.stage.code, allowed: row.nextStages.map((stage) => stage.code) };
}

/** Reads the drag data back; anything that is not a board card yields null. */
export function readBoardDragSource(data: Record<string | symbol, unknown>): BoardDragSource | null {
  const { taskId, from, allowed } = data;
  if (typeof taskId !== 'string' || typeof from !== 'string' || !Array.isArray(allowed)) return null;
  return { taskId, from, allowed: allowed.filter((code): code is string => typeof code === 'string') };
}

/** How a column answers the card being dragged: its own column, a stage it may move to, or one it may not. */
export type BoardDropHint = 'origin' | 'allowed' | 'blocked';

export function boardDropHint(source: BoardDragSource, stage: string): BoardDropHint {
  if (source.from === stage) return 'origin';
  return source.allowed.includes(stage) ? 'allowed' : 'blocked';
}
