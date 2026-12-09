/** Regras puras da configuração de espaços (REI-516): nomes, códigos e campos personalizados. */
import { LAW_FIELD_MOMENTS, isFieldCondition, type LawFieldCondition, type LawFieldMoment } from '@fokus/contracts';

export const STAGE_CATEGORIES = ['open', 'active'] as const;
export type ConfigurableStageCategory = (typeof STAGE_CATEGORIES)[number];

export const CUSTOM_FIELD_TYPES = ['text', 'integer', 'decimal', 'date', 'boolean', 'single_select', 'multi_select'] as const;
export type ConfigurableFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export interface FieldOptionInput { code: string; label: string }

export class SpaceConfigurationInvalidError extends Error {}

const CODE_PATTERN = /^[a-z][a-z0-9_]{1,79}$/;
const MAX_OPTIONS = 50;

export function requireCode(value: unknown, label: string): string {
  if (typeof value !== 'string' || !CODE_PATTERN.test(value)) {
    throw new SpaceConfigurationInvalidError(`${label} must start with a lowercase letter and use lowercase letters, digits or underscore (2 to 80 characters).`);
  }
  return value;
}

export function requireName(value: unknown, label: string, max = 120): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 1 || name.length > max) throw new SpaceConfigurationInvalidError(`${label} must have 1 to ${max} characters.`);
  return name;
}

export function requireStageCategory(value: unknown): ConfigurableStageCategory {
  if (!STAGE_CATEGORIES.includes(value as ConfigurableStageCategory)) {
    throw new SpaceConfigurationInvalidError('A new stage must be open or active; completion and cancellation are terminal stages.');
  }
  return value as ConfigurableStageCategory;
}

export function requireFieldType(value: unknown): ConfigurableFieldType {
  if (!CUSTOM_FIELD_TYPES.includes(value as ConfigurableFieldType)) throw new SpaceConfigurationInvalidError('Unknown field type.');
  return value as ConfigurableFieldType;
}

/** Só campos de escolha têm opções; cada opção tem código único e rótulo. */
export function requireFieldOptions(fieldType: ConfigurableFieldType, options: unknown): FieldOptionInput[] {
  const isChoice = fieldType === 'single_select' || fieldType === 'multi_select';
  if (!isChoice) {
    if (options !== undefined && options !== null && !(Array.isArray(options) && options.length === 0)) {
      throw new SpaceConfigurationInvalidError('Only select fields take options.');
    }
    return [];
  }
  if (!Array.isArray(options) || options.length < 1 || options.length > MAX_OPTIONS) {
    throw new SpaceConfigurationInvalidError(`A select field needs 1 to ${MAX_OPTIONS} options.`);
  }
  const codes = new Set<string>();
  return options.map((option) => {
    const code = requireCode((option as FieldOptionInput)?.code, 'Option code');
    const label = requireName((option as FieldOptionInput)?.label, 'Option label', 80);
    if (codes.has(code)) throw new SpaceConfigurationInvalidError('Option codes must be unique within a field.');
    codes.add(code);
    return { code, label };
  });
}

/** Nomes de campos e tipos aceitam no máximo uma vez cada item da lista. */
export function requireUniqueIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 64)) {
    throw new SpaceConfigurationInvalidError('Item type identifiers are invalid.');
  }
  return [...new Set(ids as string[])];
}

/** Momento em que o campo é pedido: ao criar a tarefa (padrão) ou ao concluí-la. */
export function requireFieldMoment(value: unknown): LawFieldMoment {
  if (value === undefined || value === null) return 'create';
  if (!(LAW_FIELD_MOMENTS as readonly unknown[]).includes(value)) throw new SpaceConfigurationInvalidError('Unknown field moment.');
  return value as LawFieldMoment;
}

/** Condição e/ou opcional; a existência dos campos citados é conferida contra o espaço, na gravação. */
export function requireFieldCondition(value: unknown): LawFieldCondition | null {
  if (value === undefined || value === null) return null;
  if (!isFieldCondition(value)) throw new SpaceConfigurationInvalidError('The field condition is malformed.');
  return value;
}

export interface TransitionPairInput { fromStageId: string; toStageId: string }

/**
 * Tabela de transições do fluxo, definida pela chefia (REI-662, pergunta 9): cada par dá uma saída
 * permitida. Regras: só etapas do próprio fluxo; sem laço; sem par repetido; etapa terminal não tem
 * saída (Cumprida não volta); toda etapa não terminal precisa ter pelo menos uma saída, para que
 * nenhum item fique parado sem caminho.
 */
export function requireTransitionTable(value: unknown, stages: ReadonlyArray<{ id: string; terminal: boolean }>): TransitionPairInput[] {
  if (!Array.isArray(value)) throw new SpaceConfigurationInvalidError('Transitions must be a list.');
  const known = new Map(stages.map((stage) => [stage.id, stage.terminal]));
  const seen = new Set<string>();
  const pairs: TransitionPairInput[] = [];
  for (const item of value) {
    const fromStageId = (item as { fromStageId?: unknown })?.fromStageId;
    const toStageId = (item as { toStageId?: unknown })?.toStageId;
    if (typeof fromStageId !== 'string' || typeof toStageId !== 'string') throw new SpaceConfigurationInvalidError('Each transition needs two stages.');
    if (!known.has(fromStageId) || !known.has(toStageId)) throw new SpaceConfigurationInvalidError('Transition refers to a stage outside this workflow.');
    if (fromStageId === toStageId) throw new SpaceConfigurationInvalidError('A stage cannot transition to itself.');
    if (known.get(fromStageId)) throw new SpaceConfigurationInvalidError('A terminal stage cannot have exits.');
    const key = `${fromStageId}>${toStageId}`;
    if (seen.has(key)) throw new SpaceConfigurationInvalidError('Duplicate transition.');
    seen.add(key);
    pairs.push({ fromStageId, toStageId });
  }
  for (const [stageId, terminal] of known) {
    if (!terminal && !pairs.some((pair) => pair.fromStageId === stageId)) {
      throw new SpaceConfigurationInvalidError('Every open stage needs at least one exit.');
    }
  }
  return pairs;
}
