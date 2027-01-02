import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { MAX_GRANTS_PER_REQUEST, MESSAGE_CREDITS_PATH, messageCreditsSignature, registerMessageCreditIngestRoute } from '../src/message-credits.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const sentAt = Date.UTC(2027, 0, 2, 12, 0, 0);
const grant = { id: 'LMC-01ARZ3NDEKTSV4RRFFQ69G5FAV', amount: 100, origin: 'courtesy', granted_at: sentAt };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

describe('créditos do WhatsApp recebidos do Cloud', () => {
  let app: FastifyInstance;
  let writes: unknown[][];
  afterEach(async () => { await app?.close(); });

  async function build(options: { now?: number; unitExists?: boolean } = {}) {
    writes = [];
    const pool = { execute: async (sql: string, params: unknown[]) => {
      if (sql.startsWith('INSERT')) { writes.push(params); return [{ affectedRows: 1 }, []]; }
      if (sql.includes('FROM law_units')) return [options.unitExists === false ? [] : [{ 1: 1 }], []];
      return [[{ balance: '100', granted: '100' }], []];
    } } as unknown as Pool;
    app = Fastify();
    registerMessageCreditIngestRoute(app, pool, { secret, issuer, now: () => options.now ?? sentAt, nonces: memoryInternalNonceRegistry() });
    await app.ready();
  }
  let count = 0;
  const signed = (content: unknown, unit = 'comarca-modelo/vara-1') => {
    const payload = typeof content === 'string' ? content : encode(content);
    const nonce = `nonce-sintetico-creditos-${count += 1}`;
    return { payload: { issuer, unit, payload },
      headers: { 'x-fokus-timestamp': String(sentAt), 'x-fokus-nonce': nonce, 'x-fokus-signature': messageCreditsSignature(secret, String(sentAt), nonce, { issuer, unit, payload }) } };
  };
  const post = (call: object) => app.inject({ method: 'POST', url: MESSAGE_CREDITS_PATH, ...call });

  it('grava a concessão e devolve o saldo; a mesma chamada não se repete', async () => {
    await build();
    const call = signed({ grants: [grant] });
    const response = await post(call);
    expect([response.statusCode, response.headers['cache-control'], response.json()]).toEqual([200, 'no-store', { balance: 100, granted: 100, revoked: {} }]);
    expect(writes).toEqual([[grant.id, 'comarca-modelo', 'vara-1', 'courtesy', 100, 100, new Date(sentAt), null]]);
    expect((await post(call)).statusCode).toBe(409);
    expect((await post(signed({ grants: [] }))).json()).toEqual({ balance: 100, granted: 100, revoked: {} });
    expect(writes).toHaveLength(1);
  });

  it('recusa assinatura, unidade, conteúdo ou horário trocados sem gravar', async () => {
    await build();
    const call = signed({ grants: [grant] });
    expect((await post({ ...call, payload: { ...call.payload, unit: 'comarca-modelo/vara-2' } })).statusCode).toBe(401);
    expect((await post({ ...call, payload: { ...call.payload, payload: encode({ grants: [{ ...grant, amount: 9999 }] }) } })).statusCode).toBe(401);
    expect((await post({ ...call, payload: { ...call.payload, issuer: 'https://outro.example' } })).statusCode).toBe(401);
    expect((await post({ ...call, headers: {} })).statusCode).toBe(401);
    await app.close();
    await build({ now: sentAt + PROJECTION_MAX_SKEW_MS + 1 });
    expect((await post(call)).statusCode).toBe(401);
    expect(writes).toEqual([]);
  });

  it('recebe a recarga e o pacote mensal com o vencimento, e a compra devolvida', async () => {
    await build();
    const expires = sentAt + 86_400_000;
    const bought = ['top_up', 'monthly'].map((origin, index) => ({ ...grant, id: grant.id.slice(0, -1) + index, origin, expires_at: expires }));
    // Concessão que a unidade não tem: fica fora da resposta, e o Cloud tenta de novo.
    expect((await post(signed({ grants: bought, revocations: [] }))).json()).toEqual({ balance: 100, granted: 100, revoked: {} });
    expect(writes.map((row) => [row[3], row[7]])).toEqual([['top_up', new Date(expires)], ['monthly', new Date(expires)]]);
    for (const change of [{ expires_at: undefined }, { expires_at: sentAt }, { expires_at: 'amanhã' }, { expires_at: 2_147_483_648_000 }, { origin: 'courtesy' }]) {
      expect((await post(signed({ grants: [{ ...bought[0], ...change }] }))).statusCode).toBe(422);
    }
    for (const revocations of ['LMC-1', ['LMC-1'], [null], Array.from({ length: MAX_GRANTS_PER_REQUEST + 1 }, () => grant.id)]) {
      expect((await post(signed({ grants: [], revocations }))).statusCode).toBe(422);
    }
  });

  it('recusa a lista inteira quando uma concessão foge do contrato', async () => {
    await build();
    const wrong = [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { amount: '100' }, { amount: 100_001 }, { id: 'LMC-1' }, { id: 1 }, { origin: 'recharge' }, { granted_at: 'hoje' }, { granted_at: 0 }];
    for (const change of wrong) expect((await post(signed({ grants: [grant, { ...grant, ...change }] }))).statusCode).toBe(422);
    for (const content of ['não é base64 de json', encode(null), encode({}), encode({ grants: [null] }), encode({ grants: Array.from({ length: MAX_GRANTS_PER_REQUEST + 1 }, () => grant) })]) {
      expect((await post(signed(content))).statusCode).toBe(422);
    }
    await app.close();
    await build({ unitExists: false });
    expect((await post(signed({ grants: [grant] }))).json()).toEqual({ error: 'unit_not_found' });
    expect(writes).toEqual([]);
  });
});
