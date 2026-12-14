import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import {
  parseSupportRevocationBody, registerSupportRevocationRoute, supportRevocationSignature, verifySupportRevocationSignature,
} from '../src/support-revocation.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const timestamp = String(Date.UTC(2026, 11, 14, 12, 0, 0));
const now = Date.UTC(2026, 11, 14, 12, 0, 30);
const request = { issuer, subject: 'USR-SUPORTE-01' };

describe('assinatura da revogação de suporte', () => {
  it('aceita a assinatura válida e recusa conta, identificador, segredo ou horário trocados', () => {
    const signature = supportRevocationSignature(secret, timestamp, 'nonce-sintetico-revogacao', request);
    expect(verifySupportRevocationSignature(secret, timestamp, 'nonce-sintetico-revogacao', signature, request, now)).toBe(true);
    expect(verifySupportRevocationSignature(secret, timestamp, 'nonce-sintetico-revogacao', signature, { ...request, subject: 'USR-OUTRA' }, now)).toBe(false);
    expect(verifySupportRevocationSignature(secret, timestamp, 'outro-nonce-sintetico-01', signature, request, now)).toBe(false);
    expect(verifySupportRevocationSignature('outro-segredo-com-mais-de-trinta-e-dois-bytes', timestamp, 'nonce-sintetico-revogacao', signature, request, now)).toBe(false);
    expect(verifySupportRevocationSignature(secret, timestamp, 'nonce-sintetico-revogacao', signature, request, now + PROJECTION_MAX_SKEW_MS + 1)).toBe(false);
  });
  it('aceita só o emissor configurado e conta com formato válido', () => {
    expect(parseSupportRevocationBody({ issuer, subject: 'USR-SUPORTE-01' }, issuer)).toEqual(request);
    expect(parseSupportRevocationBody({ issuer: 'https://outro.example', subject: 'USR-SUPORTE-01' }, issuer)).toBeNull();
    expect(parseSupportRevocationBody({ issuer, subject: 'USR 01; DROP' }, issuer)).toBeNull();
    expect(parseSupportRevocationBody(null, issuer)).toBeNull();
  });
});

describe('rota de revogação de suporte', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());

  async function build() {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = { execute: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [{ affectedRows: 2 }, []]; } } as unknown as Pool;
    app = Fastify();
    registerSupportRevocationRoute(app, pool, { secret, issuer, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return calls;
  }
  const signed = (nonce: string, subject = 'USR-SUPORTE-01') => ({
    payload: { issuer, subject },
    headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce, 'x-fokus-signature': supportRevocationSignature(secret, timestamp, nonce, { issuer, subject }) },
  });

  it('apaga só as sessões de suporte da conta e recusa a repetição', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-revogacao-01');
    const response = await app.inject({ method: 'POST', url: '/internal/support-revocations', ...call });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'revoked', sessions: 2 });
    expect(calls).toEqual([{ sql: 'DELETE FROM law_support_sessions WHERE issuer = ? AND subject = ?', params: [issuer, 'USR-SUPORTE-01'] }]);
    expect((await app.inject({ method: 'POST', url: '/internal/support-revocations', ...call })).statusCode).toBe(409);
    expect(calls).toHaveLength(1);
  });
  it('recusa assinatura inválida ou conta trocada sem tocar no banco', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-revogacao-02');
    expect((await app.inject({ method: 'POST', url: '/internal/support-revocations', payload: { issuer, subject: 'USR-OUTRA' }, headers: call.headers })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/internal/support-revocations', payload: call.payload, headers: { ...call.headers, 'x-fokus-signature': '00'.repeat(32) } })).statusCode).toBe(401);
    expect(calls).toEqual([]);
  });
});
