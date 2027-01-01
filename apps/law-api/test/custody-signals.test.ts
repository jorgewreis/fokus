import { describe, expect, it } from 'vitest';
import { countCustodySignals, custodySignalOf, isCustodyEntry, type CustodyKnowledge } from '../src/custody-signals.js';
import { custodySignalTitle } from '../src/custody-signal-notices.js';
import { entriesToKeep } from '../src/court-consultations.js';
import { movementTreeOf } from '../src/idle-processes.js';

const today = '2026-12-20';
const entry = (code: number, date: string, at: string | null = null) => ({ code, date, at, title: `Andamento ${code}` });
const of = (entries: ReturnType<typeof entry>[], more: Partial<CustodyKnowledge> = {}, now = today) => custodySignalOf(entries, { own: [], defendants: 1, reviewed: new Map(), ...more }, now, 'America/Bahia');
const custody = (startedOn: string, endedOn: string | null = null, baseOn = startedOn) => ({ startedOn, baseOn, endedOn });

describe('prisão no andamento e não na ficha', () => {
  it('aponta a mais recente, com o que o andamento diz', () => {
    expect(of([entry(353, '2026-11-02'), entry(15032, '2026-12-01'), entry(60, '2026-12-05')])).toMatchObject({ kind: 'arrest', on: '2026-12-01', act: 'prisão preventiva mantida', detained: 0 });
    for (const code of [353, 12140, 12146, 15032]) expect(of([entry(code, '2026-11-02')])?.kind).toBe('arrest');
  });

  it('não aponta nada sem andamento de prisão, na prisão civil nem na cautelar diversa', () => {
    expect(of([])).toBeNull();
    for (const code of [113, 354, 355, 14683, 3]) expect(of([entry(code, '2026-11-02')])).toBeNull();
    expect(of([entry(353, '2026-12-21')])).toBeNull();
  });

  it('não aponta quando a ficha tem prisão ativa ou uma encerrada do andamento em diante', () => {
    expect(of([entry(353, '2026-11-02')], { own: [custody('2026-11-10')] })).toBeNull();
    expect(of([entry(353, '2026-11-02')], { own: [custody('2026-11-02', '2026-11-02')] })).toBeNull();
    // A encerrada antes é de outra prisão.
    expect(of([entry(353, '2026-11-02')], { own: [custody('2026-05-01', '2026-06-01')] })?.kind).toBe('arrest');
  });

  it('a prisão que passou ao processo ligado responde ao andamento de prisão, mas não é daqui a soltura dela', () => {
    expect(of([entry(353, '2026-11-02')], { related: [custody('2026-11-02')] })).toBeNull();
    expect(of([entry(353, '2026-11-02'), entry(128, '2026-11-20')], { related: [custody('2026-11-02')] })).toBeNull();
  });

  it('no empate de data, a chave não depende da ordem da fonte', () => {
    const [one, other] = [entry(353, '2026-11-02'), entry(12140, '2026-11-02')];
    expect(of([one, other])?.key).toBe(of([other, one])?.key);
  });

  it('a soltura posterior responde à prisão do único réu, mas não à de vários', () => {
    const entries = [entry(353, '2026-11-02'), entry(128, '2026-11-20')];
    expect(of(entries)).toBeNull();
    expect(of(entries, { defendants: 2 })).toMatchObject({ kind: 'arrest', releasedOn: '2026-11-20' });
  });

  it('no mesmo dia vale a prisão: flagrante relaxado com preventiva decretada', () => {
    expect(of([entry(353, '2026-11-02'), entry(12141, '2026-11-02')])).toMatchObject({ kind: 'arrest', act: 'prisão preventiva decretada' });
  });

  it('a prisão temporária só vale pelo maior prazo da lei', () => {
    expect(of([entry(352, '2026-10-21')])?.kind).toBe('arrest');
    expect(of([entry(352, '2026-10-20')])).toBeNull();
  });

  it('usa o dia da unidade quando o andamento traz a hora', () => {
    expect(of([entry(353, '2026-11-03', '2026-11-03T01:30:00.000Z')])?.on).toBe('2026-11-02');
  });
});

describe('soltura no andamento e réu ainda preso na ficha', () => {
  const release = [entry(353, '2026-10-01'), entry(818, '2026-11-20')];
  it('aponta, com quantos seguem presos', () => {
    expect(of(release, { own: [custody('2026-10-01'), custody('2026-10-02')] })).toMatchObject({ kind: 'release', on: '2026-11-20', act: 'liberdade provisória concedida', detained: 2 });
  });
  it('não aponta quando a ficha já tem fato posterior: nova prisão, decisão ou a soltura de outro réu', () => {
    expect(of(release, { own: [custody('2026-11-25')] })).toBeNull();
    // A prisão nova de um réu não responde à soltura do outro.
    expect(of(release, { own: [custody('2026-10-01'), custody('2026-11-25')] })?.kind).toBe('release');
    expect(of(release, { own: [custody('2026-10-01', null, '2026-12-01')] })).toBeNull();
    expect(of(release, { own: [custody('2026-10-01'), custody('2026-10-01', '2026-11-20')] })).toBeNull();
    expect(of([...release, entry(353, '2026-12-01')], { own: [custody('2026-10-01')] })).toBeNull();
  });
});

describe('conferência', () => {
  it('cala o andamento conferido e volta com o seguinte', () => {
    const first = of([entry(353, '2026-11-02')])!;
    const reviewed = new Map([['arrest' as const, first.key]]);
    expect(of([entry(353, '2026-11-02')], { reviewed })).toBeNull();
    expect(of([entry(353, '2026-11-02'), entry(15032, '2026-12-02')], { reviewed })?.on).toBe('2026-12-02');
  });
  it('conta por tipo e escreve o aviso sem nome nem número', () => {
    expect(countCustodySignals([of([entry(353, '2026-11-02')])!])).toEqual({ arrest: 1, release: 0 });
    expect(custodySignalTitle('arrest', 1)).toBe('O DataJud indica prisão em 1 processo sem réu preso na ficha. Confira.');
    expect(custodySignalTitle('release', 3)).toBe('O DataJud indica soltura em 3 processos com réu ainda preso na ficha. Confira.');
  });
  it('a prisão e a soltura mais recentes ficam guardadas além do limite de andamentos', () => {
    const clerk = Array.from({ length: 200 }, (_, index) => entry(60, new Date(Date.UTC(2026, 3, 1 + index)).toISOString().slice(0, 10)));
    const kept = entriesToKeep([entry(353, '2026-01-05'), entry(353, '2026-02-05'), entry(128, '2026-03-05'), ...clerk], 200, movementTreeOf([{ code: 60, parentCode: null }]));
    expect(kept.filter((item) => isCustodyEntry(item, 'arrest') || isCustodyEntry(item, 'release')).map((item) => item.date)).toEqual(['2026-02-05', '2026-03-05']);
  });
});
