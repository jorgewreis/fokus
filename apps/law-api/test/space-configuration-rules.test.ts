import { describe, expect, it } from 'vitest';
import {
  requireCode, requireName, requireStageCategory, requireTransitionTable,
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

describe('transition table', () => {
  const stages = [
    { id: 'open', terminal: false },
    { id: 'doing', terminal: false },
    { id: 'done', terminal: true },
  ];
  const pair = (fromStageId: string, toStageId: string) => ({ fromStageId, toStageId });

  it('accepts a table where every open stage has an exit and terminals have none', () => {
    expect(requireTransitionTable([pair('open', 'doing'), pair('doing', 'done')], stages)).toHaveLength(2);
  });

  it('rejects exits from terminal stages, self loops, duplicates and foreign stages', () => {
    expect(() => requireTransitionTable([pair('open', 'doing'), pair('doing', 'done'), pair('done', 'open')], stages)).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireTransitionTable([pair('open', 'open'), pair('open', 'doing'), pair('doing', 'done')], stages)).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireTransitionTable([pair('open', 'doing'), pair('open', 'doing'), pair('doing', 'done')], stages)).toThrow(SpaceConfigurationInvalidError);
    expect(() => requireTransitionTable([pair('open', 'other'), pair('doing', 'done')], stages)).toThrow(SpaceConfigurationInvalidError);
  });

  it('requires every open stage to keep a way forward', () => {
    expect(() => requireTransitionTable([pair('open', 'doing')], stages)).toThrow(SpaceConfigurationInvalidError);
  });
});
