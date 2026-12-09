import { afterEach, describe, expect, it } from 'vitest';
import {
  addExpeditionOption,
  getExpeditionOptionCatalog,
  removeExpeditionOption,
  renameExpeditionOption,
  resetExpeditionOptionCatalog,
} from './expedition-option-catalog';

afterEach(() => {
  resetExpeditionOptionCatalog();
});

describe('expedition option catalog', () => {
  it('starts with the approved origin and determination lists', () => {
    expect(getExpeditionOptionCatalog()).toEqual({
      origins: ['Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'],
      determinations: ['Intimar', 'Citar', 'Juntar documento', 'Expedir', 'Cumprir', 'Arquivar'],
    });
  });

  it('adds, renames and removes options without inventing an API', () => {
    expect(addExpeditionOption('origin', '  Mandado  ')).toEqual({ ok: true });
    expect(getExpeditionOptionCatalog().origins.at(-1)).toBe('Mandado');
    expect(renameExpeditionOption('origin', 'Mandado', 'Mandado judicial')).toEqual({ ok: true });
    expect(getExpeditionOptionCatalog().origins).toContain('Mandado judicial');
    expect(removeExpeditionOption('origin', 'Mandado judicial')).toEqual({ ok: true });
    expect(getExpeditionOptionCatalog().origins).not.toContain('Mandado judicial');
  });

  it('rejects duplicates, empty labels and removing the last option', () => {
    expect(addExpeditionOption('determination', 'Intimar')).toEqual({ ok: false, error: 'Essa opção já existe.' });
    expect(addExpeditionOption('determination', '   ')).toEqual({ ok: false, error: 'Informe o texto da opção.' });
    for (const item of [...getExpeditionOptionCatalog().determinations].slice(1)) {
      expect(removeExpeditionOption('determination', item).ok).toBe(true);
    }
    expect(removeExpeditionOption('determination', getExpeditionOptionCatalog().determinations[0]!))
      .toEqual({ ok: false, error: 'Mantenha ao menos uma opção na lista.' });
  });
});
