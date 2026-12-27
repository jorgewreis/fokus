'use client';

import type { LawControlListField, LawControlListValues } from '@fokus/contracts';
import { useState } from 'react';

function FieldInput({ field, value, onChange }: { field: LawControlListField; value: string | boolean | null; onChange: (value: string | boolean | null) => void }) {
  if (field.type === 'boolean') {
    return <label>{field.label}<select value={value === null ? '' : value ? 'sim' : 'nao'} onChange={(event) => onChange(event.target.value === '' ? null : event.target.value === 'sim')}><option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option></select></label>;
  }
  const text = typeof value === 'string' ? value : '';
  if (field.type === 'option') {
    const options = text && !field.options.includes(text) ? [text, ...field.options] : field.options;
    return <label>{field.label}<select value={text} onChange={(event) => onChange(event.target.value || null)}><option value="">Não informado</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
  }
  return <label>{field.label}<input type={field.type === 'date' ? 'date' : 'text'} maxLength={field.type === 'text' ? 200 : undefined} value={text} onChange={(event) => onChange(event.target.value || null)} /></label>;
}

/** Valores das colunas próprias da lista e os campos que os editam: na inclusão, na alteração e na conclusão da tarefa que alimenta a lista. */
export function useFieldValues(fields: readonly LawControlListField[], initial: LawControlListValues = {}) {
  const [values, setValues] = useState<LawControlListValues>(initial);
  const inputs = fields.map((field) => <FieldInput key={field.id} field={field} value={values[field.id] ?? null} onChange={(value) => setValues((current) => ({ ...current, [field.id]: value }))} />);
  return { values: Object.fromEntries(fields.map((field) => [field.id, values[field.id] ?? null])) as LawControlListValues, inputs };
}
