'use client';

import { Button, Dialog } from '@fokus/ui';
import { evaluateFieldCondition, type LawTaskCustomField } from '@fokus/contracts';
import { useState } from 'react';
import { NumberChoice, useNumberChoice } from './number-choice';
import { customError, CustomFieldInput, customKey, customPayload, type CustomValue } from './new-task-panel';
import './new-task-panel.css';

/**
 * Passo de conclusão: pede os campos que o tipo exige ao concluir (por exemplo, o canal do envio), mostrando só os que a
 * condição e/ou deixa aparecer, e diz o número que a conclusão vai gerar. O servidor repete a conferência; aqui o servidor vê o formulário antes de enviar.
 */
export function CompletionDialog({ title, fields, saving, problem, numbered, onCancel, onSubmit }: {
  title: string;
  fields: readonly LawTaskCustomField[];
  saving: boolean;
  problem: string | null;
  /** A tarefa que gera número ao ser concluída, quando gera. */
  numbered?: { spaceId: string; taskId: string } | null;
  onCancel: () => void;
  onSubmit: (values: { fieldId: string; value: unknown }[], numberSectorId?: string) => void;
}) {
  const [values, setValues] = useState<Record<string, CustomValue>>({});
  const [tried, setTried] = useState(false);
  const number = useNumberChoice(numbered?.spaceId ?? '', numbered?.taskId ?? '', Boolean(numbered));

  const answered = Object.fromEntries(fields.map((field) => [field.id, customPayload(field, values[field.id])]));
  const shown = fields.filter((field) => evaluateFieldCondition(field.visibleWhen, answered));
  const errors = Object.fromEntries(shown.map((field) => [field.id, customError(field, values[field.id])]));
  const invalid = Object.values(errors).some(Boolean);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    if (invalid || !number.ready) return;
    onSubmit(shown.flatMap((field) => {
      const value = customPayload(field, values[field.id]);
      return value === undefined ? [] : [{ fieldId: field.id, value }];
    }), number.sectorId || undefined);
  }

  return (
    <Dialog placement="center" className="confirm-dialog completion-dialog law-panel" aria-label="Concluir tarefa" onDismiss={onCancel}>
      <form onSubmit={submit} noValidate>
        <h2>Concluir tarefa</h2>
        <p className="task-muted">{title}</p>
        {shown.map((field) => (
          <CustomFieldInput key={field.id} field={field} value={values[field.id]} describedBy={{}}
            error={tried && errors[field.id] ? <span className="panel-error" id={customKey(field)}>{errors[field.id]}</span> : null}
            onChange={(raw) => setValues((current) => ({ ...current, [field.id]: raw }))} />
        ))}
        {numbered ? <NumberChoice choice={number} /> : null}
        {problem ? <p className="panel-error" role="alert">{problem}</p> : null}
        <div className="panel-actions">
          <Button action="cancel" onClick={onCancel} isDisabled={saving}>Cancelar</Button>
          <Button action="confirm" type="submit" isDisabled={saving || !number.ready}>Concluir tarefa</Button>
        </div>
      </form>
    </Dialog>
  );
}
