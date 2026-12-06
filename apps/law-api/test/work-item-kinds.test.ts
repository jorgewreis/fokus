import { describe, expect, it } from 'vitest';
import { CustomFieldValueError, isTaskKindCode, resolveCustomFieldValues, type CustomFieldDefinitionForType } from '../src/work-item-kinds.js';

const definitions: CustomFieldDefinitionForType[] = [
  { fieldId: 'f-text', fieldType: 'text', isRequired: true, options: [] },
  { fieldId: 'f-int', fieldType: 'integer', isRequired: false, options: [] },
  { fieldId: 'f-choice', fieldType: 'single_select', isRequired: false, options: [{ code: 'a' }, { code: 'b' }] },
  { fieldId: 'f-many', fieldType: 'multi_select', isRequired: false, options: [{ code: 'x' }] },
];

describe('task kinds (REI-566)', () => {
  it('treats every item type except expedition and determination as a task', () => {
    expect(isTaskKindCode('task')).toBe(true);
    expect(isTaskKindCode('diligencia')).toBe(true);
    expect(isTaskKindCode('expedition')).toBe(false);
    expect(isTaskKindCode('determination')).toBe(false);
  });
});

describe('custom field values on creation', () => {
  it('accepts linked fields with the value format and options of their definition', () => {
    expect(resolveCustomFieldValues(definitions, [
      { fieldId: 'f-text', value: 'Sintético' },
      { fieldId: 'f-int', value: 3 },
      { fieldId: 'f-choice', value: 'b' },
      { fieldId: 'f-many', value: ['x'] },
    ])).toHaveLength(4);
  });

  it('refuses a field that is not linked to the item type', () => {
    expect(() => resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: 'x' }, { fieldId: 'other', value: 1 }]))
      .toThrow(CustomFieldValueError);
  });

  it('refuses a value of the wrong format, an unknown option and a repeated field', () => {
    expect(() => resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: 'x' }, { fieldId: 'f-int', value: '3' }]))
      .toThrow(CustomFieldValueError);
    expect(() => resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: 'x' }, { fieldId: 'f-choice', value: 'z' }]))
      .toThrow(CustomFieldValueError);
    expect(() => resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: 'x' }, { fieldId: 'f-int', value: 1 }, { fieldId: 'f-int', value: 2 }]))
      .toThrow(CustomFieldValueError);
  });

  it('requires a required field and treats an empty value as missing', () => {
    expect(() => resolveCustomFieldValues(definitions, [])).toThrow(CustomFieldValueError);
    expect(() => resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: '' }])).toThrow(CustomFieldValueError);
    expect(resolveCustomFieldValues(definitions, [{ fieldId: 'f-text', value: 'ok' }, { fieldId: 'f-int', value: null }])).toHaveLength(1);
  });
});
