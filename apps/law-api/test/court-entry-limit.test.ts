import { describe, expect, it } from 'vitest';
import { entriesToKeep, isFreshEntry, movementTitles, newestEntries } from '../src/court-consultations.js';
import { idleOf, movementTreeOf } from '../src/idle-processes.js';
import { DEFAULT_ALERT_LIMITS } from '@fokus/contracts';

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

describe('o que os processos parados precisam fica guardado além do limite (revisão do PR 869)', () => {
  const tree = movementTreeOf([{ code: 3, parentCode: null }, { code: 25, parentCode: null }, { code: 898, parentCode: 25 }, { code: 14974, parentCode: null }, { code: 60, parentCode: null }]);
  const day = (index: number) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
  const clerk = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ date: day(from + index), title: `Expedição de documento ${from + index}`, code: 60, at: null }));
  const context = { tree, limits: { ...DEFAULT_ALERT_LIMITS }, today: day(300), zone: 'America/Bahia' };

  it('guarda o último ato do juiz que ficaria de fora, e os dias parados contam dele', () => {
    const all = [{ date: day(0), title: 'Decisão antiga', code: 3, at: null }, { date: day(5), title: 'Decisão', code: 3, at: null }, ...clerk(10, 200)];
    const kept = entriesToKeep(all, 200, tree);
    expect(kept).toHaveLength(201);
    expect(kept[0]!.title).toBe('Decisão');
    expect(idleOf({ manualSituation: null, manualAct: null, entries: kept }, context)).toMatchObject({ state: 'counted', since: day(5), basis: 'datajud' });
    // Só com os mais recentes, a conta partiria do primeiro andamento guardado e sairia menor.
    expect(idleOf({ manualSituation: null, manualAct: null, entries: newestEntries(all, 200) }, context)).toMatchObject({ since: day(10), basis: 'first_movement' });
  });

  it('guarda a suspensão que ficaria de fora, e o processo segue pausado', () => {
    const all = [{ date: day(2), title: 'Suspensão do processo', code: 898, at: null }, ...clerk(10, 205)];
    const kept = entriesToKeep(all, 200, tree);
    expect(kept).toHaveLength(201);
    expect(idleOf({ manualSituation: null, manualAct: null, entries: kept }, context)).toMatchObject({ state: 'paused', pause: 'suspended' });
  });

  it('a suspensão que também é ato do juiz não dispensa o levantamento posterior, e o processo volta a contar', () => {
    const judged = movementTreeOf([{ code: 3, parentCode: null }, { code: 25, parentCode: 3 }, { code: 898, parentCode: 25 }, { code: 14974, parentCode: null }, { code: 60, parentCode: null }]);
    const all = [{ date: day(1), title: 'Suspensão do processo', code: 898, at: null }, { date: day(4), title: 'Levantamento da suspensão', code: 14974, at: null }, ...clerk(10, 200)];
    const kept = entriesToKeep(all, 200, judged);
    expect(kept.slice(0, 2).map((item) => item.code)).toEqual([898, 14974]);
    expect(kept).toHaveLength(202);
    expect(idleOf({ manualSituation: null, manualAct: null, entries: kept }, { ...context, tree: judged })).toMatchObject({ state: 'counted', since: day(1), basis: 'datajud', pause: null });
  });

  it('não guarda nada além do limite quando os mais recentes já trazem o ato e a pausa, nem abaixo do limite', () => {
    const recent = [{ date: day(1), title: 'Suspensão do processo', code: 898, at: null }, { date: day(2), title: 'Decisão', code: 3, at: null },
      ...clerk(10, 198), { date: day(250), title: 'Levantamento da suspensão', code: 14974, at: null }, { date: day(251), title: 'Decisão', code: 3, at: null }];
    expect(entriesToKeep(recent, 200, tree)).toEqual(newestEntries(recent, 200));
    expect(entriesToKeep(clerk(0, 3), 200, tree)).toHaveLength(3);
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
