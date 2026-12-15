import Fastify from 'fastify';
import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { LAW_BODY_LIMIT_BYTES, LAW_REQUEST_TIMEOUT_MS, lawFastifyOptions, lawLoggerOptions, registerErrorBoundary, registerSecurityHeaders } from '../src/observability.js';

describe('observabilidade da API', () => {
  it('gera o identificador da requisição sem copiar o cabeçalho recebido', async () => {
    const app = Fastify(lawFastifyOptions(false));
    registerErrorBoundary(app);
    app.get('/ping', async () => ({ ok: true }));
    const response = await app.inject({ method: 'GET', url: '/ping', headers: { 'x-request-id': 'trace-42' } });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-request-id']).not.toBe('trace-42');
    await app.close();
  });

  it('responde 500 genérico sem vazar a mensagem interna e com identificador', async () => {
    const app = Fastify(lawFastifyOptions(false));
    registerErrorBoundary(app);
    app.get('/boom', async () => { throw new Error('segredo interno do banco'); });
    const response = await app.inject({ method: 'GET', url: '/boom', headers: { 'x-request-id': 'trace-7' } });
    expect(response.statusCode).toBe(500);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ error: 'internal_error', requestId: response.headers['x-request-id'] });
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

  it('registra rota parametrizada, status e duração sem dados da requisição ou do erro', async () => {
    const logs: string[] = [];
    const sink = new Writable({ write(chunk: Buffer, _encoding, done) { logs.push(chunk.toString()); done(); } });
    const app = Fastify({ ...lawFastifyOptions(false), logger: undefined, loggerInstance: pino({ ...lawLoggerOptions, level: 'trace' }, sink) });
    registerErrorBoundary(app);
    app.post('/processes/:cnj', async () => {
      throw Object.assign(new Error('marcador-erro', { cause: new Error('marcador-causa') }), {
        code: 'ER_BAD_FIELD_ERROR', sql: 'marcador-sql', rawPacket: Buffer.from('marcador-pacote'),
      });
    });
    try {
      const response = await app.inject({ method: 'POST', url: '/processes/marcador-caminho?q=marcador-query', payload: { data: 'marcador-corpo' },
        headers: { 'x-request-id': 'marcador-id', authorization: 'marcador-credencial', cookie: 'session=marcador-cookie' } });
      const missing = await app.inject({ url: '/sem-rota/marcador-404' });
      expect(response.statusCode).toBe(500);
      expect(missing.statusCode).toBe(404);
      expect(logs.join('')).not.toContain('marcador-');
      const entries: unknown[] = logs.map((line) => JSON.parse(line));
      expect(entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ reqId: response.headers['x-request-id'], err: { type: 'error', code: 'ER_BAD_FIELD_ERROR' } }),
        expect.objectContaining({ reqId: response.headers['x-request-id'], method: 'POST', route: '/processes/:cnj', statusCode: 500, responseTime: expect.any(Number) }),
        expect.objectContaining({ reqId: missing.headers['x-request-id'], route: '<unmatched>', statusCode: 404 }),
      ]));
    } finally { await app.close(); }
  });
});

describe('logger e cabeçalhos de segurança', () => {
  it('usa uma instância pino própria quando o log está ligado e nenhuma quando está desligado', () => {
    const on = lawFastifyOptions(true);
    expect(on.loggerInstance).toBeDefined();
    expect(on.loggerInstance?.level).toBe('info');
    expect('logger' in on).toBe(false);
    expect(lawFastifyOptions(false).logger).toBe(false);
  });

  it('declara os limites do servidor e recusa corpo maior que 1 MiB com 413', async () => {
    const options = lawFastifyOptions(false);
    expect(options.bodyLimit).toBe(LAW_BODY_LIMIT_BYTES);
    expect(options.requestTimeout).toBe(LAW_REQUEST_TIMEOUT_MS);
    const app = Fastify(options);
    registerErrorBoundary(app);
    app.post('/echo', async (request) => ({ size: JSON.stringify(request.body).length }));
    const tooBig = await app.inject({ method: 'POST', url: '/echo', payload: { text: 'x'.repeat(LAW_BODY_LIMIT_BYTES) } });
    expect(tooBig.statusCode).toBe(413);
    const fits = await app.inject({ method: 'POST', url: '/echo', payload: { text: 'x'.repeat(16_384) } });
    expect(fits.statusCode).toBe(200);
    await app.close();
  });

  it('só envia HSTS quando pedido (produção, atrás do TLS do proxy)', async () => {
    const plain = Fastify();
    registerSecurityHeaders(plain);
    plain.get('/ping', async () => ({ ok: true }));
    expect((await plain.inject({ method: 'GET', url: '/ping' })).headers['strict-transport-security']).toBeUndefined();
    await plain.close();

    const secure = Fastify();
    registerSecurityHeaders(secure, { strictTransportSecurity: true });
    secure.get('/ping', async () => ({ ok: true }));
    const response = await secure.inject({ method: 'GET', url: '/ping' });
    expect(response.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    await secure.close();
  });
});
