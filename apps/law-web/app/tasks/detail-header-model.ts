import type { LawTaskListRow } from '@fokus/contracts';
import { personName, priorityLabels } from './format';

/** Labels of the primary control shown for a simulated detail scenario. */
export type DetailPrimaryAction = 'save' | 'close' | 'request_signature';

export type DetailHeaderModel = {
  cnj: string;
  typeName: string;
  situation: string;
  confidentialityLevel: LawTaskListRow['confidentialityLevel'];
  assigneeLine: string;
  priorityLabel: string;
  primaryAction: DetailPrimaryAction;
};

/** Builds the readable hierarchy for the task detail header from the list row. */
export function detailHeaderModel(
  task: Pick<LawTaskListRow, 'cnj' | 'type' | 'stage' | 'assignee' | 'assignmentPending' | 'priority' | 'confidentialityLevel'>,
  options: { editable: boolean; canRequestSignature: boolean },
): DetailHeaderModel {
  const assignee = task.assignee ? personName(task.assignee) : 'Sem responsável';
  const pending = task.assignmentPending ? ' (aguardando confirmação)' : '';
  let primaryAction: DetailPrimaryAction = 'close';
  if (options.editable && options.canRequestSignature) primaryAction = 'request_signature';
  else if (options.editable) primaryAction = 'save';

  return {
    cnj: task.cnj,
    typeName: task.type.name,
    situation: task.stage.name,
    confidentialityLevel: task.confidentialityLevel,
    assigneeLine: `${assignee}${pending}`,
    priorityLabel: priorityLabels[task.priority],
    primaryAction,
  };
}

export const primaryActionLabels: Record<DetailPrimaryAction, string> = {
  save: 'Salvar alterações',
  close: 'Fechar',
  request_signature: 'Pedir assinatura',
};
