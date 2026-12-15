import { describe, expect, it } from 'vitest';
import { DEADLINE_ICON, DEADLINE_LABEL, deadlineState } from './deadline-state';

describe('deadlineState', () => {
  it('separates no prazo, prazo próximo, vencido e vencido há mais de 3 dias', () => {
    expect(deadlineState({ dueStatus: 'upcoming', daysUntilDue: 10 })).toBe('ok');
    expect(deadlineState({ dueStatus: 'upcoming', daysUntilDue: 3 })).toBe('near');
    expect(deadlineState({ dueStatus: 'today', daysUntilDue: 0 })).toBe('near');
    expect(deadlineState({ dueStatus: 'overdue', daysUntilDue: -1 })).toBe('overdue');
    expect(deadlineState({ dueStatus: 'overdue', daysUntilDue: -3 })).toBe('overdue');
    expect(deadlineState({ dueStatus: 'overdue', daysUntilDue: -4 })).toBe('severe');
  });

  it('marca concluído, cancelado e sem prazo definido', () => {
    expect(deadlineState({ dueStatus: 'closed', daysUntilDue: null, stageCategory: 'completed' })).toBe('closed');
    expect(deadlineState({ dueStatus: 'closed', daysUntilDue: null, stageCategory: 'cancelled' })).toBe('cancelled');
    expect(deadlineState({ dueStatus: 'upcoming', daysUntilDue: null })).toBe('none');
  });

  it('usa um ícone de calendário e um texto para cada estado', () => {
    expect(DEADLINE_ICON.severe).toEqual({ name: 'calendar-x-2', tone: 'danger', strong: true });
    expect(DEADLINE_ICON.none.name).toBe('calendar-off');
    expect(DEADLINE_ICON.cancelled.name).toBe('calendar-minus');
    // Cada estado tem um desenho próprio: a cor nunca é o único sinal.
    expect(new Set(Object.values(DEADLINE_ICON).map((icon) => icon.name)).size).toBe(Object.keys(DEADLINE_ICON).length);
    expect(DEADLINE_LABEL.severe).toBe('Vencido há mais de 3 dias');
  });
});
