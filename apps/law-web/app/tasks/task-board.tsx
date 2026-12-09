'use client';

import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import Button from '@atlaskit/button/default/button';
import type { LawTaskCustomField, LawTaskListRow } from '@fokus/contracts';
import { ConfidentialityBadge } from '@fokus/ui';
import { useEffect, useRef, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { deadlineKindFromExpedition, deadlineListHint } from './deadline-presentation-model';
import { dueLabel, personName } from './format';
import { CompletionDialog } from './completion-dialog';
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
  type BoardFeedback,
  type BoardMoveRetry,
  type BoardStage,
} from './task-board-model';
import { StreamIcon } from '../stream-icon';
import { DueMark } from '../stream-icon';

// Status is shown by an icon, so the card reads at a glance; the name stays in the accessible label.
const statusIcon: Record<string, string> = { open: '○', doing: '◐', waiting: '◌', completed: '✔', done: '✔', closed: '✔' };

function Card({ row, canMove, busy, onMove, onOpen }: {
  row: LawTaskListRow; canMove: boolean; busy: boolean; onMove: (stage: string) => void; onOpen: () => void;
}) {
  const element = useRef<HTMLLIElement>(null);
  const movable = boardCardMovable(canMove, busy, row.nextStages);
  useEffect(() => {
    if (!movable || !element.current) return;
    return draggable({ element: element.current, getInitialData: () => ({ taskId: row.id }) });
  }, [movable, row.id]);

  return (
    <li ref={element} className={`task-card${movable ? ' task-card--movable' : ''}`}>
      <div className="task-card__head">
        <span className="task-card__status" role="img" aria-label={`Etapa: ${row.stage.name}`}>{statusIcon[row.stage.category] ?? '○'}</span>
        <button type="button" className="task-card__title" onClick={onOpen}>{row.title}</button>
        {canMove && row.nextStages.length > 0 && (
          <details className="task-menu">
            <summary role="button" aria-label={`Ações de ${row.title}`}><StreamIcon name="Navigation-Menu-Horizontal--Streamline-Ultimate.png" /></summary>
            <ul>
              <li><button type="button" onClick={onOpen}>Abrir tarefa</button></li>
              {row.nextStages.map((stage) => (
                <li key={stage.code}>
                  <button type="button" disabled={busy} onClick={(event) => { (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); onMove(stage.code); }}>
                    Mover para {stage.name}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <span className="task-cnj">
        {row.cnj}
        {row.confidentialityLevel > 0 && <ConfidentialityBadge level={row.confidentialityLevel} compact />}
      </span>
      <span className="task-card__meta">
        <span className="task-muted">{row.assignee ? personName(row.assignee) : 'Sem responsável'}</span>
        {' · '}
        <span
          className={`task-due task-due--${row.dueStatus}`}
          title={deadlineListHint(deadlineKindFromExpedition(row.expeditionId), row)}
        >
          <DueMark dueStatus={row.dueStatus} daysUntilDue={row.daysUntilDue} stageCategory={row.stage.category} />{dueLabel(row)}
        </span>
      </span>
      {row.assignmentPending && <span className="task-pending">Aguardando confirmação</span>}
    </li>
  );
}

function Column({ stage, count, regionLabel, children }: {
  stage: BoardStage; count: number; regionLabel: string; children: React.ReactNode;
}) {
  const element = useRef<HTMLElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    return dropTargetForElements({
      element: element.current,
      getData: () => ({ stage: stage.code }),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
  }, [stage.code]);
  return (
    <section ref={element} className={`task-board__column${over ? ' is-over' : ''}`} aria-label={regionLabel}>
      <h3>
        <span className="task-board__column-name">{stage.name}</span>
        {' '}
        <span className="task-board__column-count" title={regionLabel}>{count}</span>
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

export type TaskBoardProps = {
  spaceId: string;
  rows: readonly LawTaskListRow[];
  stages: readonly BoardStage[];
  canMove: boolean;
  /** True while the cards are being read again and their allowed moves may be stale. */
  refreshing: boolean;
  onMoved: () => void;
  onOpen: (row: LawTaskListRow) => void;
  /** Campos que o tipo da tarefa exige ao concluir; vazio quando não exige nenhum. */
  completionFields?: (row: LawTaskListRow) => readonly LawTaskCustomField[];
};

/** The same tasks and filters of the list, by stage. The server decides whether each move is valid. */
export function TaskBoard({ spaceId, rows, stages, canMove, refreshing, onMoved, onOpen, completionFields }: TaskBoardProps) {
  const [moving, setMoving] = useState(false);
  const [completing, setCompleting] = useState<{ row: LawTaskListRow; code: string; fields: readonly LawTaskCustomField[] } | null>(null);
  const [completionProblem, setCompletionProblem] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<BoardFeedback | null>(null);
  const busy = moving || refreshing;
  const layout = boardLayout(stages, rows);
  const permissionNotice = boardPermissionNotice(canMove);

  async function move(row: LawTaskListRow, code: string, customFieldValues?: { fieldId: string; value: unknown }[]) {
    const name = resolveStageName(code, layout.columns, row.nextStages);
    if (busy || !code || row.stage.code === code) return;
    if (!canMove || !allowsStage(row, code)) {
      setFeedback(boardMoveBlockedClient(row.title, name, row.stage.name));
      return;
    }
    const required = code === 'completed' && !customFieldValues ? completionFields?.(row) ?? [] : [];
    if (required.length) { setCompletionProblem(null); setCompleting({ row, code, fields: required }); return; }
    const retry: BoardMoveRetry = { taskId: row.id, title: row.title, stageCode: code, stageName: name };
    setMoving(true);
    setFeedback(null);
    try {
      await lawSend('PATCH', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(row.id)}/stage`,
        { stage: code, ...(customFieldValues ? { customFieldValues } : {}) });
      setFeedback(boardMoveSucceeded(row.title, name));
      setCompleting(null);
    } catch (error) {
      const reason = boardRefusalReason(error instanceof LawApiError ? error.code : undefined);
      if (customFieldValues) setCompletionProblem(error instanceof LawApiError && error.code === 'invalid_custom_field'
        ? 'Os campos informados foram recusados. Revise e tente de novo.' : `Não foi possível concluir: ${reason}.`);
      else setFeedback(boardMoveRefused(row.title, reason, retry));
    } finally {
      setMoving(false);
      onMoved();
    }
  }

  function retryMove() {
    const pending = feedback?.retry;
    if (!pending || busy) return;
    const row = rows.find((item) => item.id === pending.taskId);
    if (!row) {
      setFeedback({
        message: `“${pending.title}” não foi movida: a tarefa não foi encontrada.`,
        tone: 'alert',
        retry: null,
      });
      return;
    }
    void move(row, pending.stageCode);
  }

  // The monitor outlives renders, so it reaches the current cards through a ref.
  const drop = useRef<(taskId: unknown, stage: unknown) => void>(() => {});
  useEffect(() => {
    drop.current = (taskId, stage) => {
      const row = rows.find((item) => item.id === taskId);
      if (row && typeof stage === 'string') void move(row, stage);
    };
  });
  useEffect(() => monitorForElements({
    onDrop: ({ source, location }) => drop.current(source.data.taskId, location.current.dropTargets[0]?.data.stage),
  }), []);

  const liveMessage = feedback?.message ?? permissionNotice ?? '';
  const liveTone = feedback?.tone ?? 'status';

  return (
    <div className="task-board-area">
      <div
        className={`task-board-feedback${feedback?.retry ? ' task-board-feedback--recoverable' : ''}`}
        role={liveTone === 'alert' ? 'alert' : 'status'}
        aria-live={liveTone === 'alert' ? 'assertive' : 'polite'}
      >
        {liveMessage ? <p className="task-muted">{liveMessage}</p> : null}
        {feedback?.retry ? (
          <Button appearance="subtle" onClick={retryMove} isDisabled={busy}>Tentar novamente</Button>
        ) : null}
      </div>
      {completing ? (
        <CompletionDialog title={completing.row.title} fields={completing.fields} saving={moving} problem={completionProblem}
          onCancel={() => { setCompleting(null); setCompletionProblem(null); }}
          onSubmit={(values) => void move(completing.row, completing.code, values)} />
      ) : null}
      <div className="task-board">
        {layout.columns.map((column) => (
          <Column key={column.stage.code} stage={column.stage} count={column.count} regionLabel={column.regionLabel}>
            {rows.filter((row) => row.stage.code === column.stage.code).map((row) => (
              <Card key={row.id} row={row} canMove={canMove} busy={busy} onMove={(code) => void move(row, code)} onOpen={() => onOpen(row)} />
            ))}
          </Column>
        ))}
      </div>
      {layout.hiddenNote ? <p className="task-muted">{layout.hiddenNote}</p> : null}
    </div>
  );
}
