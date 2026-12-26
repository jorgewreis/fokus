import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { serviceSignature, type CloudServiceConfig } from '../src/unit-invitations.js';
import { registerUnitProfileRoutes } from '../src/unit-profile.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cloud: CloudServiceConfig = { baseUrl: 'https://cloud.synthetic.test', secret: 's'.repeat(40) };
const session = { issuer: 'https://cloud.synthetic.test', subject: 'USR1', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;

describe('edição dos dados da unidade', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); });
  async function build(status: number, reply: object, options: { cloud?: CloudServiceConfig | null; permissions?: AuthorizationSnapshot['permissions'] } = {}) {
    const sent: Array<{ url: string; init: RequestInit }> = []; const audits: unknown[][] = [];
    const pool = { execute: async (sql: string, args: unknown[]) => {
      if (sql.includes('FROM law_unit_profile')) return [[{ name: 'Cartório', city: 'Antiga', email: null, contact: '(73) 0000-0000', syncedAt: new Date('2026-12-26T12:00:00Z') }]];
      if (sql.includes('INSERT INTO law_audit_events')) audits.push(args);
      return [[]];
    } } as unknown as Pool;
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(options.permissions ?? ['unit.policies.manage'], { role: 'administrator', roles: ['administrator'], moduleEnabled: true }) });
    registerUnitProfileRoutes(app, pool, null, options.cloud === undefined ? cloud : options.cloud, {
      fetch: (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(JSON.stringify(reply), { status }); }) as unknown as typeof fetch });
    await app.ready();
    return { sent, audits, put: (payload: object) => app!.inject({ method: 'PUT', url: '/unit/profile', payload }) };
  }

  it('pede a mudança ao Cloud em nome da pessoa, com os nomes de campo de lá, e registra na auditoria sem e-mail nem contato', async () => {
    const { sent, audits, put } = await build(200, { projected: true });
    const response = await put({ city: ' Nova ', email: 'vara@example.test', contact: '' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ synced: true, pending: false });
    const { url, init } = sent[0]!; const headers = init.headers as Record<string, string>;
    expect(url).toBe('https://cloud.synthetic.test/api/internal/law/units/profile');
    expect(JSON.parse(init.body as string)).toEqual({ actor_subject: 'USR1', organization_id: 'org', unit_id: 'unit', city: 'Nova', institutional_email: 'vara@example.test', contact: null });
    expect(headers['x-fokus-signature']).toBe(serviceSignature(cloud.secret, headers['x-fokus-timestamp']!, headers['x-fokus-nonce']!, 'POST', '/api/internal/law/units/profile', init.body as string));
    const data = audits[0]!.find((value) => typeof value === 'string' && value.startsWith('{')) as string;
    expect(JSON.parse(data).changes.city).toEqual({ from: 'Antiga', to: 'Nova' });
    expect(data).not.toContain('vara@example.test');
    expect(JSON.parse(data).changes.contact).toEqual({ from: '[protegido]', to: null });
  });
  it('avisa quando o resumo ainda não voltou', async () => {
    const { put } = await build(200, { projected: false });
    expect((await put({ city: 'Nova' })).json()).toMatchObject({ pending: true });
  });
  it('repassa a recusa do Cloud e não registra mudança', async () => {
    const { audits, put } = await build(403, { message: 'Somente o administrador da empresa.' });
    const response = await put({ city: 'Nova' });
    expect([response.statusCode, response.json()]).toEqual([403, { error: 'cloud_refused', reason: 'Somente o administrador da empresa.' }]);
    expect(audits).toEqual([]);
  });
  it('recusa sem ligação com o Cloud, sem permissão, campo desconhecido e pedido vazio', async () => {
    expect((await (await build(200, {}, { cloud: null })).put({ city: 'Nova' })).statusCode).toBe(503); await app!.close();
    const denied = await build(200, {}, { permissions: ['work.read'] });
    expect((await denied.put({ city: 'Nova' })).statusCode).toBe(403); expect(denied.sent).toEqual([]); await app!.close();
    const { sent, put } = await build(200, {});
    for (const payload of [{ name: 'Outro nome' }, {}, { cnjOrganCode: '1'.repeat(17) }]) expect((await put(payload)).statusCode).toBeGreaterThanOrEqual(400);
    expect(sent).toEqual([]);
  });
});
