import { describe, expect, it } from 'vitest';
import { isMonthly, previousMonth } from '../src/control-reports.js';
import { printable, renderControlReport, reportTitle } from '../src/control-report-pdf.js';

const base = { unitName: 'Vara Sintética', listName: 'Medidas', recipient: 'Cejusc', from: '2026-11-01', to: '2026-11-30', monthly: true, version: 1, rectifies: null, preparedAt: new Date('2026-12-27T13:00:00Z'), timeZone: 'America/Bahia',
  columns: [{ key: 'cnj', label: 'Processo' }, { key: 'person', label: 'Pessoa' }] };
const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)!.length;

describe('arquivo da relação', () => {
  it('troca só o caractere que a fonte não tem', () => {
    expect(printable('Conceição “Ângela” – Şahin\n José')).toBe('Conceição “Ângela” – Sahin José');
    expect(printable('名')).toBe('?');
  });
  it('nomeia a relação e reconhece o mês fechado', () => {
    expect(reportTitle({ monthly: true, rectifies: null })).toBe('Relação mensal');
    expect(reportTitle({ monthly: false, rectifies: 2 })).toBe('Relação retificadora do período');
    expect([isMonthly('2028-02-01', '2028-02-29'), isMonthly('2026-02-01', '2026-02-27'), isMonthly('2026-01-01', '2026-02-28')]).toEqual([true, false, false]);
    expect(previousMonth('2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('gera uma página na relação negativa e tantas quantas os registros pedirem', async () => {
    const empty = await renderControlReport({ ...base, rows: [] });
    expect(empty.subarray(0, 8).toString()).toBe('%PDF-1.7');
    expect(empty.toString('latin1')).toContain('/Lang (pt-BR)');
    expect(pages(empty)).toBe(1);
    const rows = Array.from({ length: 80 }, (_, index) => ['0000001-59.2026.8.05.0001', `Pessoa Fictícia ${index}`]);
    expect(pages(await renderControlReport({ ...base, rows }))).toBe(3);
  });
});
