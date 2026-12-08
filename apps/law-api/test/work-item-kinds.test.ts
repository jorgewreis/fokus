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

describe('custom fields by moment and condition', () => {
  const channelDefinitions: CustomFieldDefinitionForType[] = [
    { fieldId: 'canal', fieldType: 'single_select', isRequired: true, moment: 'complete', options: [{ code: 'pje' }, { code: 'malote' }, { code: 'email' }] },
    { fieldId: 'protocolo', fieldType: 'text', isRequired: true, moment: 'complete', options: [],
      visibleWhen: { connector: 'or', items: [{ fieldId: 'canal', test: 'equals', value: 'malote' }, { fieldId: 'canal', test: 'equals', value: 'pje' }] } },
    { fieldId: 'destinatario', fieldType: 'text', isRequired: true, moment: 'complete', options: [],
      visibleWhen: { fieldId: 'canal', test: 'equals', value: 'email' } },
    { fieldId: 'obs', fieldType: 'text', isRequired: false, options: [] },
  ];

  it('ignores completion fields while creating and creation fields while completing', () => {
    expect(resolveCustomFieldValues(channelDefinitions, [{ fieldId: 'obs', value: 'x' }])).toHaveLength(1);
    expect(() => resolveCustomFieldValues(channelDefinitions, [{ fieldId: 'canal', value: 'pje' }])).toThrow(CustomFieldValueError);
    expect(() => resolveCustomFieldValues(channelDefinitions, [{ fieldId: 'obs', value: 'x' }], 'complete')).toThrow(CustomFieldValueError);
  });

  it('requires the conditional field only when its or-condition holds', () => {
    expect(() => resolveCustomFieldValues(channelDefinitions, [{ fieldId: 'canal', value: 'malote' }], 'complete')).toThrow(CustomFieldValueError);
    expect(resolveCustomFieldValues(channelDefinitions, [
      { fieldId: 'canal', value: 'malote' }, { fieldId: 'protocolo', value: '123' }], 'complete')).toHaveLength(2);
    expect(() => resolveCustomFieldValues(channelDefinitions, [{ fieldId: 'canal', value: 'email' }], 'complete')).toThrow(CustomFieldValueError);
    expect(resolveCustomFieldValues(channelDefinitions, [
      { fieldId: 'canal', value: 'email' }, { fieldId: 'destinatario', value: 'a@b.c' }], 'complete')).toHaveLength(2);
  });

  it('refuses a field filled when its condition does not hold', () => {
    expect(() => resolveCustomFieldValues(channelDefinitions, [
      { fieldId: 'canal', value: 'email' }, { fieldId: 'destinatario', value: 'a@b.c' }, { fieldId: 'protocolo', value: '1' }], 'complete'))
      .toThrow(CustomFieldValueError);
  });

  it('reads creation values from the context when a completion condition depends on them', () => {
    const defs: CustomFieldDefinitionForType[] = [{ fieldId: 'laudo', fieldType: 'text', isRequired: true, moment: 'complete', options: [],
      visibleWhen: { fieldId: 'urgente', test: 'equals', value: true } }];
    expect(resolveCustomFieldValues(defs, [], 'complete', { urgente: false })).toEqual([]);
    expect(() => resolveCustomFieldValues(defs, [], 'complete', { urgente: true })).toThrow(CustomFieldValueError);
  });
});
