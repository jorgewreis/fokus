import { describe, expect, it } from 'vitest';
import { actDay, actReason, actsNote } from './process-acts-model';

const act = (at: string | null, title = 'Decisão') => ({ key: 'k', at, title, act: null });

describe('motivo da inclusão a partir do ato do processo', () => {
  it('guarda o ato e o dia no fuso da vara', () => {
    // 01h em UTC ainda é o dia anterior na Bahia.
    expect(actReason(act('2026-12-11T01:00:00.000Z'))).toBe('Decisão, de 10/12/2026');
    expect(actDay(act('2026-12-05'))).toBe('2026-12-05');
    expect(actReason(act(null))).toBe('Decisão');
    expect(actReason(act('2026-12-05', 'x'.repeat(500))).length).toBeLessThanOrEqual(200);
  });
  it('explica a falta dos atos', () => {
    expect(actsNote({ consultedAt: null, acts: [] }, false)).toContain('ainda não trouxe');
    expect(actsNote({ consultedAt: '2026-12-01T00:00:00.000Z', acts: [act(null)] }, false)).toBe('');
    expect(actsNote(undefined, true)).toContain('Não foi possível');
  });
});
