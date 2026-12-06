import { isWorkItemCustomFieldValue } from '@fokus/contracts';

/**
 * Tipos que não são tarefas: a expedição é a raiz do caso e a determinação é o marco que a agrupa (REI-566).
 * Todo outro tipo ativo do espaço — o tipo `task` do modelo inicial ou um tipo configurado pelo usuário — é uma tarefa.
 */
export const ROOT_ITEM_TYPE_CODES = ['expedition', 'determination'] as const;

export function isTaskKindCode(code: string): boolean {
  return !(ROOT_ITEM_TYPE_CODES as readonly string[]).includes(code);
}

/** Código do tipo task do modelo inicial, cuja autoatribuição (self_claim) é mantida (REI-566). */
export const INITIAL_MODEL_TASK_CODE = 'task';

export class CustomFieldValueError extends TypeError {}

export interface CustomFieldDefinitionForType {
  fieldId: string;
  fieldType: string;
  isRequired: boolean;
  options: readonly { code: string }[];
}

export interface CustomFieldValueInput {
  fieldId: string;
  value: unknown;
}

export interface ResolvedCustomFieldValue {
  fieldId: string;
  fieldType: string;
  value: unknown;
}

const isEmptyValue = (value: unknown): boolean => value === undefined || value === null || value === ''
  || (Array.isArray(value) && value.length === 0);

/**
 * Confere os valores de campos personalizados de um item contra as definições ativas do seu tipo:
 * o campo precisa estar vinculado ao tipo, o valor precisa ter o formato do campo, opções de escolha
 * precisam existir e campos obrigatórios não podem ficar vazios. Campo sem vínculo não é aceito.
 */
export function resolveCustomFieldValues(
  definitions: readonly CustomFieldDefinitionForType[],
  provided: readonly CustomFieldValueInput[] | undefined,
): ResolvedCustomFieldValue[] {
  const byId = new Map(definitions.map((definition) => [definition.fieldId, definition]));
  const seen = new Set<string>();
  const resolved: ResolvedCustomFieldValue[] = [];
  for (const entry of provided ?? []) {
    const definition = byId.get(entry.fieldId);
    if (!definition) throw new CustomFieldValueError('Unknown custom field for this item type.');
    if (seen.has(entry.fieldId)) throw new CustomFieldValueError('A custom field appears twice.');
    seen.add(entry.fieldId);
    if (isEmptyValue(entry.value)) {
      if (definition.isRequired) throw new CustomFieldValueError('A required custom field is empty.');
      continue;
    }
    const candidate = { fieldId: entry.fieldId, fieldType: definition.fieldType, value: entry.value };
    if (!isWorkItemCustomFieldValue(candidate)) throw new CustomFieldValueError('Invalid custom field value.');
    const codes = new Set(definition.options.map((option) => option.code));
    const choices = definition.fieldType === 'single_select' ? [entry.value as string]
      : definition.fieldType === 'multi_select' ? (entry.value as string[]) : [];
    if (choices.some((choice) => !codes.has(choice))) throw new CustomFieldValueError('Unknown option for custom field.');
    resolved.push(candidate);
  }
  for (const definition of definitions) {
    if (definition.isRequired && !seen.has(definition.fieldId)) {
      throw new CustomFieldValueError('A required custom field is missing.');
    }
  }
  return resolved;
}
