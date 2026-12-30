import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { ControlListInvalidError, normalizedReport } from '../src/control-lists.js';
import { cellsOf, ControlReportForbiddenError, ControlReportRoutine, ControlReportService, isMonthly, previousMonth, type SourceRow } from '../src/control-reports.js';
import { partyNames, partyText, type Party } from '../src/control-report-parties.js';
import { ControlReportLayoutError, printable, renderControlReport, reportTitle, tableRows, wrapped } from '../src/control-report-pdf.js';

const base = { unitName: 'Vara Sintética', letterhead: ['Tribunal Sintético', 'Vara Sintética da comarca de Exemplo'], listName: 'Medidas', recipient: 'Cejusc', from: '2026-11-01', to: '2026-11-30', monthly: true, version: 1, rectifies: null, preparedAt: new Date('2026-12-27T13:00:00Z'), timeZone: 'America/Bahia',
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
  it('deita a folha com réu e vítima e quebra o registro com muitas pessoas sem perder linha', async () => {
    const columns = [{ key: 'cnj', label: 'Processo' }, { key: 'accused', label: 'Réu' }, { key: 'victim', label: 'Vítima' }];
    const person = (index: number): Party => ({ id: `p${index}`, name: `Pessoa Fictícia ${index}`, taxId: 'CPF 000.000.001-91', phone: '(73) 99999-0000', address: 'Rua Fictícia, 10, Centro, Ilhéus/BA', level: 0 });
    const cell = partyText(Array.from({ length: 12 }, (_, index) => person(index)), 'Réu');
    const pdf = await renderControlReport({ ...base, columns, rows: [['0000001-59.2026.8.05.0001', cell, partyText([person(99)], 'Vítima')]] });
    expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 841/);
    expect(pages(pdf)).toBeGreaterThan(1);
    const split = tableRows(columns, [['processo', cell, partyText([person(99)], 'Vítima')]], (text) => text.split('\n').length <= 20);
    expect(split.map((row) => [row[0], row[1], row[2]!.match(/Réu: /g)!.length, row[3] === ''])).toEqual([['1', 'processo', 4, false], ['1 (cont.)', 'processo', 4, true], ['1 (cont.)', 'processo', 4, true]]);
    expect(split.map((row) => row[2]).join('\n\n')).toBe(cell);
    // Colunas demais para o texto: recusa, em vez de cortar.
    const many = Array.from({ length: 13 }, (_, index) => ({ key: `campo${index}`, label: 'Campo' }));
    await expect(renderControlReport({ ...base, columns: many, rows: [many.map(() => 'palavra '.repeat(200))] })).rejects.toBeInstanceOf(ControlReportLayoutError);
  });
  it('quebra a linha antes da borda e não perde nenhuma letra', () => {
    const measure = (text: string) => text.length;
    expect(wrapped('Rua Fictícia dos Exemplos, 10\nCEP 45650-000', 12, measure)).toBe('Rua Fictícia\ndos\nExemplos, 10\nCEP\n45650-000');
    expect(wrapped('abcdefghij kl', 4, measure)).toBe('abcd\nefgh\nij\nkl');
    const text = 'Praça Antônio Conceição, 1.000, Bloco 2, Apartamento 303'.repeat(4);
    for (let width = 3; width < 60; width += 1) {
      const lines = wrapped(text, width, measure).split('\n');
      expect(lines.join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''));
      expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(width);
    }
  });
  it('diz o que falta no cadastro da pessoa', () => {
    expect(partyText([], 'Réu')).toBe('Não vinculado ao processo');
    expect(partyText([{ id: 'p1', name: 'Ana Fictícia', taxId: null, phone: null, address: null, level: 0 }], 'Vítima')).toBe('Vítima: Ana Fictícia\nCPF não informado\nTelefone não informado\nEndereço não informado');
  });
});

describe('regras da relação', () => {
  const field = { id: 'aaaa1111', label: 'Observação', type: 'text' as const, options: [] };
  it('guarda as colunas na ordem do PDF e retira a que saiu da lista', () => {
    expect(normalizedReport(null, [], [])).toBeNull();
    expect(normalizedReport({ recipient: '  Cejusc ', email: ' Cejusc@TJBA.jus.br', day: 5, columns: [field.id, 'closing', 'cnj'] }, [field], [])).toEqual({ recipient: 'Cejusc', email: 'cejusc@tjba.jus.br', day: 5, columns: ['cnj', 'closing', field.id] });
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
      () => service.approve(session, 'server', 'l', 'r', 'h'), () => service.returnBack(session, 'server', 'l', 'r', 'x'), () => service.send(session, 'server', 'l', 'r', 'h')]) await expect(attempt()).rejects.toBeInstanceOf(ControlReportForbiddenError);
    expect(execute).not.toHaveBeenCalled();
    expect(await new ControlReportRoutine(pool, { resolve: vi.fn() }).run()).toBe(0);
  });

  it('a relação chama as partes pelo nome que a classe do processo dá', () => {
    const party = (name: string) => ({ id: name, name, taxId: null, phone: null, address: null, level: 0 });
    const row = (labels?: object, indicted = false) => ({ cnjDigits: '0'.repeat(20), person: 'Ana', entered: '2026-12-01', reason: '', fieldValues: '{}', closedOn: null, closeReason: null,
      parties: { accused: [{ ...party('Beto'), indicted }], victim: [party('Ana')] }, labels }) as unknown as SourceRow;
    const columns = [{ key: 'accused', label: 'Réu' }, { key: 'victim', label: 'Vítima' }];
    const [protective, common] = cellsOf([row({ defendant: 'Requerido', victim: 'Requerente' }), row()], columns, '2026-12-31');
    const inquiry = { defendant: 'Investigado', victim: 'Vítima', indicted: 'Indiciado' };
    expect(cellsOf([row(inquiry), row(inquiry, true)], columns, '2026-12-31').map((cells) => cells[0]!.split(':')[0])).toEqual(['Investigado', 'Indiciado']);
    // O resumo que denuncia a relação desatualizada muda com o indiciamento, mas não na classe que não o mostra.
    const names = (labels: object | undefined, indicted: boolean) => cellsOf([row(labels, indicted)], columns, '2026-12-31', partyNames)[0]![0];
    expect(names(inquiry, true)).not.toBe(names(inquiry, false));
    expect(names(undefined, true)).toBe(names(undefined, false));
    expect(protective!.map((cell) => cell.split('\n')[0])).toEqual([expect.stringContaining('Requerido: Beto'), expect.stringContaining('Requerente: Ana')]);
    expect(common!.map((cell) => cell.split('\n')[0])).toEqual([expect.stringContaining('Réu: Beto'), expect.stringContaining('Vítima: Ana')]);
  });
});
