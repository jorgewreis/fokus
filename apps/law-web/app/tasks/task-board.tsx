'use client';

import { tipProps } from '../hint-layer';
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { setCustomNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview';
import { AnimatePresence, LayoutGroup } from 'motion/react';
import * as m from 'motion/react-m';
import { settleSpring } from '../motion-provider';
import { Button, ConfidentialityBadge, useToast } from '@fokus/ui';
import { ActionMenu } from './action-menu';
import type { LawDocumentNumberPreview, LawTaskListGroup, LawTaskListRow } from '@fokus/contracts';
import { useEffect, useRef, useState } from 'react';
import { LawApiError, lawGet, lawSend } from '../../lib/law-api';
import { deadlineKindFromExpedition, deadlineListHint } from './deadline-presentation-model';
import { dueLabel } from './format';
import { AssigneeName } from './assignee-name';
import { CompletionDialog } from './completion-dialog';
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
  type BoardDragSource,
  type BoardDropHint,
  type BoardFeedback,
  type BoardMoveRetry,
  type BoardStage,
  type OptimisticMove,
} from './task-board-model';
import { DueMark, StatusIcon } from '../law-icons';
import { shortTaskTitle, TaskTitle } from './task-title';
import { DocumentNumber } from './document-number';
import { stepLabel } from './expedition-step-model';
import './task-board.css';

// Status is shown by an icon, so the card reads at a glance; the name stays in the accessible label.

// Room around the drag preview, so its shadow and tilt are not cut off by the drag image.
const PREVIEW_GUTTER = 10;

/** The card under the pointer while dragging: a copy of the card, lifted, keeping the point where it was grabbed. */
function dragPreview(card: HTMLElement, pointer: { clientX: number; clientY: number }, nativeSetDragImage: Parameters<typeof setCustomNativeDragPreview>[0]['nativeSetDragImage']) {
  const box = card.getBoundingClientRect();
  setCustomNativeDragPreview({
    nativeSetDragImage,
    getOffset: () => ({ x: pointer.clientX - box.left + PREVIEW_GUTTER, y: pointer.clientY - box.top + PREVIEW_GUTTER }),
    render: ({ container }) => {
      const frame = document.createElement('div');
      frame.className = 'task-card-preview';
      frame.style.padding = `${PREVIEW_GUTTER}px`;
      const copy = card.cloneNode(true) as HTMLElement;
      copy.removeAttribute('style');
      copy.style.width = `${box.width}px`;
      copy.classList.remove('is-dragging');
      frame.append(copy);
      container.append(frame);
    },
  });
}

function Card({ row, group, canMove, busy, pending, onMove, onOpen }: {
  row: LawTaskListRow; group: LawTaskListGroup | undefined; canMove: boolean; busy: boolean; pending: boolean; onMove: (stage: string) => void; onOpen: () => void;
}) {
  const element = useRef<HTMLLIElement>(null);
  const [dragging, setDragging] = useState(false);
  const movable = boardCardMovable(canMove, busy, row.nextStages);
  const data = boardDragData(row);
  const dragData = useRef(data);
  useEffect(() => { dragData.current = data; });
  useEffect(() => {
    if (!movable || !element.current) return;
    return draggable({
      element: element.current,
      getInitialData: () => ({ ...dragData.current }),
      onGenerateDragPreview: ({ nativeSetDragImage, location, source }) => dragPreview(source.element, location.current.input, nativeSetDragImage),
      onDragStart: () => setDragging(true),
      onDrop: () => setDragging(false),
    });
  }, [movable]);

  // The same layoutId in every column lets the card glide from where it was to where it went. A shared layout
  // owns the card's opacity (it writes it inline), so the faded states go through Motion, not the stylesheet.
  return (
    <m.li ref={element} layout="position" layoutId={`task-card-${row.id}`} transition={settleSpring}
      animate={{ opacity: dragging ? 0.4 : pending ? 0.72 : 1 }}
      className={`task-card${movable ? ' task-card--movable' : ''}${dragging ? ' is-dragging' : ''}${pending ? ' task-card--pending' : ''}`}
      aria-busy={pending || undefined}>
      <div className="task-card__head">
        <span className="task-card__status" role="img" aria-label={`Etapa: ${row.stage.name}`}><StatusIcon category={row.stage.category} /></span>
        <button type="button" className="task-card__title" onClick={onOpen}><TaskTitle title={row.title} /></button>
        {canMove && row.nextStages.length > 0 && (
          <ActionMenu label={`Ações de ${shortTaskTitle(row.title)}`}>
            <li><button type="button" onClick={onOpen}>Abrir tarefa</button></li>
            {row.nextStages.map((stage) => (
              <li key={stage.code}>
                <button type="button" disabled={busy} onClick={() => onMove(stage.code)}>Mover para {stage.name}</button>
              </li>
            ))}
          </ActionMenu>
        )}
      </div>
      {group?.expeditionId && (
        <span className="task-card__expedition">{group.title ?? 'Expedição sem título'}{group.step && <> · <b>{stepLabel(group.step).toLowerCase()}</b></>}</span>
      )}
      <DocumentNumber document={row.document} />
      <span className="task-cnj">
        {row.cnj}
        {row.confidentialityLevel > 0 && <ConfidentialityBadge level={row.confidentialityLevel} compact />}
      </span>
      <span className="task-card__meta">
        <AssigneeName assignee={row.assignee} />
        <span
          className={`task-due task-due--${row.dueStatus}`}
          {...tipProps(deadlineListHint(deadlineKindFromExpedition(row.expeditionId), row))}
        >
          <DueMark dueStatus={row.dueStatus} daysUntilDue={row.daysUntilDue} stageCategory={row.stage.category} />{dueLabel(row)}
        </span>
      </span>
      {row.assignmentPending && <span className="task-pending">Responsável a confirmar</span>}
    </m.li>
  );
}

