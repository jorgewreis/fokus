import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activeInclusions,
  grantableMembers,
  memberLabel,
  requiresValidUntil,
  validUntilFromLocal,
  validityLabel,
} from './inclusions-model';

describe('process inclusions model', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps only open inclusions', () => {
    expect(activeInclusions([
      { includedSubject: 'a', validFrom: '2026-12-01T12:00:00.000Z', validUntil: null, grantedBySubject: 'lead', revokedAt: null },
      { includedSubject: 'b', validFrom: '2026-12-01T12:00:00.000Z', validUntil: null, grantedBySubject: 'lead', revokedAt: '2026-12-02T12:00:00.000Z' },
    ]).map((item) => item.includedSubject)).toEqual(['a']);
  });

  it('lists active members who are not already included', () => {
    const members = [
      { subject: 'server-1', displayName: 'Ana', role: 'server' as const, status: 'active' as const },
      { subject: 'server-2', displayName: 'Bia', role: 'server' as const, status: 'active' as const },
      { subject: 'server-3', displayName: 'Cida', role: 'server' as const, status: 'suspended' as const },
    ];
    const inclusions = [
      { includedSubject: 'server-1', validFrom: '2026-12-01T12:00:00.000Z', validUntil: null, grantedBySubject: 'lead', revokedAt: null },
    ];
    expect(grantableMembers(members, inclusions).map((item) => item.subject)).toEqual(['server-2']);
  });

  it('requires a deadline for administrators and formats labels', () => {
    expect(requiresValidUntil('administrator')).toBe(true);
    expect(requiresValidUntil('server')).toBe(false);
    expect(memberLabel({ displayName: '  Ana  ', subject: 'x' })).toBe('Ana');
    expect(memberLabel({ displayName: null, subject: 'x' })).toBe('x');
    expect(validityLabel({ validUntil: null }, (iso) => iso)).toBe('sem prazo');
    expect(validityLabel({ validUntil: '2026-12-10T15:00:00.000Z' }, () => '10/12/2026')).toBe('até 10/12/2026');
  });

  it('converts local datetime to ISO and rejects past values', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T15:00:00.000Z'));
    expect(validUntilFromLocal('')).toEqual({ ok: true, iso: null });
    expect(validUntilFromLocal('2026-12-08T12:00')).toEqual({ ok: false, reason: 'past' });
    const future = validUntilFromLocal('2026-12-10T12:00');
    expect(future.ok).toBe(true);
    if (future.ok) expect(future.iso).toMatch(/^2026-12-10T/);
  });
});
