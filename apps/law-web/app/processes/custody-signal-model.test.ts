import { describe, expect, it } from 'vitest';
import { custodySignalText } from './custody-signal-model';

describe('texto da prisão sem registro', () => {
  const signal = { kind: 'arrest' as const, on: '2026-11-02', act: 'prisão preventiva decretada', key: 'k', detained: 0, inherited: false, releasedOn: null };
  it('diz o andamento, a data e o que falta, sem afirmar de quem é', () => {
    expect(custodySignalText(signal)).toBe('O DataJud informa prisão preventiva decretada em 02/11/2026, e nenhum réu consta como preso neste processo. O andamento não diz qual réu.');
    expect(custodySignalText({ ...signal, inherited: true, releasedOn: '2026-11-20' })).toBe('O DataJud informa, no processo de origem, prisão preventiva decretada em 02/11/2026, e nenhum réu consta como preso neste processo. O andamento não diz qual réu. Há soltura em 20/11/2026: confira se foi de todos.');
    expect(custodySignalText({ ...signal, kind: 'release', act: 'prisão revogada', detained: 1 })).toContain('1 réu ainda consta como preso neste processo');
    expect(custodySignalText({ ...signal, kind: 'release', act: 'prisão revogada', detained: 3 })).toContain('3 réus ainda constam como presos neste processo');
  });
});
