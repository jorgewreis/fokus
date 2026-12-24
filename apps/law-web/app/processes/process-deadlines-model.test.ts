import { describe, expect, it } from 'vitest';
import type { LawTaskListRow } from '@fokus/contracts';
import { deadlinesCountText, processDeadlinesFromTasks, dueStatusLabels } from './process-deadlines-model';

const row = (overrides: Partial<LawTaskListRow> & Pick<LawTaskListRow, 'id' | 'dueAt' | 'dueStatus'>): LawTaskListRow => ({
  spaceId: 'space', expeditionId: null, cnj: '0000001-59.2026.8.05.0001', title: 'Tarefa sintética',
  type: { code: 't', name: 'Tipo' }, stage: { code: 'open', name: 'Aberta', category: 'open' },
  nextStages: [], assignee: null, assignmentPending: false, allowSelfClaimWhenAllocated: false,
  daysUntilDue: 0, priority: 'medium', legalPriorities: [], confidentialityLevel: 0,
  updatedAt: '2026-12-16T12:00:00.000Z', ranking: { score: 0, criteria: [] }, document: null,
  ...overrides,
});

describe('prazos da agenda na ficha (REI-862)', () => {
  it('conta e rótulos', () => {
    expect(deadlinesCountText(1)).toBe('1 prazo');
    expect(deadlinesCountText(3)).toBe('3 prazos');
    expect(dueStatusLabels.overdue).toMatch(/Atrasado/i);
  });

  it('mantém só abertas com prazo e ordena atrasada → hoje → a vencer', () => {
    const listed = processDeadlinesFromTasks([
      row({ id: 'u', dueAt: '2026-12-20T15:00:00.000Z', dueStatus: 'upcoming', daysUntilDue: 3 }),
      row({ id: 'c', dueAt: '2026-12-10T15:00:00.000Z', dueStatus: 'closed', stage: { code: 'done', name: 'Concluída', category: 'completed' } }),
      row({ id: 'o', dueAt: '2026-12-14T15:00:00.000Z', dueStatus: 'overdue', daysUntilDue: -2 }),
      row({ id: 't', dueAt: '2026-12-16T15:00:00.000Z', dueStatus: 'today', daysUntilDue: 0 }),
      row({ id: 'n', dueAt: null, dueStatus: 'upcoming', daysUntilDue: null }),
    ]);
    expect(listed.map((item) => item.id)).toEqual(['o', 't', 'u']);
  });
});
