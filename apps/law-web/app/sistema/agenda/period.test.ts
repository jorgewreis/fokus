import { describe, expect, it } from 'vitest';
import { dayAllowed, periodProblem, withStart } from './period';

describe('período da agenda', () => {
  const check = (startsOn: string, endsOn: string, kept?: { startsOn: string; endsOn: string }) => periodProblem({ startsOn, endsOn }, '2026-12-27', kept);
  it('recusa fim antes do início e início antes de hoje', () => {
    expect(check('2026-12-30', '2026-12-29')).toEqual({ endsOn: 'O fim não pode ser anterior ao início.' });
    expect(check('2026-12-26', '')).toEqual({ startsOn: 'O início não pode ser anterior a hoje.' });
    expect(check('2026-12-26', '2026-12-30')).toEqual({ startsOn: 'O início não pode ser anterior a hoje.' });
    for (const [from, to] of [['', ''], ['2026-12-27', ''], ['2026-12-27', '2026-12-27'], ['2026-12-28', '2027-01-06']] as const) expect(check(from, to)).toBeNull();
  });
  it('na edição, mantém o que já estava gravado e deixa mudar só o fim para hoje em diante', () => {
    const kept = { startsOn: '2026-12-01', endsOn: '2026-12-20' };
    expect(check('2026-12-01', '2026-12-20', kept)).toBeNull();
    expect(check('2026-12-01', '2026-12-28', kept)).toBeNull();
    expect(check('2026-12-01', '2026-12-22', kept)).toEqual({ endsOn: 'O fim não pode ser anterior a hoje.' });
    expect(check('2026-12-02', '2026-12-28', kept)).toEqual({ startsOn: 'O início não pode ser anterior a hoje.' });
  });
  it('no calendário, só deixa escolher o dia que o formulário aceitaria', () => {
    const today = '2026-12-27';
    const allowed = (field: 'startsOn' | 'endsOn', day: string, startsOn = '', kept?: { startsOn: string; endsOn: string }) => dayAllowed(field, day, { startsOn, endsOn: '' }, today, kept);
    expect([allowed('startsOn', '2026-12-26'), allowed('startsOn', today)]).toEqual([false, true]);
    expect([allowed('endsOn', '2026-12-26'), allowed('endsOn', today)]).toEqual([false, true]);
    expect([allowed('endsOn', '2026-12-29', '2026-12-30'), allowed('endsOn', '2026-12-30', '2026-12-30')]).toEqual([false, true]);
    const kept = { startsOn: '2026-12-01', endsOn: '2026-12-20' };
    expect([allowed('startsOn', '2026-12-01', '', kept), allowed('startsOn', '2026-12-02', '', kept)]).toEqual([true, false]);
    expect([allowed('endsOn', '2026-12-20', '2026-12-01', kept), allowed('endsOn', '2026-12-21', '2026-12-01', kept)]).toEqual([true, false]);
  });
  it('leva o fim junto quando o início passa dele', () => {
    expect(withStart({ startsOn: '2026-12-28', endsOn: '2026-12-29' }, '2026-12-30')).toEqual({ startsOn: '2026-12-30', endsOn: '2026-12-30' });
    expect(withStart({ startsOn: '2026-12-28', endsOn: '' }, '2026-12-30')).toEqual({ startsOn: '2026-12-30', endsOn: '' });
  });
});
