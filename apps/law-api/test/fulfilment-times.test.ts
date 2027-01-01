import { describe, expect, it } from 'vitest';
import { buildFulfilmentReport, fulfilledAt, fulfilmentCsv, median, type FulfilmentRow } from '../src/fulfilment-times.js';

const period = { from: '2026-10-04', to: '2027-01-01' };
const row = (more: Partial<FulfilmentRow>): FulfilmentRow => ({ templateId: 'a', templateName: 'Alvará', decidedOn: '2026-12-01', openedOn: '2026-12-03', doneOn: '2026-12-11', ...more });
const build = (rows: FulfilmentRow[]) => buildFulfilmentReport(rows, period, new Date('2027-01-01T12:00:00Z'));

describe('da decisão ao cumprimento', () => {
  it('a mediana é o valor do meio, ou a média dos dois do meio', () => {
    expect([median([]), median([5]), median([9, 1, 2]), median([1, 2, 5, 300])]).toEqual([null, 5, 2, 3.5]);
  });

  it('separa o tempo até abrir do tempo até cumprir', () => {
    expect(build([row({}), row({}), row({ doneOn: '2026-12-31' })]).overall).toEqual({ completed: 3, measured: 3, total: 10, opening: 2, execution: 8 });
  });

  it('a expedição sem movimentação conta só da abertura em diante', () => {
    expect(build([row({}), row({}), row({}), row({ decidedOn: null, openedOn: '2026-12-10' })]).overall).toEqual({ completed: 4, measured: 3, total: 10, opening: 2, execution: 8 });
  });

  it('com menos de três casos não mostra o tempo, e a movimentação lançada depois da abertura não dá tempo negativo', () => {
    expect(build([row({}), row({})]).overall).toMatchObject({ completed: 2, total: null, opening: null, execution: null });
    expect(build([row({ decidedOn: '2026-12-05' }), row({ decidedOn: '2026-12-05' }), row({ decidedOn: '2026-12-05' })]).overall.opening).toBe(0);
  });

  it('vale o último desfecho de cada destinatário, e a que ninguém cumpriu fica à parte', () => {
    const event = (recipientId: string, kind: 'complied' | 'not_complied' | 'attempt', day: string) => ({ recipientId, kind, occurredAt: new Date(`${day}T12:00:00Z`) });
    expect(fulfilledAt([])).toBeNull();
    expect(fulfilledAt([event('a', 'complied', '2026-12-05'), event('a', 'not_complied', '2026-12-10')])).toBe('none');
    expect(fulfilledAt([event('a', 'complied', '2026-12-05'), event('b', 'attempt', '2026-12-06'), event('b', 'complied', '2026-12-08'), event('c', 'not_complied', '2026-12-09')])).toEqual(new Date('2026-12-08T12:00:00Z'));
    expect(build([row({}), row({}), row({}), row({ unfulfilled: true, doneOn: '2026-12-31' })])).toMatchObject({ overall: { completed: 3, total: 10 }, unfulfilled: 1 });
  });

  it('agrupa por modelo, do mais demorado ao mais rápido, e conta à parte o que ainda corre', () => {
    const slow = { templateId: 'b', templateName: 'Carta precatória', doneOn: '2026-12-30' };
    const report = build([row({}), row({}), row({}), row(slow), row(slow), row(slow), row({ templateId: null, templateName: null }), row({ doneOn: null }), row({ doneOn: null, decidedOn: null }), row({ templateId: 'c', doneOn: null })]);
    expect(report.groups.map(({ name, completed, total }) => [name, completed, total])).toEqual([['Carta precatória', 3, 29], ['Alvará', 3, 10], ['Sem modelo', 1, null]]);
    expect(report.waiting).toEqual({ count: 2, median: null });
    expect(report.overall.completed).toBe(7);
  });

  it('a planilha usa vírgula decimal entre aspas e não deixa passar fórmula', () => {
    const evil = { templateId: 'x', templateName: '=SOMA(A1)' };
    const csv = fulfilmentCsv(build([row(evil), row(evil), row({ ...evil, doneOn: '2026-12-12' }), row({ ...evil, doneOn: '2026-12-12' })]));
    expect(csv).toContain('"10,5"');
    expect(csv).toContain("'=SOMA(A1)");
  });
});
