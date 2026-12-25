import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { registerUnitDirectoryRoute, unitDirectorySignature } from '../src/unit-directory.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const sentAt = Date.UTC(2026, 11, 25, 12, 0, 0);
const url = '/internal/unit-directory';

describe('unidades do Law que o Cloud pode ligar', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function build(now = sentAt) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const rows = [
      { organization_id: 'comarca-modelo', unit_id: 'vara-1', name: '1ª Vara Modelo', organization: 'Comarca Modelo', people: '18' },
      { organization_id: 'comarca-modelo', unit_id: 'vara-2', name: '2ª Vara Modelo', organization: 'Comarca Modelo', people: '0' },
    ];
    const pool = { execute: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [rows, []]; } } as unknown as Pool;
    app = Fastify();
    registerUnitDirectoryRoute(app, pool, { secret, issuer, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return calls;
  }
  const signed = (nonce: string) => ({
    payload: { issuer },
    headers: { 'x-fokus-timestamp': String(sentAt), 'x-fokus-nonce': nonce, 'x-fokus-signature': unitDirectorySignature(secret, String(sentAt), nonce, issuer) },
  });

  it('devolve nome, organização e quantas pessoas têm acesso, sem aceitar repetição', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-unidades-01');
    const response = await app.inject({ method: 'POST', url, ...call });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      units: [
        { unit: 'comarca-modelo/vara-1', name: '1ª Vara Modelo', organization: 'Comarca Modelo', people: 18 },
        { unit: 'comarca-modelo/vara-2', name: '2ª Vara Modelo', organization: 'Comarca Modelo', people: 0 },
      ],
    });
    expect(calls).toHaveLength(1);
    // Só unidade e organização ativas; nenhuma pessoa é identificada.
    expect(calls[0]?.sql).toMatch(/unit\.status = 'active' AND organization\.status = 'active'/);
    expect(calls[0]?.sql).not.toMatch(/subject\s*,|email|name AS person/);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it('recusa emissor, assinatura ou horário trocados sem consultar o banco', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-unidades-02');
    const attempt = async (change: object) => (await app.inject({ method: 'POST', url, ...call, ...change })).statusCode;
    expect(await attempt({ payload: { issuer: 'https://outro.example' } })).toBe(401);
    expect(await attempt({ payload: {} })).toBe(401);
    expect(await attempt({ headers: { ...call.headers, 'x-fokus-signature': '00'.repeat(32) } })).toBe(401);
    expect(await attempt({ headers: {} })).toBe(401);
    await app.close();
    const late = await build(sentAt + PROJECTION_MAX_SKEW_MS + 1);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(401);
    expect([...calls, ...late]).toEqual([]);
  });
});
