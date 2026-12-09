import { describe, expect, it } from 'vitest';
import { consultationHasNews, courtNotice } from '../src/court-consultations.js';

describe('DataJud worker cycle rules (REI-621)', () => {
  it('marks news on the first non-empty result and on later changes', () => {
    expect(consultationHasNews(null, 'hash-a', 2)).toBe(true);
    expect(consultationHasNews(null, 'hash-empty', 0)).toBe(false);
    expect(consultationHasNews('hash-a', 'hash-a', 2)).toBe(false);
    expect(consultationHasNews('hash-a', 'hash-b', 1)).toBe(true);
    expect(consultationHasNews('hash-a', 'hash-b', 0)).toBe(false);
  });

  it('keeps notices that never claim absence of movements', () => {
    expect(courtNotice('done', true, true)).toContain('não significa');
    expect(courtNotice('done', true, false)).toContain('data indicada');
    expect(courtNotice('pending', false, true)).toContain('aguardando');
    expect(courtNotice('failed', true, false)).toContain('incompletos');
  });
});
