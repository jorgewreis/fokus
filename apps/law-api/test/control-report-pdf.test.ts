import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { ControlListInvalidError, normalizedReport } from '../src/control-lists.js';
import { cellsOf, ControlReportForbiddenError, ControlReportRoutine, ControlReportService, isMonthly, previousMonth, type SourceRow } from '../src/control-reports.js';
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

describe('regras da relação', () => {
  const field = { id: 'aaaa1111', label: 'Observação', type: 'text' as const, options: [] };
  it('guarda as colunas na ordem do PDF e retira a que saiu da lista', () => {
    expect(normalizedReport(null, [], [])).toBeNull();
    expect(normalizedReport({ recipient: '  Cejusc ', day: 5, columns: [field.id, 'closing', 'cnj'] }, [field], [])).toEqual({ recipient: 'Cejusc', day: 5, columns: ['cnj', 'closing', field.id] });
    expect(normalizedReport({ recipient: 'Cejusc', day: null, columns: ['cnj', field.id] }, [], [field])!.columns).toEqual(['cnj']);
    for (const wrong of [{ recipient: ' ', columns: ['cnj'] }, { recipient: 'Cejusc', columns: ['bbbb2222'] }, { recipient: 'Cejusc', columns: [field.id] }]) {
      expect(() => normalizedReport({ day: null, ...wrong }, [], wrong.columns[0] === field.id ? [field] : [])).toThrow(ControlListInvalidError);
    }
  });
  it('mostra só o escolhido, e o encerramento posterior ao período não aparece', () => {
    const row = { cnjDigits: '00000015920268050001', person: 'Ana Fictícia', entered: '2026-11-05', reason: 'Decisão', fieldValues: JSON.stringify({ [field.id]: true }), closedOn: '2026-11-20', closeReason: 'Revogação', level: 0 } as SourceRow;
    const columns = ['cnj', 'entered', 'closing', field.id, 'sumiu'].map((key) => ({ key, label: key }));
    expect(cellsOf([row], columns, '2026-11-30')).toEqual([['0000001-59.2026.8.05.0001', '05/11/2026', '20/11/2026: Revogação', 'Sim', '']]);
    expect(cellsOf([row], [{ key: 'closing', label: '' }], '2026-11-19')).toEqual([['']]);
  });
  it('recusa quem não lê todos os graus antes de tocar no banco, e a rotina sem listas não faz nada', async () => {
    const execute = vi.fn().mockResolvedValue([[]]);
    const pool = { execute, getConnection: vi.fn() } as unknown as Pool;
    const service = new ControlReportService(pool);
    const session = { tenant: { organizationId: 'o', unitId: 'u' } } as LawSession;
    for (const attempt of [() => service.list(session, 'server', 'l'), () => service.prepare(session, 'administrator', 'l', { from: '2026-11-01', to: '2026-11-30' }), () => service.file(session, 'server', 'l', 'r'),
      () => service.approve(session, 'server', 'l', 'r', 'h'), () => service.returnBack(session, 'server', 'l', 'r', 'x')]) await expect(attempt()).rejects.toBeInstanceOf(ControlReportForbiddenError);
    expect(execute).not.toHaveBeenCalled();
    expect(await new ControlReportRoutine(pool, { resolve: vi.fn() }).run()).toBe(0);
  });
});
