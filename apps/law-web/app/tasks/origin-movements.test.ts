import { describe, expect, it } from 'vitest';
import { movementLabel, movementsNote, movementWhen } from './origin-movements';

const item = { key: '332:x', code: 332, at: '2026-12-10T12:00:00.000Z', title: 'Concessão de liberdade', act: 'Decisão', expeditions: 0 };

describe('movimentação de origem', () => {
  it('mostra data, título, ato e se já tem expedição', () => {
    expect(movementLabel(item)).toMatch(/^10\/12\/2026,? 09:00 · Concessão de liberdade \(Decisão\)$/);
    expect(movementLabel({ ...item, at: '2026-12-10', title: 'Decisão', expeditions: 1 })).toBe('10/12/2026 · Decisão · já tem expedição');
    expect(movementWhen(null)).toBe('sem data');
  });
  it('explica quando não há movimentação', () => {
    expect(movementsNote({ data: { consultedAt: null, movements: [] }, isError: false })).toContain('ainda não trouxe');
    expect(movementsNote({ data: { consultedAt: '2026-12-10T12:00:00.000Z', movements: [] }, isError: false })).toContain('Nenhuma movimentação');
    expect(movementsNote({ isError: true })).toContain('Não foi possível');
  });
});
