import { describe, expect, it } from 'vitest';
import { overviewScope } from './overview-scope';

describe('overviewScope (REI-706)', () => {
  it('uses the whole query when everything is on the page', () => {
    expect(overviewScope(3, 3)).toEqual({ base: 3, partial: false, note: null });
  });
  it('bases the percentages on the page and says so when the query is longer than the page', () => {
    const scope = overviewScope(120, 50);
    expect(scope.partial).toBe(true);
    expect(scope.base).toBe(50);
    expect(scope.note).toBe('Indicadores de situação calculados sobre as 50 tarefas desta página; a consulta tem 120.');
  });
  it('uses singular forms and never divides by zero', () => {
    expect(overviewScope(2, 1).note).toBe('Indicadores de situação calculados sobre a 1 tarefa desta página; a consulta tem 2.');
    expect(overviewScope(0, 0)).toEqual({ base: 0, partial: false, note: null });
  });
});
