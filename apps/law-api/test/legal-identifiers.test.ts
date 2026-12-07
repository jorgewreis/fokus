import { describe, expect, it } from 'vitest';
import { isValidCpf } from '@fokus/auth';
import { isValidCnjNumber } from '@fokus/contracts';

describe('validação de identificadores judiciais', () => {
  it('CPF: confere o dígito verificador e rejeita sequências repetidas', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('12345678909')).toBe(true);
    expect(isValidCpf('52998224726')).toBe(false);
    expect(isValidCpf('12345678900')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('00000000000')).toBe(false);
  });

  it('CPF: rejeita formato que não tem exatamente onze dígitos', () => {
    expect(isValidCpf('529.982.247-25')).toBe(false);
    expect(isValidCpf('5299822472')).toBe(false);
    expect(isValidCpf(52998224725)).toBe(false);
  });

  it('CNJ: confere o dígito verificador por módulo 97 e aceita formato com ou sem pontuação', () => {
    expect(isValidCnjNumber('0000832-36.1997.8.19.0001')).toBe(true);
    expect(isValidCnjNumber('00008323619978190001')).toBe(true);
    expect(isValidCnjNumber('0000832-37.1997.8.19.0001')).toBe(false);
    expect(isValidCnjNumber('0000832-36.1997.8.19.000')).toBe(false);
  });
});
