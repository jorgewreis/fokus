import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { lawFastifyOptions, parseTrustProxy, registerSecurityHeaders } from '../src/observability.js';

describe('API security headers', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app.close(); });

  it('adds the headers to successful, error and 404 responses', async () => {
    app = Fastify();
    registerSecurityHeaders(app);
    app.get('/ok', async () => ({ ok: true }));
    app.get('/boom', async (_request, reply) => reply.code(500).send({ error: 'x' }));
    for (const url of ['/ok', '/boom', '/inexistente']) {
      const { headers } = await app.inject({ method: 'GET', url });
      expect(headers['x-content-type-options'], url).toBe('nosniff');
      expect(headers['referrer-policy'], url).toBe('no-referrer');
      expect(headers['permissions-policy'], url).toContain('camera=()');
      expect(headers['content-security-policy'], url).toBe("default-src 'none'; frame-ancestors 'none'");
    }
  });
});

describe('parseTrustProxy', () => {
  it('trusts nobody when the variable is missing or empty', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('  ')).toBe(false);
  });
  it('accepts keywords, addresses and CIDR ranges', () => {
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('::1')).toBe('::1');
    expect(parseTrustProxy('127.0.0.1, 10.0.0.0/8')).toEqual(['127.0.0.1', '10.0.0.0/8']);
  });
  it.each(['true', 'false', 'all', '*', '0', '1', 'nginx'])('refuses %j: trusting every hop lets a client forge its own address', (value) => {
    expect(() => parseTrustProxy(value)).toThrow(/LAW_TRUST_PROXY/);
  });

  it('makes request.ip follow X-Forwarded-For only when the proxy is trusted', async () => {
    const seen = async (trustProxy: ReturnType<typeof parseTrustProxy>) => {
      const instance = Fastify({ ...lawFastifyOptions(false), trustProxy });
      instance.get('/ip', async (request) => ({ ip: request.ip }));
      const response = await instance.inject({ method: 'GET', url: '/ip', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '203.0.113.7' } });
      await instance.close();
      return response.json().ip;
    };
    expect(await seen(parseTrustProxy('loopback'))).toBe('203.0.113.7');
    expect(await seen(parseTrustProxy(undefined))).toBe('127.0.0.1');
  });
});
