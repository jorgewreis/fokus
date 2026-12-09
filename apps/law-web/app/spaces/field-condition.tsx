'use client';

import { evaluateFieldCondition, LAW_FIELD_CONDITION_MAX_DEPTH, type LawFieldCondition } from '@fokus/contracts';
import { StreamIcon } from '../stream-icon';

/** Campo como o construtor o vê: o que basta para citar numa condição e para compor a prévia. */
export interface ConditionField {
  id: string;
  name: string;
  fieldType: string;
  isRequired?: boolean;
  options: ReadonlyArray<{ code: string; label: string }>;
}

type Group = Extract<LawFieldCondition, { connector: 'and' | 'or' }>;
type Path = readonly number[];

const isGroup = (node: LawFieldCondition): node is Group => 'connector' in node;
const connectorLabel = { and: 'e', or: 'ou' } as const;

const valueLabel = (field: ConditionField | undefined, value: unknown): string => {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return field?.options.find((option) => option.code === value)?.label ?? String(value);
};

/** A condição como frase, com os conectores "e" e "ou" e parênteses nos grupos aninhados. */
export function describeCondition(node: LawFieldCondition, fields: readonly ConditionField[], nested = false): string {
  if (isGroup(node)) {
    const text = node.items.map((item) => describeCondition(item, fields, true)).join(` ${connectorLabel[node.connector]} `);
    return nested && node.items.length > 1 ? `(${text})` : text;
  }
  const field = fields.find((item) => item.id === node.fieldId);
  const name = field?.name ?? 'campo removido';
  if (node.test === 'filled') return `${name} preenchido`;
  if (node.test === 'empty') return `${name} vazio`;
  return `${name} ${node.test === 'equals' ? '=' : '≠'} ${valueLabel(field, node.value)}`;
}

const updateAt = (node: LawFieldCondition, path: Path, change: (target: LawFieldCondition) => LawFieldCondition | null): LawFieldCondition | null => {
  if (path.length === 0) return change(node);
  if (!isGroup(node)) return node;
  const [index, ...rest] = path;
  const items = node.items.flatMap((item, position) => {
    if (position !== index) return [item];
    const next = updateAt(item, rest, change);
    return next ? [next] : [];
  });
  return items.length ? { ...node, items } : null;
};

const newLeaf = (fields: readonly ConditionField[]): LawFieldCondition => {
  const first = fields[0];
  const value = first?.fieldType === 'boolean' ? true : first?.options[0]?.code ?? '';
  return { fieldId: first?.id ?? '', test: 'equals', value };
};

