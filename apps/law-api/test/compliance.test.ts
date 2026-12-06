import { describe, expect, it } from 'vitest';
import {
  LAW_COMPLIANCE_EVENT_KINDS,
  LAW_RECIPIENT_STATUSES,
  lawComplianceClosureSchema,
  lawComplianceEventSchema,
  lawExpeditionRecipientRegistrationSchema,
} from '@fokus/contracts';
import { deriveRecipientStatus, isFinalStatus, normalizeComplianceEvent } from '../src/compliance.js';

const now = new Date('2026-12-06T12:00:00.000Z');

describe('expedition compliance contracts', () => {
  it('keeps closure out of the event endpoint, which only records recipient movements', () => {
    expect(LAW_COMPLIANCE_EVENT_KINDS).toEqual(['attempt', 'return', 'partial', 'complied', 'not_complied']);
    expect(lawComplianceEventSchema.properties.kind.enum).not.toContain('closure');
    expect(lawComplianceEventSchema.additionalProperties).toBe(false);
  });

  it('exposes strict JSON schemas for recipients and closure', () => {
    expect(lawExpeditionRecipientRegistrationSchema).toMatchObject({ additionalProperties: false, required: ['name'] });
    expect(lawExpeditionRecipientRegistrationSchema.properties.name).toMatchObject({ minLength: 1, maxLength: 200 });
    expect(lawComplianceClosureSchema).toMatchObject({ additionalProperties: false });
    expect(LAW_RECIPIENT_STATUSES).toContain('pending');
  });
});

describe('recipient status derivation', () => {
  it('reports pending without history and the last movement otherwise', () => {
    expect(deriveRecipientStatus([])).toBe('pending');
    expect(deriveRecipientStatus(['attempt'])).toBe('attempted');
    expect(deriveRecipientStatus(['attempt', 'return'])).toBe('returned');
    expect(deriveRecipientStatus(['partial', 'attempt', 'complied'])).toBe('complied');
    expect(deriveRecipientStatus(['complied', 'not_complied'])).toBe('not_complied');
  });

  it('treats only complied and not complied as final outcomes', () => {
    expect(isFinalStatus('complied')).toBe(true);
    expect(isFinalStatus('not_complied')).toBe(true);
    for (const status of ['pending', 'attempted', 'returned', 'partial'] as const) expect(isFinalStatus(status)).toBe(false);
  });
});

describe('normalizeComplianceEvent', () => {
  it('requires a reason for returns and for non-compliance', () => {
    expect(() => normalizeComplianceEvent({ kind: 'return' }, now)).toThrow(TypeError);
    expect(() => normalizeComplianceEvent({ kind: 'not_complied', observation: 'sem motivo' }, now)).toThrow(TypeError);
    expect(normalizeComplianceEvent({ kind: 'return', reason: 'endereço incompleto' }, now).reason).toBe('endereço incompleto');
  });

  it('accepts attempts, partial and full compliance with optional observations', () => {
    for (const kind of ['attempt', 'partial', 'complied'] as const) {
      expect(normalizeComplianceEvent({ kind }, now)).toMatchObject({ kind, reason: null, observation: null, occurredAt: now });
    }
  });

  it('rejects text with surrounding whitespace, empty text and dates in the future', () => {
    expect(() => normalizeComplianceEvent({ kind: 'partial', observation: ' x' }, now)).toThrow(TypeError);
    expect(() => normalizeComplianceEvent({ kind: 'partial', observation: '' }, now)).toThrow(TypeError);
    expect(() => normalizeComplianceEvent({ kind: 'attempt', occurredAt: '2026-12-07T12:00:00.000Z' }, now)).toThrow(TypeError);
    expect(() => normalizeComplianceEvent({ kind: 'attempt', occurredAt: 'não é data' }, now)).toThrow(TypeError);
  });

  it('keeps a past date chosen by the operator, such as the day a return arrived', () => {
    const occurredAt = normalizeComplianceEvent({ kind: 'attempt', occurredAt: '2026-12-01T09:30:00.000Z' }, now).occurredAt;
    expect(occurredAt.toISOString()).toBe('2026-12-01T09:30:00.000Z');
  });
});
