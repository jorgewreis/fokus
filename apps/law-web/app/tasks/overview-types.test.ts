import type { LawTaskListGroup } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { deadlinesSummary, expeditionTypes } from './overview-types';

const group = (id: string | null, title: string | null, progress: number, overdue = 0) =>
  ({ expeditionId: id, spaceId: 's', title, progress, overdue, dueToday: 0, total: 1, origin: null, createdAt: null, document: null, step: null }) as LawTaskListGroup;
const row = (expeditionId: string | null, dueAt: string | null, dueStatus: 'upcoming' | 'closed' = 'upcoming') => ({ expeditionId, spaceId: 's', dueAt, dueStatus });

describe('painel de Expedições', () => {
  it('junta as expedições de mesmo nome, com a média e o próximo vencimento', () => {
    expect(expeditionTypes([group('a', 'Carta Recebida', 25), group('b', 'Carta Recebida', 0, 1), group('c', 'Carta Expedida', 60), group(null, null, 0)], [
      row('a', '2027-01-27T15:00:00.000Z'), row('b', '2027-01-20T15:00:00.000Z'), row('b', '2026-12-01T15:00:00.000Z', 'closed'), row('c', '2027-03-22T15:00:00.000Z'), row(null, '2026-12-31T15:00:00.000Z')]))
      .toEqual([
        { title: 'Carta Recebida', count: 2, late: 1, progress: 13, nextDueAt: '2027-01-20T15:00:00.000Z' },
        { title: 'Carta Expedida', count: 1, late: 0, progress: 60, nextDueAt: '2027-03-22T15:00:00.000Z' },
      ]);
  });
  it('resume os prazos sem somar zeros', () => {
    expect(deadlinesSummary(0, 0, 0)).toBe('Nenhuma tarefa vencida nem vencendo hoje.');
    expect(deadlinesSummary(1, 0, 1)).toBe('1 tarefa vencida, em 1 expedição. Nenhuma vence hoje.');
    expect(deadlinesSummary(3, 2, 0)).toBe('3 tarefas vencidas. 2 vencem hoje.');
    expect(deadlinesSummary(0, 1, 0)).toBe('Nenhuma tarefa vencida. 1 vence hoje.');
  });
});
