import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { platformNoticeSignature, registerPlatformNoticeRoute, type PlatformNoticeBody } from '../src/platform-notices.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const sentAt = Date.UTC(2026, 11, 25, 12, 0, 0);
const url = '/internal/platform-notices';
const notice: PlatformNoticeBody = {
  issuer, id: 'LNT_01SINTETICO', kind: 'manutencao', starts_at: sentAt, ends_at: sentAt + 3_600_000,
  units: ['comarca-modelo/vara-1', 'comarca-modelo/vara-2'], message: 'O sistema fica fora do ar das 22h às 23h.',
};

describe('avisos do Cloud no topo do Law', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function build(now = sentAt) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    app = Fastify();
    const pool = { execute: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [{ affectedRows: 1 }, []]; } } as unknown as Pool;
    registerPlatformNoticeRoute(app, pool, { secret, issuer, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return calls;
  }
  const signed = (nonce: string, payload: object = notice) => ({
    payload, headers: { 'x-fokus-timestamp': String(sentAt), 'x-fokus-nonce': nonce, 'x-fokus-signature': platformNoticeSignature(secret, String(sentAt), nonce, payload as PlatformNoticeBody) },
  });

  it('grava o aviso assinado, com o carimbo do envio como revisão, e recusa a repetição', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-avisos-01');
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(204);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.params).toEqual([notice.id, 'manutencao', notice.message, JSON.stringify(notice.units), notice.starts_at, notice.ends_at, sentAt]);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it('aceita o aviso para todas as unidades', async () => {
    const calls = await build();
    expect((await app.inject({ method: 'POST', url, ...signed('nonce-sintetico-avisos-02', { ...notice, units: null }) })).statusCode).toBe(204);
    expect(calls[0]?.params[3]).toBeNull();
  });

  it('a assinatura cobre cada campo: trocar qualquer um depois de assinar é recusado', async () => {
    const calls = await build();
    const call = signed('nonce-sintetico-avisos-03');
    const changes: object[] = [{ id: 'LNT_OUTRO' }, { kind: 'comunicado' }, { message: 'Outro texto sintético.' }, { units: null }, { units: ['comarca-modelo/vara-1'] },
      { starts_at: sentAt + 1 }, { ends_at: sentAt + 1 }, { issuer: 'https://outro.example' }];
    for (const change of changes) {
      expect((await app.inject({ method: 'POST', url, headers: call.headers, payload: { ...notice, ...change } })).statusCode, JSON.stringify(change)).toBe(401);
    }
    expect((await app.inject({ method: 'POST', url, payload: notice })).statusCode).toBe(401);
    await app.close();
    const late = await build(sentAt + PROJECTION_MAX_SKEW_MS + 1);
    expect((await app.inject({ method: 'POST', url, ...call })).statusCode).toBe(401);
    expect([...calls, ...late]).toEqual([]);
  });

  it('recusa conteúdo fora do contrato mesmo assinado', async () => {
    const calls = await build();
    const wrong: object[] = [{ kind: 'propaganda' }, { message: 'curto' }, { message: 'a'.repeat(241) }, { message: 'Texto com\nquebra de linha.' },
      { units: [] }, { units: ['sem-barra'] }, { units: Array.from({ length: 501 }, (_, index) => `comarca/vara-${index}`) }, { starts_at: '2026-12-25' }, { id: '../x' }];
    for (const [index, change] of wrong.entries()) {
      const response = await app.inject({ method: 'POST', url, ...signed(`nonce-sintetico-errado-${index}`, { ...notice, ...change }) });
      expect(response.statusCode, JSON.stringify(change).slice(0, 80)).toBe(401);
    }
    expect(calls).toEqual([]);
  });
});
