import { createHash, createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { resolveLawAuthorization } from '../src/authorization.js';
import { authorizationErrors } from '../src/authorization-routes.js';
import { registerDomainErrors } from '../src/http-errors.js';
import {
  CloudUnavailableError, maskEmail, parseCloudServiceConfig, registerUnitInvitationRoutes, serviceSignature, UnitInvitationService,
} from '../src/unit-invitations.js';
import { buildRouteTestApp } from './helpers/route-app.js';

const secret = 'segredo-de-servico-com-mais-de-trinta-e-dois-bytes';
const session = { issuer: 'https://dev.fokuscloud.com.br', subject: 'USR-CHEFE', tenant: { organizationId: 'tjba', unitId: '1vcrime-ilheus' } } as unknown as LawSession;
const validCpf = '52998224725';

function snapshot(role: 'administrator' | 'lead' | 'server' | 'judge'): AuthorizationSnapshot {
  return resolveLawAuthorization({ role, entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
}

function fakePool(listRows: unknown[] = []) {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  const connection = {
    beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined,
    execute: async (sql: string, params: unknown[] = []) => { statements.push({ sql, params }); return [[], []]; },
  };
  const pool = { execute: async (sql: string, params: unknown[] = []) => { statements.push({ sql, params }); return [listRows, []]; }, getConnection: async () => connection } as unknown as Pool;
  return { pool, statements };
}

type Call = { url: string; init: RequestInit };
function fakeFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

const config = { baseUrl: 'https://dev.fokuscloud.com.br', secret };
const fixedNow = () => new Date(Date.UTC(2026, 11, 11, 15, 0, 0));

function service(role: 'administrator' | 'lead' | 'server' | 'judge', fetcher: typeof fetch, pool = fakePool().pool, cloud: typeof config | null = config) {
  return new UnitInvitationService(pool, async () => snapshot(role), cloud, { fetch: fetcher, now: fixedNow });
}

describe('permissão de convidar pessoas', () => {
  it('é da chefia e do administrador; magistrada e servidor não herdam', () => {
    expect(snapshot('administrator').permissions).toContain('members.invite');
    expect(snapshot('lead').permissions).toContain('members.invite');
    expect(snapshot('judge').permissions).not.toContain('members.invite');
    expect(snapshot('server').permissions).not.toContain('members.invite');
  });
});

describe('assinatura do pedido ao Cloud', () => {
  it('cobre carimbo, identificador de uso único, método, caminho e hash do corpo', () => {
    const body = '{"a":1}';
    const expected = createHmac('sha256', secret).update(['1700000000000', 'nonce-0123456789abc', 'POST', '/api/internal/law/people/invitations', createHash('sha256').update(body).digest('hex')].join('\n')).digest('hex');
    expect(serviceSignature(secret, '1700000000000', 'nonce-0123456789abc', 'post', '/api/internal/law/people/invitations', body)).toBe(expected);
    expect(serviceSignature(secret, '1700000000000', 'nonce-0123456789abc', 'POST', '/api/internal/law/people/registrations', body)).not.toBe(expected);
    expect(serviceSignature(secret, '1700000000000', 'nonce-0123456789abc', 'POST', '/api/internal/law/people/invitations', '{"a":2}')).not.toBe(expected);
  });
});

describe('configuração da credencial de serviço', () => {
  it('fica desligada sem as duas variáveis e recusa segredo curto, URL sem HTTPS ou com caminho', () => {
    expect(parseCloudServiceConfig({}, false)).toBeNull();
    expect(() => parseCloudServiceConfig({ LAW_SERVICE_SECRET: secret }, false)).toThrow(/juntos/);
    expect(() => parseCloudServiceConfig({ LAW_SERVICE_SECRET: 'curto', LAW_CLOUD_SERVICE_URL: 'https://c.example' }, false)).toThrow(/32 bytes/);
    expect(() => parseCloudServiceConfig({ LAW_SERVICE_SECRET: secret, LAW_CLOUD_SERVICE_URL: 'http://c.example' }, false)).toThrow(/HTTPS/);
    expect(() => parseCloudServiceConfig({ LAW_SERVICE_SECRET: secret, LAW_CLOUD_SERVICE_URL: 'https://c.example/api' }, false)).toThrow(/origem/);
    expect(parseCloudServiceConfig({ LAW_SERVICE_SECRET: secret, LAW_CLOUD_SERVICE_URL: 'http://127.0.0.1:8000' }, true)).toEqual({ baseUrl: 'http://127.0.0.1:8000', secret });
    expect(parseCloudServiceConfig({ LAW_SERVICE_SECRET: secret, LAW_CLOUD_SERVICE_URL: 'https://dev.fokuscloud.com.br/' }, false)?.baseUrl).toBe('https://dev.fokuscloud.com.br');
  });
});

describe('cadastrar pessoa', () => {
  it('envia o pedido assinado com a identidade de quem pediu e não guarda o CPF', async () => {
    const calls: Call[] = [];
    const { pool, statements } = fakePool();
    const result = await service('lead', fakeFetch(201, { subject: 'USR-NOVO', membership_id: 'VNC1' }, calls), pool)
      .register(session, { name: 'Maria  da Silva', cpf: '529.982.247-25', email: 'Maria@Example.test', role: 'server' });
    expect(result).toEqual({ expiresInHours: 24 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://dev.fokuscloud.com.br/api/internal/law/people/registrations');
    const sent = JSON.parse(String(calls[0]!.init.body));
    expect(sent).toMatchObject({ actor_subject: 'USR-CHEFE', organization_id: 'tjba', unit_id: '1vcrime-ilheus', role_code: 'operator', name: 'Maria da Silva', cpf: validCpf, email: 'maria@example.test' });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['x-fokus-signature']).toBe(serviceSignature(secret, headers['x-fokus-timestamp']!, headers['x-fokus-nonce']!, 'POST', '/api/internal/law/people/registrations', String(calls[0]!.init.body)));
    const stored = JSON.stringify(statements);
    expect(stored).not.toContain(validCpf);
    expect(stored).not.toContain('maria@example.test');
    expect(stored).toContain('m***@example.test');
    expect(statements.some((statement) => statement.sql.includes('law_unit_invitations'))).toBe(true);
    expect(JSON.stringify(statements.filter((statement) => statement.sql.includes('law_audit_events')))).toContain('authorization.member.registered');
  });

  it('recusa CPF inválido, e-mail inválido e perfil fora da lista antes de chamar o Cloud', async () => {
    const calls: Call[] = [];
    const lead = service('lead', fakeFetch(201, { subject: 'USR-NOVO' }, calls));
    const base = { name: 'Maria da Silva', cpf: validCpf, email: 'maria@example.test', role: 'server' };
    await expect(lead.register(session, { ...base, cpf: '11111111111' })).rejects.toThrow();
    await expect(lead.register(session, { ...base, email: 'sem-arroba' })).rejects.toThrow();
    await expect(lead.register(session, { ...base, role: 'judge' })).rejects.toThrow();
    await expect(lead.register(session, { ...base, name: 'Ma' })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('só quem tem a permissão pede, e só o administrador entrega o perfil de administrador', async () => {
    const calls: Call[] = [];
    const base = { name: 'Maria da Silva', cpf: validCpf, email: 'maria@example.test' };
    await expect(service('server', fakeFetch(201, { subject: 'USR-X' }, calls)).register(session, { ...base, role: 'server' })).rejects.toThrow();
    await expect(service('judge', fakeFetch(201, { subject: 'USR-X' }, calls)).register(session, { ...base, role: 'server' })).rejects.toThrow();
    await expect(service('lead', fakeFetch(201, { subject: 'USR-X' }, calls)).register(session, { ...base, role: 'administrator' })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await expect(service('administrator', fakeFetch(201, { subject: 'USR-X' }, calls)).register(session, { ...base, role: 'administrator' })).resolves.toBeDefined();
    expect(JSON.parse(String(calls[0]!.init.body)).role_code).toBe('unit_admin');
  });

  it('mapeia a recusa do Cloud e a indisponibilidade, registra a falha e não grava convite', async () => {
    const base = { name: 'Maria da Silva', cpf: validCpf, email: 'maria@example.test', role: 'server' };
    const refused = fakePool();
    await expect(service('lead', fakeFetch(409, { message: 'Esta pessoa já possui vínculo com a empresa.' }), refused.pool).register(session, base))
      .rejects.toMatchObject({ status: 409, detail: 'Esta pessoa já possui vínculo com a empresa.' });
    expect(refused.statements.some((statement) => statement.sql.includes('law_unit_invitations'))).toBe(false);
    expect(JSON.stringify(refused.statements)).toContain('authorization.member.register.failed');
    expect(JSON.stringify(refused.statements)).not.toContain(validCpf);
    await expect(service('lead', fakeFetch(500, {}), fakePool().pool).register(session, base)).rejects.toBeInstanceOf(CloudUnavailableError);
    const failing = (async () => { throw new Error('rede'); }) as unknown as typeof fetch;
    await expect(service('lead', failing).register(session, base)).rejects.toBeInstanceOf(CloudUnavailableError);
  });

  it('fica indisponível sem a credencial de serviço', async () => {
    await expect(service('lead', fakeFetch(201, {}), fakePool().pool, null).register(session, { name: 'Maria da Silva', cpf: validCpf, email: 'm@example.test', role: 'server' })).rejects.toThrow();
  });
});

describe('convidar pessoa', () => {
  it('envia só e-mail e perfil ao Cloud', async () => {
    const calls: Call[] = [];
    await service('lead', fakeFetch(201, { subject: 'USR-EXISTENTE' }, calls)).invite(session, { email: 'Existente@Example.test', role: 'server' });
    expect(calls[0]!.url).toBe('https://dev.fokuscloud.com.br/api/internal/law/people/invitations');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ actor_subject: 'USR-CHEFE', organization_id: 'tjba', unit_id: '1vcrime-ilheus', email: 'existente@example.test', role_code: 'operator' });
  });
});

describe('rotas', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function build(role: 'administrator' | 'lead' | 'server', fetcher: typeof fetch, cloud: typeof config | null = config, pool = fakePool().pool) {
    // As rotas são `permission: 'session'`: quem recusa é o serviço, com AuthorizationDeniedError, que a tabela de autorização traduz em 403.
    app = buildRouteTestApp({ session });
    registerDomainErrors(app, authorizationErrors);
    registerUnitInvitationRoutes(app, service(role, fetcher, pool, cloud));
    await app.ready();
  }

  it('cadastra, convida, valida o corpo e traduz os erros', async () => {
    await build('lead', fakeFetch(201, { subject: 'USR-NOVO' }));
    const ok = await app.inject({ method: 'POST', url: '/authorization/registrations', payload: { name: 'Maria da Silva', cpf: validCpf, email: 'maria@example.test', role: 'server' } });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toEqual({ expiresInHours: 24 });
    expect((await app.inject({ method: 'POST', url: '/authorization/invitations', payload: { email: 'maria@example.test', role: 'server' } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/authorization/invitations', payload: { email: 'maria@example.test', role: 'judge' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/authorization/registrations', payload: { name: 'Maria da Silva', cpf: '11111111111', email: 'maria@example.test', role: 'server' } })).statusCode).toBe(422);
    await app.close();
    await build('server', fakeFetch(201, { subject: 'USR-NOVO' }));
    expect((await app.inject({ method: 'GET', url: '/authorization/invitations' })).statusCode).toBe(403);
    await app.close();
    await build('lead', fakeFetch(404, { message: 'Não há conta no Fokus Cloud com este e-mail.' }));
    const missing = await app.inject({ method: 'POST', url: '/authorization/invitations', payload: { email: 'x@example.test', role: 'server' } });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: 'cloud_refused', reason: 'Não há conta no Fokus Cloud com este e-mail.' });
    await app.close();
    await build('lead', fakeFetch(500, {}));
    expect((await app.inject({ method: 'POST', url: '/authorization/invitations', payload: { email: 'x@example.test', role: 'server' } })).statusCode).toBe(502);
    await app.close();
    await build('lead', fakeFetch(201, {}), null);
    expect((await app.inject({ method: 'POST', url: '/authorization/invitations', payload: { email: 'x@example.test', role: 'server' } })).statusCode).toBe(503);
  });

  it('lista convites pendentes e vencidos, sem expor o e-mail inteiro', async () => {
    const rows = [
      { invitationId: 'a', kind: 'register', displayName: 'Maria da Silva', emailMasked: 'm***@example.test', roleCode: 'server', invitedBySubject: 'USR-CHEFE', createdAt: new Date('2026-12-11T14:00:00Z'), expiresAt: new Date('2026-12-12T14:00:00Z') },
      { invitationId: 'b', kind: 'invite', displayName: null, emailMasked: 'j***@example.test', roleCode: 'lead', invitedBySubject: 'USR-CHEFE', createdAt: new Date('2026-12-09T14:00:00Z'), expiresAt: new Date('2026-12-10T14:00:00Z') },
    ];
    await build('lead', fakeFetch(201, {}), config, fakePool(rows).pool);
    const response = await app.inject({ method: 'GET', url: '/authorization/invitations' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.available).toBe(true);
    expect(body.items.map((item: { state: string }) => item.state)).toEqual(['pending', 'expired']);
    expect(JSON.stringify(body)).not.toContain('maria@');
  });
});

describe('e-mail mascarado', () => {
  it('mostra só a primeira letra e o domínio', () => {
    expect(maskEmail('Maria@Example.test')).toBe('m***@example.test');
  });
});
