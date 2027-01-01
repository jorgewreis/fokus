import { describe, expect, it } from 'vitest';
import { daysOr, fulfilmentNotes } from './fulfilment-model';

const times = { completed: 10, measured: 9, total: 12.5, opening: 4, execution: 8 };
const report = { from: '2026-10-04', to: '2027-01-01', generatedAt: '2027-01-01T12:00:00.000Z', minimumGroupSize: 3, overall: times, groups: [], waiting: { count: 4, median: 21 }, unfulfilled: 2 };

describe('da decisão ao cumprimento', () => {
  it('escreve os dias e diz quando há poucos casos', () => {
    expect([daysOr(1), daysOr(12.5), daysOr(0), daysOr(null)]).toEqual(['1 dia', '12,5 dias', '0 dias', 'poucos casos']);
  });
  it('diz o que ficou fora da conta e o que ainda corre', () => {
    const notes = fulfilmentNotes(report).join(' ');
    expect(notes).toContain('1 expedição sem movimentação do DataJud ligada: não há data da decisão, e ela conta só da abertura em diante.');
    expect(notes).toContain('4 expedições com data da decisão ainda em andamento, há 21 dias (mediana).');
    expect(notes).toContain('2 expedições concluídas sem nenhum destinatário cumprido: fora da conta.');
    expect(fulfilmentNotes({ ...report, unfulfilled: 0, overall: { ...times, measured: 10 }, waiting: { count: 0, median: null } })).toHaveLength(1);
  });
});
