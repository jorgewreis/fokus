import { describe, expect, it } from 'vitest';
import { withAddedOption, withoutOption, withRenamedOption } from './expedition-option-catalog';

describe('expedition option lists', () => {
  it('adds, renames and removes options returning the new list', () => {
    const added = withAddedOption(['Despacho', 'Decisão'], '  Portaria  ');
    expect(added).toEqual({ ok: true, list: ['Despacho', 'Decisão', 'Portaria'] });
    const renamed = withRenamedOption(['Despacho', 'Portaria'], 'Portaria', 'Portaria da unidade');
    expect(renamed).toEqual({ ok: true, list: ['Despacho', 'Portaria da unidade'] });
    expect(withoutOption(['Despacho', 'Portaria da unidade'], 'Portaria da unidade')).toEqual({ ok: true, list: ['Despacho'] });
  });

  it('rejects duplicates, empty labels and removing the last option', () => {
    expect(withAddedOption(['Intimar'], 'intimar')).toEqual({ ok: false, error: 'Essa opção já existe.' });
    expect(withAddedOption(['Intimar'], '   ')).toEqual({ ok: false, error: 'Informe o texto da opção.' });
    expect(withoutOption(['Intimar'], 'Intimar')).toEqual({ ok: false, error: 'Mantenha ao menos uma opção na lista.' });
    expect(withRenamedOption(['A', 'B'], 'A', 'b')).toEqual({ ok: false, error: 'Essa opção já existe.' });
  });
});
