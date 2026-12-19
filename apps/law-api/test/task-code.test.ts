import { describe, expect, it } from 'vitest';
import { shortTaskCodePattern, TASK_CODE_PATTERN, unitStamp, withTaskCode } from '../src/task-code.js';

describe('task code', () => {
  it('writes the date and time of Bahia with a two-digit year', () => {
    // 10/12/2026 00:05:09 UTC is 9/12/2026 21:05:09 in Bahia (UTC-3).
    expect(unitStamp(new Date('2026-12-10T00:05:09Z'))).toBe('261209210509');
  });

  it('writes the stamp in the clock of the unit (REI-836)', () => {
    // 00:05:09 UTC is 20:05:09 of the previous day in Manaus (UTC-4).
    expect(unitStamp(new Date('2026-12-10T00:05:09Z'), 'America/Manaus')).toBe('261209200509');
  });

  it('keeps the code of the title when the name changes', () => {
    expect(withTaskCode('TAR2612092105091234 - Antigo', 'Novo')).toBe('TAR2612092105091234 - Novo');
    expect(withTaskCode('Sem código', 'Novo')).toBe('Novo');
    expect(TASK_CODE_PATTERN.test('TAR2612092105091234 - Novo')).toBe(true);
  });

  it('finds a task by the short form shown on screen', () => {
    expect(shortTaskCodePattern('TAR-091234')).toBe('%091234 - %');
    expect(shortTaskCodePattern('tar091234')).toBe('%091234 - %');
    expect(shortTaskCodePattern('TAR2612092105091234')).toBe('%2612092105091234 - %');
    expect(shortTaskCodePattern('Intimar')).toBeNull();
    expect(shortTaskCodePattern('TAR-')).toBeNull();
  });
});
