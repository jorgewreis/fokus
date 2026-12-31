import { describe, expect, it } from 'vitest';
import { completeEvents, currentCustody, newEvent, shownEvent } from '../src/custody-events.js';

const custody = { type: 'preventive', startedOn: '2026-08-26', reviewBaseOn: '2026-11-23', facility: 'Unidade Fictícia' } as const;

describe('histórico da prisão', () => {
  it('monta as linhas da prisão registrada antes do histórico, sem mudar o que vale', () => {
    const events = completeEvents(custody, []);
    expect(events.map(({ kind, on, type }) => [kind, on, type])).toEqual([['start', '2026-08-26', 'preventive'], ['earlier', '2026-11-23', null]]);
    expect(currentCustody(events)).toEqual(custody);
    expect(events.map((event) => shownEvent(event).removable)).toEqual([false, false]);
    expect(completeEvents({ ...custody, reviewBaseOn: custody.startedOn }, [])).toHaveLength(1);
  });

  it('recalcula tipo, local e revisão, seja qual for a ordem do registro', () => {
    const start = newEvent({ id: 'a', kind: 'start', on: '2026-08-26', type: 'flagrante' });
    const kept = newEvent({ id: 'b', kind: 'review_kept', on: '2026-11-23', restartsReview: true });
    const moved = newEvent({ id: 'c', kind: 'transfer', on: '2026-09-03', facility: 'Outra Unidade' });
    const converted = newEvent({ id: 'd', kind: 'conversion', on: '2026-08-26', type: 'preventive', restartsReview: true });
    expect(currentCustody([start])).toEqual({ type: 'flagrante', startedOn: '2026-08-26', reviewBaseOn: '2026-08-26', facility: null });
    expect(currentCustody([kept, converted, moved, start])).toEqual({ type: 'preventive', startedOn: '2026-08-26', reviewBaseOn: '2026-11-23', facility: 'Outra Unidade' });
    expect(currentCustody([converted, moved, start]).reviewBaseOn).toBe('2026-08-26');
  });

  it('completa a data que uma versão anterior tenha gravado só na prisão', () => {
    const stored = [newEvent({ id: 'a', kind: 'start', on: '2026-08-26', type: 'preventive' })];
    expect(completeEvents(custody, stored).map((event) => event.kind)).toEqual(['start', 'earlier']);
    expect(completeEvents(custody, [...stored, newEvent({ id: 'b', kind: 'review_kept', on: '2026-11-23', restartsReview: true })]).map((event) => event.kind)).toEqual(['start', 'review_kept']);
  });
});
