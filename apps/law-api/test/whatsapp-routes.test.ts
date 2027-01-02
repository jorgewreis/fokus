import type { LawSession } from '@fokus/auth';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { authorizationErrors } from '../src/authorization-routes.js';
import { registerDomainErrors } from '../src/http-errors.js';
import { FixedWindowLimiter } from '../src/rate-limit.js';
import { registerWhatsAppRoutes, WhatsAppService } from '../src/whatsapp.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const config = { number: '557300000000', phoneNumberId: '1', accountId: '2', accessToken: 'ficticio', templateName: 'aviso', appSecret: 'ficticio', verifyToken: 'ficticio' };
const session = { issuer: 'https://cloud.synthetic.test', subject: 'USR1', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;

describe('rotas do WhatsApp na unidade', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); });

  /** Banco de mentira: guarda o ajuste e a lista, e anota o que foi gravado. */
  async function build(options: { permissions?: AuthorizationSnapshot['permissions']; enabled?: boolean; allowed?: boolean; support?: boolean } = {}) {
    const writes: string[] = [];
    let chosen = ['USR2'];
    const settings = { enabled: options.enabled ?? true, dailyLimit: 5, audience: 'all' };
    const execute = async (sql: string, args: unknown[] = []) => {
      const text = sql.trim();
      if (!text.startsWith('SELECT')) {
        writes.push(text.split(/\s+/).slice(0, 3).join(' '));
        if (text.startsWith('INSERT INTO law_whatsapp_settings')) [settings.enabled, settings.dailyLimit, settings.audience] = args.slice(2, 5) as [boolean, number, string];
        if (text.startsWith('INSERT INTO law_whatsapp_members')) chosen = [...chosen, ...args.filter((_, index) => index % 4 === 3) as string[]];
        if (text.startsWith('DELETE FROM law_whatsapp_members')) chosen = chosen.filter((subject) => !args.slice(3).includes(subject));
        return [{ affectedRows: 1 }];
      }
      if (text.includes('FROM law_user_unit_assignments AS a WHERE')) return [['USR1', 'USR2', 'USR3'].map((subject) => ({ subject, name: `Pessoa ${subject}`, connected: subject === 'USR2' ? 1 : 0, chosen: chosen.includes(subject) ? 1 : 0 }))];
      if (text.includes('FOR UPDATE')) return [[settings]];
      return [[{ address: '5573900002222', expiresAt: null, ...settings, allowed: options.allowed === false ? null : 1, balance: '12', ready: 1 }]];
    };
    const connection = { execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined };
    const pool = { execute, getConnection: async () => connection } as unknown as Pool;
    app = buildRouteTestApp({ session: options.support ? { ...session, support: {} } as unknown as LawSession : session,
      authorization: syntheticAuthorization(options.permissions ?? ['process.alerts.manage'], { role: 'lead', roles: ['lead'], moduleEnabled: true }) });
    registerDomainErrors(app, authorizationErrors);
    registerWhatsAppRoutes(app, pool, { adapters: {} }, new WhatsAppService(pool, { config, perMember: new FixedWindowLimiter({ max: 2, windowMs: 60_000 }), newCode: () => 'AAAAAAAAAA' }));
    await app.ready();
    const call = async (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object) => { const response = await app!.inject({ method, url, ...(payload ? { payload } : {}) }); return { status: response.statusCode, body: response.json() as Record<string, unknown> }; };
    return { call, writes, people: () => chosen };
  }

  it('mostra a lista só a quem gerencia, sem o número de ninguém', async () => {
    const { call } = await build();
    const { status, body } = await call('GET', '/unit/whatsapp/members');
    expect([status, body]).toEqual([200, [
      { subject: 'USR1', name: 'Pessoa USR1', connected: false, chosen: false }, { subject: 'USR2', name: 'Pessoa USR2', connected: true, chosen: true }, { subject: 'USR3', name: 'Pessoa USR3', connected: false, chosen: false }]]);
    expect((await call('GET', '/me/whatsapp')).body).toMatchObject({ connected: '***2222', allowed: true, unit: { audience: 'all', balance: 12, canManage: true } });
    await app!.close();
    for (const options of [{ permissions: ['work.read'] as AuthorizationSnapshot['permissions'] }, { support: true }]) {
      const other = await build(options);
      expect((await other.call('GET', '/unit/whatsapp/members')).status).toBe(403);
      expect((await other.call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 5, audience: 'chosen', members: ['USR1'] })).status).toBe(403);
      expect(other.writes).toEqual([]);
      await app!.close();
    }
    app = undefined;
  });

  it('grava a escolha, só com o que mudou, e recusa lista vazia, conta de fora ou valor fora do contrato', async () => {
    const { call, writes, people } = await build();
    expect((await call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 3, audience: 'chosen', members: ['USR1', 'USR3'] })).body).toMatchObject({ unit: { audience: 'chosen', dailyLimit: 3 } });
    expect(people()).toEqual(['USR1', 'USR3']);
    expect(writes).toEqual(['INSERT INTO law_whatsapp_settings', 'INSERT INTO law_whatsapp_members', 'DELETE FROM law_whatsapp_members', 'INSERT INTO law_audit_events']);
    writes.length = 0;
    // O mesmo pedido de novo não grava nada nem repete a auditoria.
    await call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 3, audience: 'chosen', members: ['USR3', 'USR1'] });
    expect(writes).toEqual([]);
    expect((await call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 3, audience: 'chosen', members: [] })).body).toMatchObject({ error: 'whatsapp_members_required' });
    expect((await call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 3, audience: 'chosen', members: ['USR9'] })).body).toMatchObject({ error: 'whatsapp_member_unknown' });
    for (const wrong of [{ audience: 'ninguem' }, { dailyLimit: 0 }, { members: [''] }]) expect((await call('PUT', '/unit/whatsapp', { enabled: true, dailyLimit: 3, ...wrong })).status).toBeGreaterThanOrEqual(400);
    expect(writes).toEqual([]);
  });

  it('quem ficou de fora não conecta; quem está dentro recebe o endereço com a mensagem pronta, até o limite', async () => {
    const left = await build({ allowed: false });
    expect((await left.call('POST', '/me/whatsapp')).body).toMatchObject({ error: 'whatsapp_not_chosen' });
    await app!.close();
    const off = await build({ enabled: false });
    expect((await off.call('POST', '/me/whatsapp')).body).toMatchObject({ error: 'whatsapp_disabled' });
    await app!.close();
    const { call } = await build();
    expect(String((await call('POST', '/me/whatsapp')).body.link)).toContain('https://wa.me/557300000000?text=');
    expect((await call('DELETE', '/me/whatsapp/pending')).status).toBe(200);
    await call('POST', '/me/whatsapp');
    expect((await call('POST', '/me/whatsapp')).status).toBe(429);
  });
});
