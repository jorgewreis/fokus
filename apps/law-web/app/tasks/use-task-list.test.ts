import type { LawTaskList } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { changedRows } from './use-task-list';

const listOf = (items: Array<{ id: string; updatedAt: string }>) => ({ items } as unknown as LawTaskList);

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
});