const hintClass: Record<BoardDropHint, string> = {
  origin: '',
  allowed: ' task-board__column--allowed',
  blocked: ' task-board__column--blocked',
};

function Column({ stage, count, regionLabel, drag, note, children }: {
  stage: BoardStage; count: number; regionLabel: string; drag: BoardDragSource | null; note: string | null; children: React.ReactNode;
}) {
  const element = useRef<HTMLElement>(null);
  const [over, setOver] = useState(false);
  const hint = drag ? boardDropHint(drag, stage.code) : null;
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
    <section ref={element} className={`task-board__column${hint ? hintClass[hint] : ''}`} aria-label={regionLabel}>
      {/* One indicator for the whole board: it glides to the column under the card and says whether the move is allowed. */}
      {over && hint && hint !== 'origin' ? (
        <m.span layoutId="task-board-drop" className={`task-board__drop task-board__drop--${hint}`} transition={settleSpring} aria-hidden="true" />
      ) : null}
      <h3>
        <span className="task-board__column-name">{stage.name}</span>
        {' '}
        <span className="task-board__column-count" {...tipProps(regionLabel)}>{count}</span>
      </h3>
      {note ? <p className="task-muted">{note}</p> : null}
      <ul>{children}</ul>
    </section>
  );
}

/** O número que a conclusão acabou de gerar. A tarefa já está concluída: sem resposta, o aviso só não traz o número. */
async function issuedNumber(spaceId: string, taskId: string): Promise<string | null> {
  try {
    const { numbering } = await lawGet<{ numbering: LawDocumentNumberPreview | null }>(`/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(taskId)}/number`);
    return numbering?.issued ? `${numbering.type} ${numbering.issued}` : null;
  } catch { return null; }
}

export type TaskBoardProps = {
  spaceId: string;
  rows: readonly LawTaskListRow[];
  /** As expedições das tarefas, para o cartão dizer de qual é e em que etapa ela está. */
  groups?: readonly LawTaskListGroup[];
  stages: readonly BoardStage[];
  canMove: boolean;
  /** True while the cards are being read again and their allowed moves may be stale. */
  refreshing: boolean;
  onMoved: () => void;
  onOpen: (row: LawTaskListRow) => void;
  /** As concluídas estão fora da lista: a coluna delas diz isso em vez de parecer vazia. */
  hidesFinished?: boolean;
};

