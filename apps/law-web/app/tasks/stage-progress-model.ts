import type { LawTaskListRow } from '@fokus/contracts';

/** Stage reference from the workspace workflow catalog. */
export type StageProgressSource = {
  code: string;
  name: string;
  terminal?: boolean;
  category?: 'open' | 'active' | 'completed' | 'cancelled' | string;
};

export type StageProgressKind = 'done' | 'current' | 'next' | 'blocked';

export type StageProgressStep = {
  code: string;
  name: string;
  kind: StageProgressKind;
  /** Short status word shown next to the stage name. */
  statusLabel: string;
  /** Why the stage cannot be reached now; null when not blocked. */
  blockReason: string | null;
  /** Full name for screen readers and keyboard focus. */
  accessibleName: string;
};

export type StageProgressModel = {
  /** One-line summary with current, next and progress counts. */
  summary: string;
  /** "N de M" progress text, independent of colour. */
  progressLabel: string;
  percent: number;
  currentName: string;
  nextNames: readonly string[];
  steps: readonly StageProgressStep[];
};

const statusLabels: Record<StageProgressKind, string> = {
  done: 'Concluída',
  current: 'Atual',
  next: 'Próxima',
  blocked: 'Bloqueada',
};

function isCancelledStage(stage: StageProgressSource): boolean {
  return stage.category === 'cancelled' || stage.code === 'cancelled';
}

function blockReason(currentName: string, closed: boolean): string {
  if (closed) return 'A tarefa já foi encerrada e não avança mais de etapa.';
  return `Não disponível a partir de «${currentName}».`;
}

function accessibleName(step: Omit<StageProgressStep, 'accessibleName'>): string {
  if (step.kind === 'blocked' && step.blockReason) {
    return `${step.name}: ${step.statusLabel}. ${step.blockReason}`;
  }
  return `${step.name}: ${step.statusLabel}`;
}

/**
 * Builds a readable stage sequence for the task detail: current, next, blocked
 * and progress as text, without relying on colour alone.
 */
export function stageProgressModel(
  stages: readonly StageProgressSource[],
  task: Pick<LawTaskListRow, 'stage' | 'nextStages'>,
): StageProgressModel {
  const currentCode = task.stage.code;
  const currentName = task.stage.name;
  const closed = task.stage.category === 'completed' || task.stage.category === 'cancelled';
  const nextByCode = new Map(task.nextStages.map((stage) => [stage.code, stage.name]));

  const sequence = stages.filter((stage) => !isCancelledStage(stage) || stage.code === currentCode);
  // Keep the current stage visible even when the catalog is empty or incomplete.
  if (!sequence.some((stage) => stage.code === currentCode)) {
    sequence.push({ code: currentCode, name: currentName, category: task.stage.category });
  }
  // Surface allowed next stages that the catalog snapshot omitted.
  for (const next of task.nextStages) {
    if (!sequence.some((stage) => stage.code === next.code)) {
      sequence.push({ code: next.code, name: next.name });
    }
  }

  const currentIndex = Math.max(0, sequence.findIndex((stage) => stage.code === currentCode));
  const total = sequence.length;
  const progressIndex = closed ? total : currentIndex + 1;
  const percent = total === 0 ? 0 : Math.round((progressIndex / total) * 100);
  const progressLabel = `${progressIndex} de ${total}`;

  const steps: StageProgressStep[] = sequence.map((stage, index) => {
    let kind: StageProgressKind;
    if (stage.code === currentCode) kind = 'current';
    else if (nextByCode.has(stage.code)) kind = 'next';
    else if (index < currentIndex) kind = 'done';
    else kind = 'blocked';

    const statusLabel = statusLabels[kind];
    const reason = kind === 'blocked' ? blockReason(currentName, closed) : null;
    const step = { code: stage.code, name: stage.name, kind, statusLabel, blockReason: reason };
    return { ...step, accessibleName: accessibleName(step) };
  });

  const nextNames = task.nextStages.map((stage) => stage.name);
  const nextText = nextNames.length > 0
    ? `Próxima: ${nextNames.join(', ')}`
    : closed
      ? 'Sem próxima etapa'
      : `Sem próxima etapa liberada a partir de «${currentName}»`;

  const summary = `Progresso ${progressLabel}. Atual: ${currentName}. ${nextText}.`;

  return {
    summary,
    progressLabel,
    percent,
    currentName,
    nextNames,
    steps,
  };
}