/** Editor da árvore e/ou: clique no conector para alternar entre "e" e "ou"; grupos aninhados até o limite do contrato. */
export function ConditionEditor({ value, onChange, fields, disabled }: {
  value: LawFieldCondition | null;
  onChange: (next: LawFieldCondition | null) => void;
  fields: readonly ConditionField[];
  disabled?: boolean;
}) {
  if (fields.length === 0) return <p className="spaces-muted">Cadastre outro campo para poder condicionar este.</p>;
  if (!value) {
    return <button type="button" className="spaces-add" disabled={disabled} onClick={() => onChange({ connector: 'and', items: [newLeaf(fields)] })}><StreamIcon name="Add-Square--Streamline-Ultimate.png" /> Condição</button>;
  }
  // A raiz precisa ser um grupo para o editor oferecer o conector; uma condição solta vira um grupo "e" de um item.
  const root: Group = isGroup(value) ? value : { connector: 'and', items: [value] };
  const edit = (path: Path, change: (target: LawFieldCondition) => LawFieldCondition | null) => onChange(updateAt(root, path, change));

  const renderNode = (node: LawFieldCondition, path: Path, depth: number) => {
    if (isGroup(node)) {
      return (
        <div className={depth === 1 ? 'cond-group' : 'cond-group cond-group--nested'} role="group" aria-label={`Grupo ${depth}`} key={path.join('.')}>
          {node.items.map((item, index) => (
            <div className="cond-line" key={index}>
              {index > 0 ? (
                <button type="button" className={`cond-op cond-op--${node.connector}`} disabled={disabled}
                  aria-label={`Conector ${connectorLabel[node.connector]}; alternar`}
                  onClick={() => edit(path, (target) => isGroup(target) ? { ...target, connector: target.connector === 'and' ? 'or' : 'and' } : target)}>
                  {connectorLabel[node.connector]}
                </button>
              ) : <span className="cond-op cond-op--first">Quando</span>}
              {renderNode(item, [...path, index], depth + 1)}
            </div>
          ))}
          <div className="cond-actions">
            <button type="button" disabled={disabled}
              onClick={() => edit(path, (target) => isGroup(target) ? { ...target, items: [...target.items, newLeaf(fields)] } : target)}><StreamIcon name="Add-Square--Streamline-Ultimate.png" /> Condição</button>
            {depth < LAW_FIELD_CONDITION_MAX_DEPTH ? (
              <button type="button" disabled={disabled}
                onClick={() => edit(path, (target) => isGroup(target)
                  ? { ...target, items: [...target.items, { connector: target.connector === 'and' ? 'or' : 'and', items: [newLeaf(fields)] }] } : target)}>+ Grupo</button>
            ) : null}
          </div>
        </div>
      );
    }
    const field = fields.find((item) => item.id === node.fieldId) ?? fields[0];
    const choice = field?.fieldType === 'single_select' || field?.fieldType === 'multi_select';
    return (
      <span className="cond-leaf" key={path.join('.')}>
        <select aria-label="Campo da condição" value={node.fieldId} disabled={disabled}
          onChange={(event) => edit(path, () => { const next = fields.find((item) => item.id === event.target.value); return next ? newLeafFor(next) : node; })}>
          {fields.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select aria-label="Teste da condição" value={node.test} disabled={disabled}
          onChange={(event) => edit(path, () => event.target.value === 'filled' || event.target.value === 'empty'
            ? { fieldId: node.fieldId, test: event.target.value }
            : { fieldId: node.fieldId, test: event.target.value as 'equals' | 'not_equals', value: node.value ?? '' })}>
          <option value="equals">é</option><option value="not_equals">não é</option><option value="filled">está preenchido</option><option value="empty">está vazio</option>
        </select>
        {node.test === 'equals' || node.test === 'not_equals' ? (
          choice ? (
            <select aria-label="Valor da condição" value={String(node.value)} disabled={disabled}
              onChange={(event) => edit(path, () => ({ ...node, value: event.target.value }))}>
              {field?.options.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
            </select>
          ) : field?.fieldType === 'boolean' ? (
            <select aria-label="Valor da condição" value={String(node.value)} disabled={disabled}
              onChange={(event) => edit(path, () => ({ ...node, value: event.target.value === 'true' }))}>
              <option value="true">Sim</option><option value="false">Não</option>
            </select>
          ) : (
            <input aria-label="Valor da condição" value={String(node.value)} disabled={disabled}
              onChange={(event) => edit(path, () => ({ ...node, value: field && ['integer', 'decimal'].includes(field.fieldType) && event.target.value !== '' && !Number.isNaN(Number(event.target.value)) ? Number(event.target.value) : event.target.value }))} />
          )
        ) : null}
        <button type="button" className="cond-remove" aria-label="Remover condição" disabled={disabled}
          onClick={() => edit(path, () => null)}><StreamIcon name="Remove-Square--Streamline-Ultimate.png" /></button>
      </span>
    );
  };

  return (
    <div className="cond-editor">
      {renderNode(root, [], 1)}
      <p className="cond-sentence">Lido como: <strong>{describeCondition(root, fields)}</strong></p>
    </div>
  );
}

function newLeafFor(field: ConditionField): LawFieldCondition {
  return { fieldId: field.id, test: 'equals', value: field.fieldType === 'boolean' ? true : field.options[0]?.code ?? '' };
}

/** Prévia ao vivo: o formulário do momento, com os campos que a condição deixa aparecer diante de valores de exemplo. */
export function FieldFormPreview({ title, fields, conditions, values, onChange }: {
  title: string;
  fields: readonly ConditionField[];
  conditions: Readonly<Record<string, LawFieldCondition | null>>;
  values: Readonly<Record<string, unknown>>;
  onChange: (fieldId: string, value: unknown) => void;
}) {
  return (
    <div className="cond-preview" aria-label={title}>
      {fields.length === 0 ? <p className="spaces-muted">Nenhum campo neste momento.</p> : null}
      {fields.map((field) => {
        const shown = evaluateFieldCondition(conditions[field.id], values);
        const choice = field.fieldType === 'single_select';
        return (
          <label key={field.id} className={shown ? '' : 'is-hidden'}>
            <span>{field.name}{field.isRequired && shown ? ' *' : ''}{conditions[field.id] && shown ? <em> · apareceu pela condição</em> : null}{!shown ? <em> · oculto pela condição</em> : null}</span>
            {choice ? (
              <select value={String(values[field.id] ?? '')} onChange={(event) => onChange(field.id, event.target.value)}>
                <option value="">—</option>
                {field.options.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
            ) : field.fieldType === 'boolean' ? (
              <select value={values[field.id] === undefined ? '' : String(values[field.id])}
                onChange={(event) => onChange(field.id, event.target.value === '' ? undefined : event.target.value === 'true')}>
                <option value="">—</option><option value="true">Sim</option><option value="false">Não</option>
              </select>
            ) : (
              <input value={String(values[field.id] ?? '')} onChange={(event) => onChange(field.id, event.target.value)} />
            )}
          </label>
        );
      })}
    </div>
  );
}
