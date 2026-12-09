import { describe, expect, it } from 'vitest';
import { fullTaskCode, shortTaskTitle } from './task-code-display';

describe('task title', () => {
  it('shows only the letters and the last six digits of the code', () => {
    expect(shortTaskTitle('TAR2612092105091234 - Enviar Guia para a VEP')).toBe('TAR-091234 - Enviar Guia para a VEP');
    expect(fullTaskCode('TAR2612092105091234 - Enviar Guia para a VEP')).toBe('TAR2612092105091234');
  });

  it('keeps a title without code as it is', () => {
    expect(shortTaskTitle('Minutar')).toBe('Minutar');
    expect(fullTaskCode('Minutar')).toBeUndefined();
  });
});
