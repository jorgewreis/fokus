import { evaluateFieldCondition, isWorkItemCustomFieldValue, type LawFieldCondition, type LawFieldMoment } from '@fokus/contracts';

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
  /** Ao criar quando ausente. */
  moment?: LawFieldMoment;
  /** Condição e/ou: o campo só se aplica (e só pode ser exigido) quando ela é verdadeira. */
  visibleWhen?: LawFieldCondition | null;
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
 * Confere os valores de campos personalizados de um item contra as definições ativas do seu tipo e do momento (criar ou concluir):
 * o campo precisa estar vinculado ao tipo e ao momento, o valor precisa ter o formato do campo, opções de escolha precisam existir
 * e campos obrigatórios não podem ficar vazios. Um campo com condição e/ou só se aplica quando ela é verdadeira diante dos valores
 * informados (e dos `context`, os já gravados no item): fora disso ele não é exigido e informá-lo é recusado.
 */
export function resolveCustomFieldValues(
  definitions: readonly CustomFieldDefinitionForType[],
  provided: readonly CustomFieldValueInput[] | undefined,
  moment: LawFieldMoment = 'create',
  context: Readonly<Record<string, unknown>> = {},
): ResolvedCustomFieldValue[] {
  const scoped = definitions.filter((definition) => (definition.moment ?? 'create') === moment);
  const byId = new Map(scoped.map((definition) => [definition.fieldId, definition]));
  const seen = new Set<string>();
  const resolved: ResolvedCustomFieldValue[] = [];
  const values: Record<string, unknown> = { ...context };
  for (const entry of provided ?? []) {
    if (!isEmptyValue(entry.value)) values[entry.fieldId] = entry.value;
  }
  const applies = (definition: CustomFieldDefinitionForType): boolean => evaluateFieldCondition(definition.visibleWhen, values);
  for (const entry of provided ?? []) {
    const definition = byId.get(entry.fieldId);
    if (!definition) throw new CustomFieldValueError('Unknown custom field for this item type.');
    if (seen.has(entry.fieldId)) throw new CustomFieldValueError('A custom field appears twice.');
    seen.add(entry.fieldId);
    if (isEmptyValue(entry.value)) {
      if (definition.isRequired && applies(definition)) throw new CustomFieldValueError('A required custom field is empty.');
      continue;
    }
    if (!applies(definition)) throw new CustomFieldValueError('A custom field was filled although its condition does not hold.');
    const candidate = { fieldId: entry.fieldId, fieldType: definition.fieldType, value: entry.value };
    if (!isWorkItemCustomFieldValue(candidate)) throw new CustomFieldValueError('Invalid custom field value.');
    const codes = new Set(definition.options.map((option) => option.code));
    const choices = definition.fieldType === 'single_select' ? [entry.value as string]
      : definition.fieldType === 'multi_select' ? (entry.value as string[]) : [];
    if (choices.some((choice) => !codes.has(choice))) throw new CustomFieldValueError('Unknown option for custom field.');
    resolved.push(candidate);
  }
  for (const definition of scoped) {
    if (definition.isRequired && !seen.has(definition.fieldId) && applies(definition)) {
      throw new CustomFieldValueError('A required custom field is missing.');
    }
  }
  return resolved;
}
