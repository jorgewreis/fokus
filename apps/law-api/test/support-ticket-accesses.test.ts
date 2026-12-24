import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import {
  MAX_TICKETS_PER_QUERY, parseSupportTicketAccessesBody, registerSupportTicketAccessesRoute, supportTicketAccessesSignature,
} from '../src/support-ticket-accesses.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const sentAt = Date.UTC(2026, 11, 24, 12, 0, 0);
const url = '/internal/support-ticket-accesses';

describe('consulta das entradas de suporte por chamado', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  async function build(now = sentAt + 1000) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const rows = [{ organization_id: 'comarca-modelo', unit_id: 'vara-2', ticket_id: 'CH-0142', access_count: 1 }];
    const pool = { execute: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [rows, []]; } } as unknown as Pool;
    app = Fastify();
    registerSupportTicketAccessesRoute(app, pool, { secret, issuer, accessLimit: 5, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return calls;
  }
  const signed = (nonce: string, tickets = ['CH-0142', 'CH-0139'], subject = 'USR-SUPORTE-01') => ({
    payload: { issuer, subject, tickets },
    headers: { 'x-fokus-timestamp': String(sentAt), 'x-fokus-nonce': nonce, 'x-fokus-signature': supportTicketAccessesSignature(secret, String(sentAt), nonce, { issuer, subject, tickets }) },
  });

  it('devolve o limite e as entradas da conta nos chamados pedidos, sem aceitar repetição', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-entradas-01');
    const response = await app.inject({ method: 'POST', url, ...call });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ limit: 5, accesses: [{ organization_id: 'comarca-modelo', unit_id: 'vara-2', ticket: 'CH-0142', count: 1 }] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.sql).toMatch(/^SELECT /);
    expect(calls[0]?.params).toEqual([issuer, 'USR-SUPORTE-01', 'CH-0142', 'CH-0139']);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it('recusa conta, chamados, assinatura ou horário trocados sem consultar o banco', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-entradas-02');
    const attempt = async (change: object) => (await app.inject({ method: 'POST', url, ...call, ...change })).statusCode;
    expect(await attempt({ payload: { ...call.payload, subject: 'USR-OUTRA' } })).toBe(401);
    expect(await attempt({ payload: { ...call.payload, tickets: ['CH-0142'] } })).toBe(401);
    expect(await attempt({ headers: { ...call.headers, 'x-fokus-signature': '00'.repeat(32) } })).toBe(401);
    await app.close();
    const late = await build(sentAt + PROJECTION_MAX_SKEW_MS + 1);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(401);
    expect([...calls, ...late]).toEqual([]);
  });

  it('aceita só o emissor configurado e uma lista curta de chamados válidos', () => {
    const body = { issuer, subject: 'USR-SUPORTE-01', tickets: ['CH-0142'] };
    expect(parseSupportTicketAccessesBody(body, issuer)).toEqual(body);
    expect(parseSupportTicketAccessesBody({ ...body, issuer: 'https://outro.example' }, issuer)).toBeNull();
    // A vírgula separa os chamados no texto assinado, então não pode estar dentro de um deles.
    expect(parseSupportTicketAccessesBody({ ...body, tickets: ['CH-0142,CH-0139'] }, issuer)).toBeNull();
    expect(parseSupportTicketAccessesBody({ ...body, tickets: [] }, issuer)).toBeNull();
    expect(parseSupportTicketAccessesBody({ ...body, tickets: Array(MAX_TICKETS_PER_QUERY + 1).fill('CH-0142') }, issuer)).toBeNull();
    expect(parseSupportTicketAccessesBody(null, issuer)).toBeNull();
  });
});