/** The same tasks and filters of the list, by stage. The server decides whether each move is valid. */
export function TaskBoard({ spaceId, rows, groups = [], stages, canMove, refreshing, onMoved, onOpen, hidesFinished = false }: TaskBoardProps) {
  const toast = useToast();
  const [moving, setMoving] = useState(false);
  const [completing, setCompleting] = useState<{ row: LawTaskListRow; code: string } | null>(null);
  const [completionProblem, setCompletionProblem] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<BoardFeedback | null>(null);
  const [drag, setDrag] = useState<BoardDragSource | null>(null);
  // The card goes to its new column at once. After the server accepts, the guess stays until fresh rows arrive
  // (`basis` is the list it was made on); a refusal drops it, and the card glides back.
  const [optimistic, setOptimistic] = useState<{ move: OptimisticMove; basis: readonly LawTaskListRow[] | null } | null>(null);
  const shownMove = optimistic && (optimistic.basis === null || optimistic.basis === rows) ? optimistic.move : null;
  const shown = withOptimisticMove(rows, shownMove);
  const busy = moving || refreshing;
  const layout = boardLayout(stages, shown);
  const permissionNotice = boardPermissionNotice(canMove);

  async function move(row: LawTaskListRow, code: string, { confirmed = false, undoing = false, numberSectorId }: { confirmed?: boolean; undoing?: boolean; numberSectorId?: string } = {}) {
    const name = resolveStageName(code, layout.columns, row.nextStages);
    if (busy || !code || row.stage.code === code) return;
    if (!canMove || !allowsStage(row, code)) {
      setFeedback(boardMoveBlockedClient(row.title, name, row.stage.name));
      return;
    }
    if (code === 'completed' && !confirmed && row.numbers) { setCompletionProblem(null); setCompleting({ row, code }); return; }
    const retry: BoardMoveRetry = { taskId: row.id, title: shortTaskTitle(row.title), stageCode: code, stageName: name };
    const target = layout.columns.find((column) => column.stage.code === code)?.stage
      ?? row.nextStages.find((stage) => stage.code === code) ?? { code, name };
    setMoving(true);
    setFeedback(null);
    setOptimistic({ move: { taskId: row.id, stage: target }, basis: null });
    try {
      await lawSend('PATCH', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(row.id)}/stage`,
        { stage: code, ...(numberSectorId ? { numberSectorId } : {}) });
      const issued = code === 'completed' && row.numbers ? await issuedNumber(spaceId, row.id) : null;
      // The notice goes to the toaster's live region; the board's own region stays for refusals and their retry.
      const origin = row.stage;
      toast({
        message: `${boardMoveSucceeded(shortTaskTitle(row.title), name).message}${issued ? ` Número gerado: ${issued}.` : ''}`,
        // Undoing is a move back like any other: the server decides whether the stage allows it.
        ...(undoing ? {} : { action: { label: 'Desfazer', run: () => undo.current({ ...row, stage: { ...row.stage, code, name }, nextStages: [origin] }, origin.code) } }),
      });
      setCompleting(null);
      setOptimistic({ move: { taskId: row.id, stage: target }, basis: rows });
    } catch (error) {
      setOptimistic(null);
      const reason = boardRefusalReason(error instanceof LawApiError ? error.code : undefined);
      if (confirmed) setCompletionProblem(`Não foi possível concluir: ${reason}.`);
      else setFeedback(boardMoveRefused(shortTaskTitle(row.title), reason, retry));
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

  // A notice outlives the render that made it, so undoing reaches the current cards through a ref.
  const undo = useRef<(moved: LawTaskListRow, stage: string) => void>(() => {});
  useEffect(() => {
    // Uma tarefa concluída sai da lista quando as concluídas estão ocultas: vale a linha guardada no aviso.
    undo.current = (moved, stage) => void move(rows.find((item) => item.id === moved.id) ?? moved, stage, { undoing: true });
  });

  // The monitor outlives renders, so it reaches the current cards through a ref.
  const drop = useRef<(taskId: unknown, stage: unknown) => void>(() => {});
  useEffect(() => {
    drop.current = (taskId, stage) => {
      const row = rows.find((item) => item.id === taskId);
      if (row && typeof stage === 'string') void move(row, stage);
    };
  });
  useEffect(() => monitorForElements({
    canMonitor: ({ source }) => readBoardDragSource(source.data) !== null,
    onDragStart: ({ source }) => setDrag(readBoardDragSource(source.data)),
    onDrop: ({ source, location }) => {
      setDrag(null);
      drop.current(source.data.taskId, location.current.dropTargets[0]?.data.stage);
    },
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
          <Button action="retry" onClick={retryMove} isDisabled={busy}>Tentar novamente</Button>
        ) : null}
      </div>
      <AnimatePresence>
      {completing ? (
        <CompletionDialog key="completion" title={shortTaskTitle(completing.row.title)} saving={moving} problem={completionProblem}
          numbered={{ spaceId, taskId: completing.row.id }}
          onCancel={() => { setCompleting(null); setCompletionProblem(null); }}
          onSubmit={(numberSectorId) => void move(completing.row, completing.code, { confirmed: true, numberSectorId })} />
      ) : null}
      </AnimatePresence>
      <LayoutGroup id={`task-board-${spaceId}`}>
        <div className={`task-board${drag ? ' is-dragging' : ''}`}>
          {layout.columns.map((column) => (
            <Column key={column.stage.code} stage={column.stage} count={column.count} regionLabel={column.regionLabel} drag={drag}
              note={hidesFinished && column.count === 0 && column.stage.terminal ? 'Concluídas ocultas. Para ver, use Filtros.' : null}>
              {shown.filter((row) => row.stage.code === column.stage.code).map((row) => (
                <Card key={row.id} row={row} group={groups.find((group) => group.expeditionId === row.expeditionId && group.spaceId === row.spaceId)} canMove={canMove} busy={busy} pending={moving && shownMove?.taskId === row.id}
                  onMove={(code) => void move(row, code)} onOpen={() => onOpen(row)} />
              ))}
            </Column>
          ))}
        </div>
      </LayoutGroup>
      {layout.hiddenNote ? <p className="task-muted">{layout.hiddenNote}</p> : null}
    </div>
  );
}
