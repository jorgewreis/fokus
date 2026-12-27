'use client';

import type { AssignmentCandidate } from './assignment-candidate';

import { Button, Checkbox } from '@fokus/ui';
import type { LawAllocationMode, LawTaskListRow } from '@fokus/contracts';
import { useState } from 'react';
import { LawApiError, lawSend } from '../../lib/law-api';
import { personName, plural } from './format';
import { maySelfClaim } from './self-claim-policy';
import { controlEntryRefusals, controlReviewRefusals, numberRefusals, signatureRefusals } from './signature-refusals';
import './bulk-bar.css';

export type BulkReport = { done: number; total: number; failures: { id: string; title: string; reason: string }[] };

const INVALID_MOVE = 'mudança de etapa não permitida';

const failureReasons: Record<string, string> = {
  permission_denied: 'sem permissão',
  unit_policy_denied: 'bloqueada pela política da unidade',
  invalid_assignee: 'responsável inválido',
  work_item_not_found: 'tarefa não encontrada',
  invalid_stage_transition: INVALID_MOVE,
  work_item_closed: 'tarefa encerrada',
  ...signatureRefusals,
  ...numberRefusals,
  ...controlEntryRefusals,
  ...controlReviewRefusals,
  already_allocated: 'já tem responsável definido',
  self_claim_blocked: 'autoalocação impedida enquanto outro usuário estiver alocado',
  no_allocation_candidate: 'não há quem possa ser indicado',
};

const reasonFor = (error: unknown): string =>
  (error instanceof LawApiError ? failureReasons[error.code] : undefined) ?? 'não foi possível concluir';

/** One request per task, in sequence, so each change keeps its own audit record. */
async function applyEach(rows: readonly LawTaskListRow[], send: (row: LawTaskListRow) => Promise<string | null>): Promise<BulkReport> {
  const report: BulkReport = { done: 0, total: rows.length, failures: [] };
  for (const row of rows) {
    const reason = await send(row).catch(reasonFor);
    if (reason) report.failures.push({ id: row.id, title: row.title, reason });
    else report.done += 1;
  }
  return report;
}

export type BulkBarProps = {
  spaceId: string;
  /** Subject of the signed-in user, used with the server-persisted self-claim policy (REI-671). */
  actorSubject: string;
  rows: readonly LawTaskListRow[];
  /** Null while candidates are unavailable or assignment is not allowed. */
  members: readonly AssignmentCandidate[] | null;
  canAssign: boolean;
  canMove: boolean;
  canConfirm: boolean;
  requiresConfirmation: boolean;
  /** A batch in progress, owned by the list so that it outlives this bar. */
  running: boolean;
  /** True while the rows are being read again and their allowed moves may be stale. */
  refreshing: boolean;
  onRunningChange: (running: boolean) => void;
  onFinished: (report: BulkReport) => void;
  onClear: () => void;
};

import { useAbsentToday, withAbsence } from './absent-today';

