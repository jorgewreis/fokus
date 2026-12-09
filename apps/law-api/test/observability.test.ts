import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { lawFastifyOptions, registerErrorBoundary, requestIdFrom } from '../src/observability.js';

describe('requestIdFrom', () => {
  it('preserva identificador seguro e gera outro quando o recebido é inseguro', () => {
    expect(requestIdFrom('abc-123_x.y:z')).toBe('abc-123_x.y:z');
    expect(requestIdFrom('a'.repeat(129))).not.toBe('a'.repeat(129));
    expect(requestIdFrom('ok\nInjected: 1')).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestIdFrom(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('observabilidade da API', () => {
  it('devolve o identificador da requisição no cabeçalho de resposta', async () => {
    const app = Fastify(lawFastifyOptions(false));
    registerErrorBoundary(app);
    app.get('/ping', async () => ({ ok: true }));
    const response = await app.inject({ method: 'GET', url: '/ping', headers: { 'x-request-id': 'trace-42' } });
    expect(response.headers['x-request-id']).toBe('trace-42');
    await app.close();
  });

  it('responde 500 genérico sem vazar a mensagem interna e com identificador', async () => {
    const app = Fastify(lawFastifyOptions(false));
    registerErrorBoundary(app);
    app.get('/boom', async () => { throw new Error('segredo interno do banco'); });
    const response = await app.inject({ method: 'GET', url: '/boom', headers: { 'x-request-id': 'trace-7' } });
    expect(response.statusCode).toBe(500);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ error: 'internal_error', requestId: 'trace-7' });
    expect(response.body).not.toContain('segredo');
    await app.close();
  });

  it('mantém erros de cliente (4xx) com o status original', async () => {
    const app = Fastify(lawFastifyOptions(false));
    registerErrorBoundary(app);
    app.get('/bad', async () => { const e = new Error('pedido inválido') as Error & { statusCode: number }; e.statusCode = 400; throw e; });
    const response = await app.inject({ method: 'GET', url: '/bad' });
    expect(response.statusCode).toBe(400);
    await app.close();
  });
});
