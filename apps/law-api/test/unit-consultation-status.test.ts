import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import {
  MAX_UNITS_PER_QUERY, parseUnitConsultationStatusBody, registerUnitConsultationStatusRoute, unitConsultationStatusSignature,
} from '../src/unit-consultation-status.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const sentAt = Date.UTC(2026, 11, 24, 12, 0, 0);
const url = '/internal/unit-consultation-status';
const units = ['comarca-modelo/vara-1', 'comarca-modelo/vara-2'];

describe('situação das consultas aos tribunais por unidade', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function build(now = sentAt, workerEnabled = true) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const rows = [{ organization_id: 'comarca-modelo', unit_id: 'vara-2', waiting: '64', failed: '9', oldest_waiting_at: new Date(sentAt - 3 * 3_600_000) }];
    const pool = { execute: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [rows, []]; } } as unknown as Pool;
    app = Fastify();
    registerUnitConsultationStatusRoute(app, pool, { secret, issuer, workerEnabled, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return calls;
  }
  const signed = (nonce: string) => ({
    payload: { issuer, units },
    headers: { 'x-fokus-timestamp': String(sentAt), 'x-fokus-nonce': nonce, 'x-fokus-signature': unitConsultationStatusSignature(secret, String(sentAt), nonce, { issuer, units }) },
  });

  it('devolve só números de cada unidade pedida, sem aceitar repetição', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-consultas-01');
    const response = await app.inject({ method: 'POST', url, ...call });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      worker_enabled: true,
      units: [
        { unit: 'comarca-modelo/vara-1', waiting: 0, failed: 0, oldest_waiting_at: null },
        { unit: 'comarca-modelo/vara-2', waiting: 64, failed: 9, oldest_waiting_at: '2026-12-24T09:00:00.000Z' },
      ],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.sql).toMatch(/^SELECT organization_id, unit_id, /);
    expect(calls[0]?.sql).not.toMatch(/process_id|cnj|result_entries/);
    expect(calls[0]?.params).toEqual(['comarca-modelo', 'vara-1', 'comarca-modelo', 'vara-2']);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it('informa quando a consulta automática está desligada', async () => {
    await build(sentAt, false);
    expect((await app.inject({ method: 'POST', url, ...signed('nonce-sintetico-consultas-02') })).json()).toMatchObject({ worker_enabled: false });
  });

  it('recusa unidades, assinatura ou horário trocados sem consultar o banco', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-consultas-03');
    const attempt = async (change: object) => (await app.inject({ method: 'POST', url, ...call, ...change })).statusCode;
    expect(await attempt({ payload: { issuer, units: ['outra-comarca/vara-9'] } })).toBe(401);
    expect(await attempt({ headers: { ...call.headers, 'x-fokus-signature': '00'.repeat(32) } })).toBe(401);
    expect(await attempt({ headers: {} })).toBe(401);
    await app.close();
    const late = await build(sentAt + PROJECTION_MAX_SKEW_MS + 1);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(401);
    expect([...calls, ...late]).toEqual([]);
  });

  it('aceita só o emissor configurado e uma lista curta de unidades válidas', () => {
    const body = { issuer, units };
    expect(parseUnitConsultationStatusBody(body, issuer)).toEqual(body);
    expect(parseUnitConsultationStatusBody({ ...body, issuer: 'https://outro.example' }, issuer)).toBeNull();
    // A vírgula separa as unidades no texto assinado, então não pode estar dentro de uma delas.
    expect(parseUnitConsultationStatusBody({ ...body, units: ['comarca-modelo/vara-1,vara-2'] }, issuer)).toBeNull();
    expect(parseUnitConsultationStatusBody({ ...body, units: ['vara-sem-organizacao'] }, issuer)).toBeNull();
    expect(parseUnitConsultationStatusBody({ ...body, units: [] }, issuer)).toBeNull();
    expect(parseUnitConsultationStatusBody({ ...body, units: Array(MAX_UNITS_PER_QUERY + 1).fill(units[0]) }, issuer)).toBeNull();
    expect(parseUnitConsultationStatusBody(null, issuer)).toBeNull();
  });
});
