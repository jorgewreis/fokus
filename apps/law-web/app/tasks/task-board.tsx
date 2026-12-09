'use client';

import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import type { LawTaskCustomField, LawTaskListRow } from '@fokus/contracts';
import { ConfidentialityBadge } from '@fokus/ui';
import { useEffect, useRef, useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { deadlineKindFromExpedition, deadlineListHint } from './deadline-presentation-model';
import { dueLabel, personName, plural } from './format';
import { signatureRefusals } from './signature-refusals';
import { CompletionDialog } from './completion-dialog';

type Stage = { code: string; name: string };

const refusals: Record<string, string> = {
  invalid_stage_transition: 'a etapa não permite essa mudança',
  permission_denied: 'seu perfil não permite essa mudança',
  work_item_not_found: 'a tarefa não foi encontrada',
  invalid_custom_field: 'faltam informações da conclusão; abra a tarefa e conclua pelo formulário',
  ...signatureRefusals,
};

const allows = (row: LawTaskListRow, stage: string) => row.nextStages.some((next) => next.code === stage);

// Status is shown by an icon, so the card reads at a glance; the name stays in the accessible label.
const statusIcon: Record<string, string> = { open: '○', doing: '◐', waiting: '◌', completed: '✔', done: '✔', closed: '✔' };

function Card({ row, canMove, busy, onMove, onOpen }: {
  row: LawTaskListRow; canMove: boolean; busy: boolean; onMove: (stage: string) => void; onOpen: () => void;
}) {
  const element = useRef<HTMLLIElement>(null);
  const movable = canMove && !busy && row.nextStages.length > 0;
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
            <summary role="button" aria-label={`Ações de ${row.title}`}>⋯</summary>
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
          {dueLabel(row)}
        </span>
      </span>
      {row.assignmentPending && <span className="task-pending">Aguardando confirmação</span>}
    </li>
  );
}

function Column({ stage, count, children }: { stage: Stage; count: number; children: React.ReactNode }) {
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
    <section ref={element} className={`task-board__column${over ? ' is-over' : ''}`} aria-label={`${stage.name}: ${plural(count, 'tarefa', 'tarefas')}`}>
      <h3>{stage.name} <span className="task-muted">{count}</span></h3>
      <ul>{children}</ul>
    </section>
  );
}

export type TaskBoardProps = {
  spaceId: string;
  rows: readonly LawTaskListRow[];
  stages: readonly Stage[];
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
  const [message, setMessage] = useState('');
  const busy = moving || refreshing;

  // The catalog may be unavailable while the list is not: no card may vanish for lack of a column.
  const known = new Map(stages.map((stage) => [stage.code, stage]));
  for (const row of rows) if (!known.has(row.stage.code)) known.set(row.stage.code, row.stage);
  // Cancelling asks for a justification, so it is not a column to drop on.
  const columns = [...known.values()].filter((stage) => stage.code !== 'cancelled');

  async function move(row: LawTaskListRow, code: string, customFieldValues?: { fieldId: string; value: unknown }[]) {
    const name = (columns.find((stage) => stage.code === code) ?? row.nextStages.find((stage) => stage.code === code))?.name ?? code;
    if (busy || !code || row.stage.code === code) return;
    if (!canMove || !allows(row, code)) {
      setMessage(`“${row.title}” não pode ir para ${name} a partir de ${row.stage.name}.`);
      return;
    }
    const required = code === 'completed' && !customFieldValues ? completionFields?.(row) ?? [] : [];
    if (required.length) { setCompletionProblem(null); setCompleting({ row, code, fields: required }); return; }
    setMoving(true);
    setMessage('');
    try {
      await lawSend('PATCH', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(row.id)}/stage`,
        { stage: code, ...(customFieldValues ? { customFieldValues } : {}) });
      setMessage(`“${row.title}” movida para ${name}.`);
      setCompleting(null);
    } catch (error) {
      const reason = (error instanceof LawApiError ? refusals[error.code] : undefined) ?? 'não foi possível concluir';
      if (customFieldValues) setCompletionProblem(error instanceof LawApiError && error.code === 'invalid_custom_field'
        ? 'Os campos informados foram recusados. Revise e tente de novo.' : `Não foi possível concluir: ${reason}.`);
      else setMessage(`“${row.title}” não foi movida: ${reason}.`);
    } finally {
      setMoving(false);
      onMoved();
    }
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

  const hidden = rows.filter((row) => row.stage.category === 'cancelled').length;
  return (
    <div className="task-board-area">
      <p className="task-muted" role="status">{message}</p>
      {completing ? (
        <CompletionDialog title={completing.row.title} fields={completing.fields} saving={moving} problem={completionProblem}
          onCancel={() => { setCompleting(null); setCompletionProblem(null); }}
          onSubmit={(values) => void move(completing.row, completing.code, values)} />
      ) : null}
      <div className="task-board">
        {columns.map((stage) => {
          const cards = rows.filter((row) => row.stage.code === stage.code);
          return (
            <Column key={stage.code} stage={stage} count={cards.length}>
              {cards.map((row) => (
                <Card key={row.id} row={row} canMove={canMove} busy={busy} onMove={(code) => void move(row, code)} onOpen={() => onOpen(row)} />
              ))}
            </Column>
          );
        })}
      </div>
      {hidden > 0 && <p className="task-muted">{plural(hidden, 'tarefa cancelada não aparece', 'tarefas canceladas não aparecem')} no quadro.</p>}
    </div>
  );
}
