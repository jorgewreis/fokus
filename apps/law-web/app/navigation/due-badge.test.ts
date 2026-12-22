import { describe, expect, it } from 'vitest';
import { dueBadge } from './due-badge';

describe('selo de prazos do menu (REI-897)', () => {
  it('conta os prazos do dia e só sem nenhum passa aos próximos', () => {
    expect(dueBadge(3, 8)).toEqual({ kind: 'today', value: 3, label: '3 prazos vencem hoje' });
    expect(dueBadge(0, 5)).toEqual({ kind: 'soon', value: 5, label: '5 prazos vencem nos próximos 5 dias' });
  });

  it('usa o singular e não mostra zero', () => {
    expect(dueBadge(1, 1)?.label).toBe('1 prazo vence hoje');
    expect(dueBadge(0, 1)?.label).toBe('1 prazo vence nos próximos 5 dias');
    expect(dueBadge(0, 0)).toBeNull();
  });
});
