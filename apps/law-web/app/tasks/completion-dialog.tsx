'use client';

import type { LawControlEntry, LawControlReviewDecision } from '@fokus/contracts';
import { Button, Dialog } from '@fokus/ui';
import { ControlEntryChoice, useControlEntry } from './control-entry-choice';
import { ControlReviewChoice, useControlReview } from './control-review-choice';
import { NumberChoice, useNumberChoice } from './number-choice';
import './new-task-panel.css';

export type CompletionAnswer = { numberSectorId?: string; controlEntry?: LawControlEntry; reviewDecision?: LawControlReviewDecision };

/** Passo de conclusão da tarefa que gera número, alimenta uma lista de controle ou cumpre a revisão dela: diz o que vai sair e pergunta só o que falta. */
export function CompletionDialog({ title, saving, problem, numbered, onCancel, onSubmit }: {
  title: string;
  saving: boolean;
  problem: string | null;
  numbered: { spaceId: string; taskId: string };
  onCancel: () => void;
  onSubmit: (answer: CompletionAnswer) => void;
}) {
  const number = useNumberChoice(numbered.spaceId, numbered.taskId, true);
  const control = useControlEntry(numbered.spaceId, numbered.taskId);
  const review = useControlReview(numbered.spaceId, numbered.taskId);
  const ready = number.ready && control.ready && review.ready;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (ready) onSubmit({ ...(number.sectorId ? { numberSectorId: number.sectorId } : {}), ...(control.entry ? { controlEntry: control.entry } : {}), ...(review.decision ? { reviewDecision: review.decision } : {}) });
  }

  return (
    <Dialog placement="center" className="confirm-dialog completion-dialog law-panel" aria-label="Concluir tarefa" onDismiss={onCancel}>
      <form onSubmit={submit} noValidate>
        <h2>Concluir tarefa</h2>
        <p className="task-muted">{title}</p>
        <NumberChoice choice={number} />
        <ControlEntryChoice choice={control} />
        <ControlReviewChoice choice={review} />
        {problem ? <p className="panel-error" role="alert">{problem}</p> : null}
        <div className="panel-actions">
          <Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
          <Button action="confirm" type="submit" isDisabled={saving || !ready}>Concluir tarefa</Button>
        </div>
      </form>
    </Dialog>
  );
}
