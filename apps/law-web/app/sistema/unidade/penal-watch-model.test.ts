import type { LawPenalChange } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { decisionOf, draftOf, lawCitedIn, rangeText } from './penal-watch-model';

const provision = (more: object) => ({ code: 'cp-155', name: 'Furto simples', device: 'art. 155, caput', currentMinDays: 360, currentMaxDays: 2160, minDays: 720, maxDays: 2520, read: true, ...more });
const change = { provisions: [provision({}), provision({ code: 'cp-155-p-1', read: false, minDays: 360, maxDays: 2160 }), provision({ code: 'cp-155-p-4', minDays: 360, maxDays: 2160 })] } as unknown as LawPenalChange;

describe('mudança na lei penal', () => {
  it('marca de antemão só o que foi lido no texto e mudou', () => expect(draftOf(change).map((item) => item.include)).toEqual([true, false, false]));
  it('acha a lei nova citada no texto, e não a que já estava lá', () => {
    const before = 'Pena... (Incluído pela Lei nº 13.654, de 2018)';
    expect(lawCitedIn(`${before} Pena nova. (Redação dada pela Lei nº 15.900, de 2027)`, before)).toBe('Lei nº 15.900/2027');
    expect(lawCitedIn('Pena nova. (Redação dada pela Lei nº 15.900, de 2027) (Incluído pela Lei nº 13.654, de 2018)', before)).toBe('Lei nº 15.900/2027'); expect(lawCitedIn('Sem nota', null)).toBe('');
  });
  it('monta o pedido só com o que foi marcado, ou diz o que falta', () => {
    const drafts = draftOf(change);
    expect(decisionOf(drafts, '2027-02-01', ' Lei nº 15.900/2027 ')).toEqual({ body: { decision: 'applied', effectiveOn: '2027-02-01', by: 'Lei nº 15.900/2027', versions: [{ code: 'cp-155', name: 'Furto simples', minDays: 720, maxDays: 2520 }] } });
    expect(decisionOf(drafts, '', 'Lei')).toHaveProperty('problem'); expect(decisionOf(drafts.slice(1), '2027-02-01', 'Lei')).toHaveProperty('problem');
    expect(decisionOf([{ ...drafts[0]!, minDays: 3000 }], '2027-02-01', 'Lei')).toMatchObject({ problem: expect.stringContaining('art. 155, caput') as string });
  });
  it('diz a pena por extenso', () => { expect(rangeText(360, 2160)).toBe('1 ano a 6 anos'); expect(rangeText(0, 720)).toBe('até 2 anos'); expect(rangeText(null, null)).toBe('sem pena no catálogo'); });
});
