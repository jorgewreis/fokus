import { describe, expect, it } from 'vitest';
import { isFreshEntry, movementTitles, newestEntries } from '../src/court-consultations.js';

const entry = (date: string | null, title = date ?? 'sem data', at: string | null = null) => ({ date, title, at });

describe('limite de andamentos guardados por consulta (REI-895)', () => {
  it('guarda os mais recentes, em qualquer ordem da fonte, sem reordenar', () => {
    expect(newestEntries([entry('2026-01-01'), entry('2026-03-01'), entry(null), entry('2026-02-01')], 2).map((item) => item.title)).toEqual(['2026-03-01', '2026-02-01']);
    expect(newestEntries([entry('2026-02-01'), entry('2026-01-01')], 5).map((item) => item.title)).toEqual(['2026-02-01', '2026-01-01']);
    // No mesmo dia, a hora decide.
    expect(newestEntries([entry('2026-02-01', 'cedo', '2026-02-01T09:00:00.000Z'), entry('2026-02-01', 'tarde', '2026-02-01T18:00:00.000Z')], 1).map((item) => item.title)).toEqual(['tarde']);
  });

  it('num resultado cortado, só conta como movimentação o que é próximo da consulta anterior em diante', () => {
    const consulted = new Date('2026-12-20T12:00:00Z');
    expect(isFreshEntry(entry('2026-06-01'), true, consulted)).toBe(false);
    expect(isFreshEntry(entry('2026-12-05'), true, consulted)).toBe(true);
    expect(isFreshEntry(entry('2026-06-01'), false, consulted)).toBe(true);
    expect(isFreshEntry(entry('2026-06-01'), true, null)).toBe(true);
  });
});

describe('títulos que decidem o setor (REI-932)', () => {
  const acts = ['Despacho', 'Conclusão'];
  const at = (title: string, moment: string | null) => ({ date: moment?.slice(0, 10) ?? null, title, ...(moment && moment.length > 10 ? { at: moment } : {}) });

  it('traz o mais recente primeiro, qualquer que seja a ordem da fonte', () => {
    expect(movementTitles([at('Conclusão', '2026-12-01'), at('Despacho', '2026-12-05')], () => true, acts)).toEqual(['Despacho', 'Conclusão']);
  });

  it('deixa de fora o andamento atrasado, anterior a um ato já conhecido', () => {
    const known = at('Despacho', '2026-12-05T10:00:00.000Z');
    const late = at('Conclusão', '2026-12-05T09:00:00.000Z');
    const newer = at('Conclusão', '2026-12-05T18:00:00.000Z');
    expect(movementTitles([late, known], (entry) => entry !== known, acts)).toEqual([]);
    expect(movementTitles([newer, known], (entry) => entry !== known, acts)).toEqual(['Conclusão']);
    // Sem data não há como dizer que é antigo, e o que já era conhecido sem citar ato não conta.
    expect(movementTitles([at('Conclusão', null), known], (entry) => entry !== known, acts)).toEqual(['Conclusão']);
    const petition = at('Juntada de petição', '2026-12-09');
    expect(movementTitles([at('Despacho', '2026-12-08'), petition], (entry) => entry !== petition, acts)).toEqual(['Despacho']);
  });
});
