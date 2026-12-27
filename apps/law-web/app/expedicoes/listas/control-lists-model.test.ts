import { describe, expect, it } from 'vitest';
import { fieldText, previousMonth, recordsAreClosed, reportName, reviewStatus, reviewTaskHref } from './control-lists-model';

describe('listas de controle', () => {
  it('diz quanto falta para a revisão e marca o alerta', () => {
    const at = (next: string | null, alert: number | null = 15) => reviewStatus(next, '2026-12-26', alert);
    expect(at(null)).toEqual({ tone: 'none', text: 'Sem revisão' });
    expect(at('2026-12-25')).toEqual({ tone: 'overdue', text: '25/12/2026, vencida há 1 dia' });
    expect(at('2026-12-26', null)).toEqual({ tone: 'upcoming', text: '26/12/2026, vence hoje' });
    expect(at('2027-01-10').tone).toBe('upcoming');
    expect(at('2027-01-11')).toEqual({ tone: 'later', text: '11/01/2027, em 16 dias' });
  });
  it('abre a tarefa de revisão pelo número do processo, em qualquer espaço', () => {
    expect(reviewTaskHref('0000001-59.2026.8.05.0001', 'task 1')).toBe('/expedicoes/tarefas?espaco=todos&q=0000001-59.2026.8.05.0001&abrir=task%201');
  });
  it('nomeia a relação pelo período', () => {
    expect(reportName({ from: '2026-11-01', to: '2026-11-30', monthly: true, rectifies: null })).toBe('Relação de novembro de 2026');
    expect(reportName({ from: '2026-11-03', to: '2026-11-15', monthly: false, rectifies: 1 })).toBe('Relação retificadora de 03/11/2026 a 15/11/2026');
    expect(previousMonth('2027-01-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('mostra cada tipo de coluna em português', () => {
    const field = (type: 'date' | 'boolean' | 'text') => ({ id: 'a', label: 'A', type, options: [] });
    expect(fieldText(field('boolean'), false)).toBe('Não');
    expect(fieldText(field('date'), '2026-12-01')).toBe('01/12/2026');
    expect(fieldText(field('text'), null)).toBeNull();
  });
  it('mostra as colunas de encerramento só quando os registros à vista estão encerrados', () => {
    expect(recordsAreClosed([{ closedOn: null }])).toBe(false);
    expect(recordsAreClosed([{ closedOn: '2026-12-26' }])).toBe(true);
    expect(recordsAreClosed([])).toBe(false);
  });
});
