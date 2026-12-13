import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerHealthRoutes } from '../src/health.js';

describe('saúde da API em dois níveis', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  async function build(pingDatabase: () => Promise<unknown>, timeoutMs?: number): Promise<FastifyInstance> {
    app = Fastify({ logger: false });
    registerHealthRoutes(app, { pingDatabase, timeoutMs });
    await app.ready();
    return app;
  }

  it('live responde sem consultar o banco', async () => {
    let pinged = 0;
    await build(async () => { pinged += 1; });
    const response = await app.inject('/health/live');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: 'ok', service: 'law-api' });
    assert.equal(pinged, 0);
  });

  it('ready e /health confirmam o banco com SELECT 1', async () => {
    let pinged = 0;
    await build(async () => { pinged += 1; return [[{ 1: 1 }]]; });
    for (const url of ['/health/ready', '/health']) {
      const response = await app.inject(url);
      assert.equal(response.statusCode, 200, url);
      assert.deepEqual(response.json(), { status: 'ok', service: 'law-api', checks: { database: 'up' } });
      assert.equal(response.headers['cache-control'], 'no-store');
    }
    assert.equal(pinged, 2);
  });

  it('ready devolve 503 quando o banco falha', async () => {
    await build(async () => { throw new Error('connection refused'); });
    const response = await app.inject('/health/ready');
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: 'unavailable', service: 'law-api', checks: { database: 'down' } });
  });

  it('ready devolve 503 quando o banco não responde no prazo', async () => {
    await build(() => new Promise(() => undefined), 50);
    const response = await app.inject('/health/ready');
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().checks.database, 'down');
  });
});