export function BulkBar({
  spaceId, actorSubject, rows, members, canAssign, canMove, canConfirm, requiresConfirmation, running, refreshing, onRunningChange, onFinished, onClear,
}: BulkBarProps) {
  const absent = useAbsentToday();
  const [assignee, setAssignee] = useState('');
  const [stage, setStage] = useState('');
  const [confirm, setConfirm] = useState(requiresConfirmation);
  const busy = running || refreshing;

  const stages = [...new Map(rows.flatMap((row) => row.nextStages.map((next) => [next.code, next.name] as const)))];
  const chosenStage = stages.some(([code]) => code === stage) ? stage : '';

  async function run(send: (row: LawTaskListRow) => Promise<string | null>) {
    onRunningChange(true);
    const report = await applyEach(rows, send);
    onRunningChange(false);
    onFinished(report);
  }

  const assign = () => run(async (row) => {
    await lawSend('PATCH', `/work-items/${encodeURIComponent(row.id)}/assignment`, { assigneeSubject: assignee, confirm: canConfirm && confirm });
    return null;
  });

  const awaiting = rows.filter((row) => row.assignmentPending);
  const confirmPending = () => run(async (row) => {
    if (!row.assignmentPending || !row.assignee) return 'não aguarda confirmação';
    await lawSend('PATCH', `/work-items/${encodeURIComponent(row.id)}/assignment`, { assigneeSubject: row.assignee.subject, confirm: true });
    return null;
  });

  const undecided = rows.filter((row) => !row.assignee || row.assignmentPending);
  // Política vem da lista (servidor); Assumir respeita allowSelfClaimWhenAllocated entre sessões (REI-671).
  const claimable = rows.filter((row) => maySelfClaim({
    assigneeSubject: row.assignee?.subject,
    actorSubject,
    allowWhenAllocated: row.allowSelfClaimWhenAllocated,
  }));
  const allocate = (mode: LawAllocationMode) => run(async (row) => {
    if (mode === 'open' && !row.assignee) return 'já está sem responsável';
    if (mode === 'self_claim') {
      if (!maySelfClaim({
        assigneeSubject: row.assignee?.subject,
        actorSubject,
        allowWhenAllocated: row.allowSelfClaimWhenAllocated,
      })) {
        return row.assignee ? failureReasons.self_claim_blocked! : failureReasons.already_allocated!;
      }
    } else if (row.assignee && !row.assignmentPending) {
      return failureReasons.already_allocated!;
    }
    await lawSend('POST', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(row.id)}/allocation`, { mode });
    return null;
  });

  const moveStage = () => run(async (row) => {
    if (!row.nextStages.some((next) => next.code === chosenStage)) return INVALID_MOVE;
    await lawSend('PATCH', `/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(row.id)}/stage`, { stage: chosenStage });
    return null;
  });

  return (
    <section className="task-bulk" aria-label="Ações em lote">
      <strong>{plural(rows.length, 'selecionada', 'selecionadas')}</strong>
      {members && (
        <div className="task-bulk__action">
          <select aria-label="Responsável pelas selecionadas" value={assignee} onChange={(event) => setAssignee(event.target.value)} disabled={busy}>
            <option value="">Escolher responsável…</option>
            {members.map((member) => <option key={member.subject} value={member.subject}>{withAbsence(personName(member), member.subject, absent)}</option>)}
          </select>
          {canConfirm && <Checkbox label="Confirmar atribuição" isChecked={confirm} onChange={() => setConfirm((value) => !value)} isDisabled={busy} />}
          <Button action="edit" small onClick={assign} isDisabled={busy || !assignee || !members.some((member) => member.subject === assignee)}>Atribuir responsável</Button>
        </div>
      )}
      {canAssign && canConfirm && awaiting.length > 0 && (
        <Button action="confirm" small onClick={confirmPending} isDisabled={busy}>Confirmar indicação ({awaiting.length})</Button>
      )}
      {canAssign && undecided.length > 0 && (
        <div className="task-bulk__action">
          <Button action="open" small onClick={() => allocate('lottery')} isDisabled={busy}>Sortear ({undecided.length})</Button>
          <Button action="open" small onClick={() => allocate('rule')} isDisabled={busy}>Indicar pela regra ({undecided.length})</Button>
          {awaiting.length > 0 && <Button action="interrupt" small onClick={() => allocate('open')} isDisabled={busy}>Deixar sem responsável ({awaiting.length})</Button>}
        </div>
      )}
      {canMove && claimable.length > 0 && (
        <Button action="mark" small onClick={() => allocate('self_claim')} isDisabled={busy}>Assumir ({claimable.length})</Button>
      )}
      {canMove && (
        <div className="task-bulk__action">
          <select aria-label="Nova etapa das selecionadas" value={chosenStage} onChange={(event) => setStage(event.target.value)} disabled={busy || stages.length === 0}>
            <option value="">{stages.length ? 'Escolher etapa…' : 'Sem etapa seguinte'}</option>
            {stages.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <Button action="open" small onClick={moveStage} isDisabled={busy || !chosenStage}>Mover de etapa</Button>
        </div>
      )}
      <Button action="clear" small onClick={onClear} isDisabled={busy}>Limpar seleção</Button>
      {running && <span role="status">Aplicando…</span>}
      <span className="task-bulk__note">Itens sigilosos fora do seu acesso não aparecem nesta seleção</span>
    </section>
  );
}
