import { describe, expect, it } from 'vitest';
import { validateDocument } from '../src/expeditions.js';

describe('validateDocument', () => {
  it('accepts the document of an expedition with sectors and a calendar date', () => {
    expect(() => validateDocument({
      type: 'Mandado de citação', number: '0042/2026', recipient: 'Réu Sintético',
      originSector: 'Gabinete', fulfillmentSector: 'Cartório', plannedSendDate: '2026-12-10',
    })).not.toThrow();
  });

  it('accepts only the type', () => {
    expect(() => validateDocument({ type: 'Ofício' })).not.toThrow();
  });

  it.each([
    [{ type: '' }],
    [{ type: ' Ofício' }],
    [{ type: 'Ofício', recipient: '   ' }],
    [{ type: 'Ofício', number: 'x'.repeat(61) }],
    [{ type: 'Ofício', plannedSendDate: '10/12/2026' }],
    [{ type: 'Ofício', plannedSendDate: '2026-02-30' }],
  ])('refuses %j', (document) => {
    expect(() => validateDocument(document)).toThrow(TypeError);
  });
});
