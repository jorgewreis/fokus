import { describe, expect, it } from 'vitest';
import { daysUntil, expiryNotice } from './subscription-view';

describe('aviso de validade da assinatura (REI-721)', () => {
  const today = '2026-12-11';
  it('conta dias de calendário', () => {
    expect(daysUntil('2026-12-11', today)).toBe(0);
    expect(daysUntil('2027-01-10', today)).toBe(30);
    expect(daysUntil('2026-12-01', today)).toBe(-10);
  });
  it('avisa a 30 dias ou menos e fica quieto acima disso', () => {
    expect(expiryNotice('active', '2027-01-10', null, today)).toBe('A assinatura vence em 30 dias (10/01/2027).');
    expect(expiryNotice('active', '2027-01-11', null, today)).toBeNull();
    expect(expiryNotice('active', '2026-12-12', null, today)).toBe('A assinatura vence em 1 dia (12/12/2026).');
    expect(expiryNotice('active', '2026-12-11', null, today)).toBe('A assinatura vence hoje.');
    expect(expiryNotice('active', '2026-12-01', null, today)).toBe('A validade terminou em 01/12/2026.');
  });
  it('explica tolerância, suspensão e encerramento', () => {
    expect(expiryNotice('grace', '2026-12-01', '2026-12-20', today)).toContain('até 20/12/2026');
    expect(expiryNotice('suspended', null, null, today)).toContain('suspensa');
    expect(expiryNotice('cancelled', null, null, today)).toContain('encerrada');
    expect(expiryNotice('none', null, null, today)).toBeNull();
  });
});
