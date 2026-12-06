import { describe, expect, it } from 'vitest';
import {
  parseUnitProjectionBody,
  projectionSignature,
  verifyProjectionSignature,
  PROJECTION_MAX_SKEW_MS,
  type UnitProjectionRequest,
} from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const request: UnitProjectionRequest = {
  issuer, subject: 'USR-01ABC', organizationId: 'tjba', unitId: '1vcrime-ilheus', roleCode: 'server',
};
const timestamp = String(Date.UTC(2026, 11, 6, 20, 0, 0));
const now = Date.UTC(2026, 11, 6, 20, 0, 30);

describe('projeção de lotação do Cloud para o Law', () => {
  it('aceita assinatura válida dentro da janela de tempo', () => {
    const signature = projectionSignature(secret, timestamp, request);
    expect(verifyProjectionSignature(secret, timestamp, signature, request, now)).toBe(true);
  });

  it('rejeita assinatura de outro segredo, de outro papel ou de carimbo antigo', () => {
    const signature = projectionSignature(secret, timestamp, request);
    expect(verifyProjectionSignature('outro-segredo-com-mais-de-trinta-e-dois-bytes', timestamp, signature, request, now)).toBe(false);
    expect(verifyProjectionSignature(secret, timestamp, signature, { ...request, roleCode: 'administrator' }, now)).toBe(false);
    expect(verifyProjectionSignature(secret, timestamp, signature, request, now + PROJECTION_MAX_SKEW_MS + 1)).toBe(false);
    expect(verifyProjectionSignature(secret, timestamp, 'zz', request, now)).toBe(false);
  });

  it('aceita apenas os papéis do Law e o emissor configurado', () => {
    const valid = { issuer, subject: 'USR-01ABC', organization_id: 'tjba', unit_id: '1vcrime-ilheus', role_code: 'lead' };
    expect(parseUnitProjectionBody(valid, issuer)).toEqual({ ...request, roleCode: 'lead' });
    expect(parseUnitProjectionBody({ ...valid, role_code: 'unit_admin' }, issuer)).toBeNull();
    expect(parseUnitProjectionBody({ ...valid, issuer: 'https://outro.example' }, issuer)).toBeNull();
    expect(parseUnitProjectionBody({ ...valid, subject: 'USR 01; DROP' }, issuer)).toBeNull();
    expect(parseUnitProjectionBody({ ...valid, unit_id: 'Unidade Maiúscula' }, issuer)).toBeNull();
  });

  it('aceita a suspensão com papel nulo', () => {
    const suspended = { issuer, subject: 'USR-01ABC', organization_id: 'tjba', unit_id: '1vcrime-ilheus', role_code: null };
    expect(parseUnitProjectionBody(suspended, issuer)?.roleCode).toBeNull();
  });
});
