import { describe, expect, it } from 'vitest';
import { contactsText, decodeSheet, importRowText, sheetTemplate } from './people-transfer-model';

const row = { line: 2, fullName: 'Ana Sintética', nature: 'natural' as const, document: null };

describe('contact spreadsheet on the screen', () => {
  it('reads UTF-8 and the encoding Excel uses in Brazil', () => {
    expect(decodeSheet(new TextEncoder().encode('Nome\nJosé'))).toEqual({ text: 'Nome\nJosé' });
    expect(decodeSheet(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]))).toEqual({ text: 'José' });
  });
  it('explains what to do with an Excel, empty, binary or huge file', () => {
    expect(decodeSheet(new Uint8Array([0x50, 0x4b, 3, 4]))).toMatchObject({ problem: expect.stringContaining('Salvar como') });
    expect(decodeSheet(new Uint8Array())).toMatchObject({ problem: 'O arquivo está vazio.' });
    expect(decodeSheet(new Uint8Array([0, 1]))).toMatchObject({ problem: expect.stringContaining('CSV') });
    expect(decodeSheet(new Uint8Array(700_001).fill(65))).toMatchObject({ problem: expect.stringContaining('500 contatos') });
  });
  it('words each line and the amounts', () => {
    expect(importRowText({ ...row, status: 'same_name', problems: [] })).toBe('já há contato com este nome');
    expect(importRowText({ ...row, status: 'invalid', problems: ['cpf', 'phone'] })).toBe('CPF inválido; telefone inválido');
    expect([contactsText(1), contactsText(1200)]).toEqual(['1 contato', '1.200 contatos']);
    expect(sheetTemplate()).toMatch(/^\uFEFFNatureza;Nome;.*;UF\r\n$/);
  });
});
