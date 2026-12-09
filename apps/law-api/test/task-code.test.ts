import { describe, expect, it } from 'vitest';
import { bahiaStamp, TASK_CODE_PATTERN, withTaskCode } from '../src/task-code.js';

describe('task code', () => {
  it('writes the date and time of Bahia with a two-digit year', () => {
    // 10/12/2026 00:05:09 UTC is 9/12/2026 21:05:09 in Bahia (UTC-3).
    expect(bahiaStamp(new Date('2026-12-10T00:05:09Z'))).toBe('261209210509');
  });

  it('keeps the code of the title when the name changes', () => {
    expect(withTaskCode('TAR2612092105091234 - Antigo', 'Novo')).toBe('TAR2612092105091234 - Novo');
    expect(withTaskCode('Sem código', 'Novo')).toBe('Novo');
    expect(TASK_CODE_PATTERN.test('TAR2612092105091234 - Novo')).toBe(true);
  });
});
