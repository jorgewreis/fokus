import { describe, expect, it } from 'vitest';
import { classifyCourtFailure, consultationHasNews, courtNotice } from '../src/court-consultations.js';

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

  it('classifica a causa da falha sem confundi-la com processo inexistente (REI-651)', () => {
    expect(classifyCourtFailure(new Error('timeout'))).toBe('timeout');
    expect(classifyCourtFailure(new Error('court source answered 429'))).toBe('rate_limited');
    expect(classifyCourtFailure(new Error('court source answered 503'))).toBe('upstream_error');
    expect(classifyCourtFailure(new Error('djen: resposta sem items'))).toBe('invalid_response');
    expect(classifyCourtFailure(new TypeError('fetch failed'))).toBe('network');
  });

  it('explica a falha, a próxima tentativa e que ela não indica inexistência do processo', () => {
    const waiting = courtNotice('pending', true, false, { reason: 'rate_limited', nextAttemptAt: '2026-12-10T15:30:00.000Z' });
    expect(waiting).toContain('limitou o uso (HTTP 429)');
    expect(waiting).toContain('Nova tentativa automática às 12:30');
    expect(waiting).toContain('não significa que o processo não exista');
    expect(waiting).toContain('última consulta que funcionou');
    const exhausted = courtNotice('failed', false, true, { reason: 'timeout', nextAttemptAt: null });
    expect(exhausted).toContain('demorou demais');
    expect(exhausted).toContain('tentativas automáticas se esgotaram');
    expect(courtNotice('done', true, true, null)).toContain('não retornou resultado');
  });
});
