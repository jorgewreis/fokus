import { describe, expect, it } from 'vitest';
import { cnjOrigin } from './cnj-origin';
import { BAHIA_ORIGINS } from './cnj-origin-bahia';

describe('cnjOrigin', () => {
  it('reads segment, court and origin from the number', () => {
    expect(cnjOrigin('0000001-59.2026.8.05.0103')).toEqual({ segment: 'Justiça Estadual', court: 'Tribunal de Justiça da Bahia', origin: '0103 - Ilhéus' });
    expect(cnjOrigin('0000001-59.2026.8.05.0001')?.origin).toBe('0001 - Salvador');
    expect(cnjOrigin('0000001-59.2026.8.05.0113')?.origin).toBe('0113 - Itabuna');
  });
  it('covers every code of the Bahia table, without holes', () => {
    expect(BAHIA_ORIGINS).toHaveLength(277);
    expect(BAHIA_ORIGINS.every((name) => name.trim().length > 1)).toBe(true);
    expect(BAHIA_ORIGINS.at(-1)).toBe('Xique-Xique');
  });
  it('shows only the code when the name is not known', () => {
    expect(cnjOrigin('0000001-59.2026.8.05.0999')?.origin).toBe('0999');
    expect(cnjOrigin('0000001-59.2026.8.26.0100')).toEqual({ segment: 'Justiça Estadual', court: 'Tribunal de Justiça de São Paulo', origin: '0100' });
    expect(cnjOrigin('0000001-59.2026.8.99.0100')?.court).toBe('Código 99');
  });
  it('names the other segments and the special origins', () => {
    const court = (tail: string) => cnjOrigin(`0000001-59.2026.${tail}`)?.court;
    expect([court('1.00.0000'), court('4.01.3301'), court('5.05.0491'), court('5.00.0000'), court('6.05.0025'), court('7.06.0006'), court('9.13.0001')]).toEqual([
      'Supremo Tribunal Federal', 'Tribunal Regional Federal da 1ª Região', 'Tribunal Regional do Trabalho da 5ª Região', 'Tribunal Superior do Trabalho',
      'Tribunal Regional Eleitoral da Bahia', '6ª Circunscrição Judiciária Militar', 'Tribunal de Justiça Militar de Minas Gerais']);
    expect(cnjOrigin('0000001-59.2026.8.05.0000')?.origin).toBe('0000 - Competência originária do tribunal');
    expect(cnjOrigin('0000001-59.2026.8.05.9000')?.origin).toBe('9000 - Turmas recursais');
  });
  it('refuses what is not a full number', () => { expect(cnjOrigin('123')).toBeNull(); expect(cnjOrigin('0000001-59.2026.0.05.0103')).toBeNull(); });
});
