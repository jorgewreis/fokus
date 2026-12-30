'use client';

import { LAW_PROCESS_PERSON_ROLE_LABELS, type LawControlEntry, type LawControlEntryPreview } from '@fokus/contracts';
import { LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { lawQuery } from '../../lib/law-query';
import { useFieldValues } from '../expedicoes/listas/field-inputs';

/**
 * Quem a conclusão inclui na lista de controle (Jorge, 26/12/2026). O sistema não adivinha a pessoa quando o processo tem mais de uma, e
 * concluir sem incluir pede o motivo, que vai para a Auditoria.
 */
export function useControlEntry(spaceId: string, taskId: string) {
  const query = useQuery({ ...lawQuery<{ control: LawControlEntryPreview | null }>(`/workspaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(taskId)}/control-entry`), staleTime: 0 });
  const control = query.data?.control ?? null;
  const people = control?.people ?? [];
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const [baseOn, setBaseOn] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [reason, setReason] = useState('');
  const { values, inputs } = useFieldValues(control?.list.fields ?? []);
  const free = people.filter((person) => !person.active);
  const chosen = picked ?? (people.length === 1 ? free.map((person) => person.personId) : []);
  const personIds = [...people.filter((person) => person.active).map((person) => person.personId), ...chosen];
  const date = baseOn ?? control?.today ?? '';
  const asks = Boolean(control && !control.entered);
  // Sem ninguém que possa entrar, só resta concluir sem incluir.
  const mustSkip = asks && people.length === 0;
  const skips = skipping || mustSkip;
  const entry: LawControlEntry | undefined = !asks ? undefined : skips ? { skipReason: reason.trim() } : { personIds, baseOn: date, values };
  return {
    control, people, inputs, chosen, date, skips, mustSkip, reason, entry, setBaseOn, setReason, setSkipping, loading: query.isPending, failed: query.isError,
    toggle: (id: string) => setPicked(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]),
    ready: query.isSuccess && (!asks || (skips ? Boolean(reason.trim()) : personIds.length > 0 && Boolean(date) && date <= control!.today)),
  };
}

export function ControlEntryChoice({ choice }: { choice: ReturnType<typeof useControlEntry> }) {
  const { control } = choice;
  if (choice.loading) return <LoadingState variant="lines" label="Verificando as listas de controle…" count={1} />;
  if (choice.failed) return <p className="panel-error" role="alert">Não foi possível verificar a lista de controle. Feche e tente de novo.</p>;
  if (!control) return null;
  if (control.entered) return <p className="task-muted">Esta tarefa já incluiu em {control.list.name}. O registro continua o mesmo.</p>;
  return (
    <fieldset className="control-entry">
      <legend>Incluir em {control.list.name}</legend>
      {choice.mustSkip && (control.people === null ? <p className="task-muted">Seu perfil não consulta pessoas. Conclua sem incluir e avise a chefia.</p>
        : <p className="task-muted">O processo não tem pessoas vinculadas. <Link href={`/processos/${encodeURIComponent(control.cnj)}`}>Vincule na ficha do processo</Link> ou conclua sem incluir.</p>)}
      {!choice.skips && <>
        <div role="group" aria-label="Quem entra na lista" className="control-entry__people">
          {choice.people.map((person) => (
            <label key={person.personId}>
              <input type="checkbox" checked={person.active || choice.chosen.includes(person.personId)} disabled={person.active} onChange={() => choice.toggle(person.personId)} />
              <span>{person.fullName}<small>{person.roleLabel ?? LAW_PROCESS_PERSON_ROLE_LABELS[person.role]}{person.active ? ', já está na lista' : ''}</small></span>
            </label>
          ))}
        </div>
        <label>Data-base<input type="date" required max={control.today} value={choice.date} onChange={(event) => choice.setBaseOn(event.target.value)} /></label>
        <p className="task-muted">Use a data da decisão{control.list.reviewDays === null ? '' : `: a revisão conta ${control.list.reviewDays} dias dela`}.</p>
        {choice.inputs}
      </>}
      {!choice.mustSkip && <label className="control-entry__skip"><input type="checkbox" checked={choice.skips} onChange={(event) => choice.setSkipping(event.target.checked)} /><span>Concluir sem incluir</span></label>}
      {choice.skips && <label>Por que ninguém entra na lista<input required maxLength={200} value={choice.reason} onChange={(event) => choice.setReason(event.target.value)} /></label>}
    </fieldset>
  );
}
