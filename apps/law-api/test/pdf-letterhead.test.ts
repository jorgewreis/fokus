import { describe, expect, it } from 'vitest';
import { letterheadOf } from '../src/pdf-letterhead.js';

const unit = { name: 'Unidade', court: 'Tribunal de Justiça do Exemplo', division: '1ª Vara Crime', comarca: 'Cidade', address: 'Rua do Fórum, 1, Centro', contact: '(73) 3000-0000', email: 'vara@synthetic.jus.br' };
describe('cabeçalho dos PDFs', () => {
  it('põe tribunal, vara e comarca, endereço, telefone e e-mail, uma linha para cada', () => {
    expect(letterheadOf(unit)).toEqual({ missing: [], lines: ['Tribunal de Justiça do Exemplo', '1ª Vara Crime da comarca de Cidade', 'Rua do Fórum, 1, Centro', '(73) 3000-0000 | vara@synthetic.jus.br'] });
  });
  it('não repete a comarca e diz o que falta', () => {
    expect(letterheadOf({ ...unit, division: 'Vara Única da Comarca de Cidade' }).lines[1]).toBe('Vara Única da Comarca de Cidade');
    expect(letterheadOf({ name: 'Unidade', court: ' ', division: null, comarca: null, address: null, contact: null, email: 'a@b.c' })).toEqual({ lines: ['Unidade', 'a@b.c'], missing: ['tribunal', 'vara', 'comarca', 'endereço', 'telefone'] });
  });
});
