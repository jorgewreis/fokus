import { describe, expect, it } from 'vitest';
import { ExpeditionOptionsInvalidError, validateOptions } from '../src/expedition-options.js';

describe('listas de origem e determinação', () => {
  it('aceita uma lista ordenada de textos distintos', () => {
    expect(() => validateOptions(['Despacho', 'Decisão'])).not.toThrow();
  });
  it('recusa lista vazia, texto em branco, espaço sobrando, repetido e longo demais', () => {
    for (const options of [[], [' '], [' Despacho'], ['Despacho', 'despacho'], ['A  B'], ['x'.repeat(121)]]) {
      expect(() => validateOptions(options)).toThrow(ExpeditionOptionsInvalidError);
    }
  });
});
