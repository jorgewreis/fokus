import { describe, expect, it } from 'vitest';
import { movementKey, suggestPairs } from '../src/movement-links.js';

const codes = new Map([['t-conclusao', new Set([51])], ['t-despacho', new Set([11010])]]);

describe('suggestPairs', () => {
  it('pareia movimento e tarefa concluída do mesmo tipo e do mesmo dia na unidade', () => {
    const entries = [{ code: 51, at: '2026-12-03T14:20:00.000Z', date: '2026-12-03', title: 'Conclusão' }];
    const tasks = [{ id: 'a', typeId: 't-conclusao', completedAt: '2026-12-03T14:05:00.000Z' }];
    const pairs = suggestPairs(entries, tasks, codes, new Set(), new Set());
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ key: movementKey(entries[0]), task: { id: 'a' } });
  });

  it('usa o dia de Salvador, não o de UTC', () => {
    // 01:30 UTC de 04/12 ainda é 22:30 de 03/12 em Salvador
    const entries = [{ code: 51, at: '2026-12-04T01:30:00.000Z', date: '2026-12-04', title: 'Conclusão' }];
    const tasks = [{ id: 'a', typeId: 't-conclusao', completedAt: '2026-12-03T20:00:00.000Z' }];
    expect(suggestPairs(entries, tasks, codes, new Set(), new Set())).toHaveLength(1);
  });

  it('ignora tipo diferente, dia diferente, movimento ou tarefa já vinculados', () => {
    const entries = [{ code: 51, at: '2026-12-03T14:20:00.000Z', date: '2026-12-03', title: 'Conclusão' }];
    const base = { typeId: 't-conclusao', completedAt: '2026-12-03T14:05:00.000Z' };
    expect(suggestPairs(entries, [{ id: 'a', typeId: 't-despacho', completedAt: base.completedAt }], codes, new Set(), new Set())).toHaveLength(0);
    expect(suggestPairs(entries, [{ id: 'a', typeId: base.typeId, completedAt: '2026-12-02T14:05:00.000Z' }], codes, new Set(), new Set())).toHaveLength(0);
    expect(suggestPairs(entries, [{ id: 'a', ...base }], codes, new Set([movementKey(entries[0])!]), new Set())).toHaveLength(0);
    expect(suggestPairs(entries, [{ id: 'a', ...base }], codes, new Set(), new Set(['a']))).toHaveLength(0);
  });

  it('cada tarefa entra num só par e vence a conclusão mais próxima', () => {
    const entries = [
      { code: 51, at: '2026-12-03T14:00:00.000Z', date: '2026-12-03', title: 'Conclusão' },
      { code: 51, at: '2026-12-03T18:00:00.000Z', date: '2026-12-03', title: 'Conclusão' },
    ];
    const tasks = [{ id: 'a', typeId: 't-conclusao', completedAt: '2026-12-03T13:50:00.000Z' }];
    const pairs = suggestPairs(entries, tasks, codes, new Set(), new Set());
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.entry.at).toBe('2026-12-03T14:00:00.000Z');
  });
});
