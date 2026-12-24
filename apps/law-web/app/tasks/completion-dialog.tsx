'use client';

import { Button, Dialog } from '@fokus/ui';
import { NumberChoice, useNumberChoice } from './number-choice';
import './new-task-panel.css';

/** Passo de conclusão da tarefa que gera número: diz o número que vai sair e, para quem pode, deixa escolher o setor. */
export function CompletionDialog({ title, saving, problem, numbered, onCancel, onSubmit }: {
  title: string;
  saving: boolean;
  problem: string | null;
  numbered: { spaceId: string; taskId: string };
  onCancel: () => void;
  onSubmit: (numberSectorId?: string) => void;
}) {
  const number = useNumberChoice(numbered.spaceId, numbered.taskId, true);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (number.ready) onSubmit(number.sectorId || undefined);
  }

  return (
    <Dialog placement="center" className="confirm-dialog completion-dialog law-panel" aria-label="Concluir tarefa" onDismiss={onCancel}>
      <form onSubmit={submit} noValidate>
        <h2>Concluir tarefa</h2>
        <p className="task-muted">{title}</p>
        <NumberChoice choice={number} />
        {problem ? <p className="panel-error" role="alert">{problem}</p> : null}
        <div className="panel-actions">
          <Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
          <Button action="confirm" type="submit" isDisabled={saving || !number.ready}>Concluir tarefa</Button>
        </div>
      </form>
    </Dialog>
  );
}
