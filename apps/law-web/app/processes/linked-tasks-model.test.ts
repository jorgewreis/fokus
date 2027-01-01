import { describe, expect, it } from 'vitest';
import { linkedTaskDue, sortLinkedTasks } from './linked-tasks-model';

const row = (id: string, dueAt: string | null, dueStatus: 'overdue' | 'today' | 'upcoming' | 'closed', daysUntilDue: number | null, category: 'active' | 'completed' = 'active') =>
  ({ id, dueAt, dueStatus, daysUntilDue, stage: { category } });
const late = row('atrasada', '2026-12-10T15:00:00.000Z', 'overdue', -2);
const today = row('hoje', '2026-12-12T15:00:00.000Z', 'today', 0);
const next = row('futura', '2027-03-22T15:00:00.000Z', 'upcoming', 81);
const free = row('sem prazo', null, 'upcoming', null);
const done = row('concluída', '2027-01-13T15:00:00.000Z', 'closed', null, 'completed');
const older = row('concluída antes', '2027-01-07T15:00:00.000Z', 'closed', null, 'completed');

describe('tarefas do processo na ficha', () => {
  it('mostra as abertas pela urgência e depois as encerradas', () => {
    expect(sortLinkedTasks([older, free, done, next, today, late]).map((item) => item.id)).toEqual(['atrasada', 'hoje', 'futura', 'sem prazo', 'concluída', 'concluída antes']);
  });
  it('diz o que a data significa', () => {
    expect([late, today, next, free, done].map(linkedTaskDue)).toEqual([
      'venceu em 10/12/2026, há 2 dias', 'vence hoje, 12/12/2026', 'vence em 22/03/2027, em 81 dias', 'sem prazo', 'prazo era 13/01/2027']);
    expect(linkedTaskDue({ ...next, doubledTerm: 'public_defender' })).toBe('vence em 22/03/2027 (em dobro), em 81 dias');
  });
});
