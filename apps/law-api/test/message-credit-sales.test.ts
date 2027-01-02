import type { LawSession } from '@fokus/auth';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { authorizationErrors } from '../src/authorization-routes.js';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { registerDomainErrors } from '../src/http-errors.js';
import { registerMessageCreditSalesRoutes } from '../src/message-credit-sales.js';
import { FixedWindowLimiter } from '../src/rate-limit.js';
import { serviceSignature, type CloudServiceConfig } from '../src/unit-invitations.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cloud: CloudServiceConfig = { baseUrl: 'https://cloud.synthetic.test', secret: 's'.repeat(40) };
const session = { issuer: 'https://cloud.synthetic.test', subject: 'USR1', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
const who = { actor_subject: 'USR1', organization_id: 'org', unit_id: 'unit' };
const id = 'LCO-01ARZ3NDEKTSV4RRFFQ69G5FAV';
const order = { id, kind: 'top_up', credits: 500, amount: 50, status: 'aguardando_pagamento', created_at: '2027-01-02T12:00:00+00:00', paid_at: null, expires_at: null, checkout_url: 'https://pagamento.test/1', refundable: false, refund_amount: null };
const sales = { open: true, refund_days: 7, top_up_months: 12, monthly_months: 3, sizes: [{ credits: 200, amount: 20 }], monthly_refusal: null, pack: { credits: 200, amount: 20 }, orders: [order] };
const requestId = '7f2c1b1e-2f4e-4b56-9a51-1f0f5b9f0a11';

describe('compra de créditos do WhatsApp pelo Law', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });

  async function build(reply: { status?: number; body?: unknown; down?: boolean }, options: { cloud?: null; support?: boolean; permissions?: AuthorizationSnapshot['permissions']; writes?: number } = {}) {
    const sent: Array<{ path: string; body: Record<string, unknown>; signed: boolean }> = [];
    const audits: string[] = [];
    const details: string[] = [];
    const pool = { execute: async (_sql: string, args: unknown[]) => { audits.push(String(args[5])); details.push(String(args[8])); return [{ affectedRows: 1 }]; } } as unknown as Pool;
    app = buildRouteTestApp({ session: options.support ? { ...session, support: {} } as unknown as LawSession : session,
      authorization: syntheticAuthorization(options.permissions ?? ['subscription.read'], { role: 'administrator', roles: ['administrator'], moduleEnabled: true }) });
    registerDomainErrors(app, authorizationErrors);
    registerMessageCreditSalesRoutes(app, pool, options.cloud === null ? null : cloud, { limits: { read: new FixedWindowLimiter({ max: 30, windowMs: 60_000 }), write: new FixedWindowLimiter({ max: options.writes ?? 10, windowMs: 60_000 }) }, fetch: (async (url: string, init: RequestInit) => {
      const path = url.replace(cloud.baseUrl, ''); const headers = init.headers as Record<string, string>;
      sent.push({ path, body: JSON.parse(init.body as string) as Record<string, unknown>,
        signed: headers['x-fokus-signature'] === serviceSignature(cloud.secret, headers['x-fokus-timestamp']!, headers['x-fokus-nonce']!, 'POST', path, init.body as string) });
      if (reply.down) throw new Error('sem rede');
      return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
    }) as unknown as typeof fetch });
    await app.ready();
    const call = async (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => { const response = await app!.inject({ method, url, ...(payload ? { payload } : {}) }); return { status: response.statusCode, body: response.json() as Record<string, unknown> }; };
    return { call, sent, audits, details };
  }

  it('pede ao Cloud em nome da pessoa e devolve as compras no formato da tela', async () => {
    const { call, sent, audits } = await build({ body: { ...sales, orders: [order, { ...order, checkout_url: 'javascript:alert(1)' }] } });
    const { status, body } = await call('GET', '/unit/message-credits/sales');
    expect(status).toBe(200);
    expect(body).toMatchObject({ open: true, refundDays: 7, pack: { credits: 200, amount: 20 }, orders: [{ id, checkoutUrl: 'https://pagamento.test/1' }, { checkoutUrl: null }] });
    expect(sent).toEqual([{ path: '/api/internal/law/message-credits/sales', body: who, signed: true }]);
    expect(audits).toEqual([]);
  });

  it('abre o pagamento, muda o pacote e pede a devolução, e registra cada um na auditoria', async () => {
    const buy = await build({ body: { checkout_url: 'https://pagamento.test/1' } });
    expect(await buy.call('POST', '/unit/message-credits/orders', { credits: 500, requestId })).toEqual({ status: 200, body: { checkoutUrl: 'https://pagamento.test/1' } });
    expect([buy.sent[0]!.body, buy.audits]).toEqual([{ ...who, credits: 500, request_id: requestId }, ['unit.message_credits.order_started']]);
    await app!.close();
    const pack = await build({ body: { confirmed: false, sales } });
    expect((await pack.call('PUT', '/unit/message-credits/pack', { credits: null })).body).toMatchObject({ confirmed: false, sales: { open: true } });
    expect([pack.sent[0]!.body, pack.audits]).toEqual([{ ...who, credits: null }, ['unit.message_credits.pack_changed']]);
    await app!.close();
    const refund = await build({ body: { result: 'refunded', amount: 38, credits: 380, sales } });
    expect((await refund.call('POST', `/unit/message-credits/orders/${id}/refund`)).body).toMatchObject({ result: 'refunded', amount: 38, credits: 380 });
    expect([refund.sent[0]!.body, refund.audits]).toEqual([{ ...who, order_id: id }, ['unit.message_credits.refund_requested']]);
  });

  it('repassa o motivo da recusa e, sem resposta, registra o pedido sem confirmação', async () => {
    const refused = await build({ status: 422, body: { message: 'Escolha uma das quantidades oferecidas.' } });
    expect(await refused.call('POST', '/unit/message-credits/orders', { credits: 7, requestId })).toEqual({ status: 422, body: { error: 'cloud_refused', reason: 'Escolha uma das quantidades oferecidas.' } });
    expect(refused.audits).toEqual([]);
    await app!.close();
    for (const reply of [{ down: true }, { status: 502 }, { body: { checkout_url: 'http://sem-cadeado.test' } }, { body: {} }]) {
      const { call, audits } = await build(reply);
      // A resposta que veio sem o endereço do pagamento também fica registrada: o pedido existe no Cloud.
      expect((await call('POST', '/unit/message-credits/orders', { credits: 200, requestId })).body).toEqual({ error: 'cloud_unavailable' });
      expect((await call('GET', '/unit/message-credits/sales')).status).toBe(502);
      expect(audits).toEqual(['unit.message_credits.order_started']);
      await app!.close();
    }
    const lost = await build({ down: true });
    await lost.call('PUT', '/unit/message-credits/pack', { credits: 200 });
    expect(JSON.parse(lost.details[0]!)).toMatchObject({ changes: { credits: { to: 200 }, refundResult: { to: 'unconfirmed' } } });
  });

  it('limita os pedidos de cada pessoa antes de chegar ao Cloud, e repassa o limite de lá', async () => {
    const { call, sent } = await build({ body: { checkout_url: 'https://pagamento.test/1' } }, { writes: 1 });
    expect((await call('POST', '/unit/message-credits/orders', { credits: 200, requestId })).status).toBe(200);
    expect(await call('POST', '/unit/message-credits/orders', { credits: 200, requestId })).toMatchObject({ status: 429, body: { error: 'credit_sales_busy' } });
    expect(sent).toHaveLength(1);
    await app!.close();
    const busy = await build({ status: 429 });
    expect((await busy.call('GET', '/unit/message-credits/sales')).status).toBe(429);
  });

  it('só quem consulta a assinatura compra: sem permissão, pelo suporte ou sem o Cloud, nada é pedido', async () => {
    for (const [options, status] of [[{ permissions: ['work.read'] }, 403], [{ support: true }, 403], [{ cloud: null }, 503]] as Array<[Parameters<typeof build>[1], number]>) {
      const { call, sent } = await build({ body: sales }, options);
      expect((await call('GET', '/unit/message-credits/sales')).status).toBe(status);
      expect((await call('PUT', '/unit/message-credits/pack', { credits: 200 })).status).toBe(status);
      expect((await call('POST', `/unit/message-credits/orders/${id}/refund`)).status).toBe(status);
      expect(sent).toEqual([]);
      await app!.close();
    }
    const { call, sent } = await build({ body: sales });
    for (const [url, payload] of [['/unit/message-credits/orders', { credits: 200, requestId: 'x' }], ['/unit/message-credits/orders', { requestId }], ['/unit/message-credits/orders/LCO-1/refund', undefined]] as const) expect((await call('POST', url, payload)).status).toBeGreaterThanOrEqual(400);
    expect(sent).toEqual([]);
  });
});
