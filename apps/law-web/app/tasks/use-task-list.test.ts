import type { LawTaskList } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { changedRows } from './use-task-list';

const listOf = (items: Array<{ id: string; updatedAt: string; spaceId?: string }>) => ({ items } as unknown as LawTaskList);

describe('changedRows', () => {
  it('marks rows with another updatedAt and rows that are new', () => {
    const before = listOf([{ id: 'a', updatedAt: '1' }, { id: 'b', updatedAt: '1' }]);
    const after = listOf([{ id: 'a', updatedAt: '1' }, { id: 'b', updatedAt: '2' }, { id: 'c', updatedAt: '1' }]);
    expect([...changedRows(before, after)].sort()).toEqual(['b', 'c']);
  });

  it('marks nothing when the same rows come back unchanged', () => {
    const rows = listOf([{ id: 'a', updatedAt: '1' }]);
    expect(changedRows(rows, listOf([{ id: 'a', updatedAt: '1' }])).size).toBe(0);
  });

  it('tells rows of two spaces apart when the list has every space of the unit (REI-830)', () => {
    const before = listOf([{ id: 'a', spaceId: 's1', updatedAt: '1' }, { id: 'a', spaceId: 's2', updatedAt: '1' }]);
    const after = listOf([{ id: 'a', spaceId: 's1', updatedAt: '1' }, { id: 'a', spaceId: 's2', updatedAt: '2' }]);
    expect([...changedRows(before, after, true)]).toEqual(['s2/a']);
  });
});
