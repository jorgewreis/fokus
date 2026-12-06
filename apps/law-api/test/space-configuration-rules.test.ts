import { describe, expect, it } from 'vitest';
import {
  requireCode, requireFieldOptions, requireName, requireStageCategory, requireUniqueIds,
  SpaceConfigurationInvalidError,
} from '../src/space-configuration-rules.js';

describe('space configuration codes and names', () => {
  it('accepts lowercase codes and rejects others', () => {
    expect(requireCode('tarefa_base', 'Code')).toBe('tarefa_base');
    expect(() => requireCode('Tarefa', 'Code')).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireCode('a', 'Code')).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireCode('1abc', 'Code')).toThrow(SpaceConfigurationInvalidError);
  });

  it('trims names and bounds their length', () => {
    expect(requireName('  Prazo  ', 'Name')).toBe('Prazo');
    expect(() => requireName('   ', 'Name')).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireName('x'.repeat(121), 'Name')).toThrow(SpaceConfigurationInvalidError);
  });
});

describe('new stages', () => {
  it('only open or active stages can be created', () => {
    expect(requireStageCategory('active')).toBe('active');
    expect(() => requireStageCategory('completed')).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireStageCategory('cancelled')).toThrow(SpaceConfigurationInvalidError);
  });
});

describe('custom field options', () => {
  it('requires options on select fields and none elsewhere', () => {
    expect(requireFieldOptions('single_select', [{ code: 'sim', label: 'Sim' }])).toEqual([{ code: 'sim', label: 'Sim' }]);
    expect(() => requireFieldOptions('multi_select', [])).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireFieldOptions('text', [{ code: 'sim', label: 'Sim' }])).toThrow(SpaceConfigurationInvalidError);
    expect(requireFieldOptions('text', undefined)).toEqual([]);
  });

  it('rejects duplicated option codes', () => {
    expect(() => requireFieldOptions('single_select', [{ code: 'a', label: 'A' }, { code: 'a', label: 'B' }]))
      .toThrow(SpaceConfigurationInvalidError);
  });
});

describe('item type identifiers', () => {
  it('removes duplicates and rejects empty identifiers', () => {
    expect(requireUniqueIds(['a', 'a', 'b'])).toEqual(['a', 'b']);
    expect(() => requireUniqueIds(['']) ).toThrow(SpaceConfigurationInvalidError);
  });
});
