import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationService, AuthorizationSnapshot } from '../src/authorization.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';
import {
  parseSummaryEnvelope, parseSummaryPayload, registerUnitSummaryIngestRoute, registerUnitSummaryRoutes, summarySignature, verifySummarySignature,
  type UnitSummaryEnvelope,
} from '../src/unit-summary.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const timestamp = String(Date.UTC(2026, 11, 11, 12, 0, 0));
const now = Date.UTC(2026, 11, 11, 12, 0, 30);
const content = {
  updated_at: '2026-12-11T11:00:00Z',
  unit: { name: '1ª Vara Crime', public_name: 'Primeira Vara Crime de Ilhéus', organization_name: 'Tribunal sintético', document: '00.000.000/0001-00', address: 'Rua Sintética, 1', city: 'Ilhéus', contact: 'vara@example.test' },
  subscription: { plan_code: 'basico', plan_name: 'Básico', status: 'active', started_on: '2026-01-01', valid_until: '2027-01-01', grace_until: null,
    modules: [{ code: 'law.expeditions', name: 'Expedições', status: 'active', valid_until: '2027-01-01' }] },
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
const envelope = (payload = encode(content)): UnitSummaryEnvelope => ({ issuer, organizationId: 'tjba', unitId: '1vcrime-ilheus', payload });

describe('assinatura do resumo da unidade', () => {
  it('aceita a assinatura dentro da janela e recusa segredo, conteúdo, unidade ou horário trocados', () => {
    const signature = summarySignature(secret, timestamp, envelope());
    expect(verifySummarySignature(secret, timestamp, signature, envelope(), now)).toBe(true);
    expect(verifySummarySignature('outro-segredo-com-mais-de-trinta-e-dois-bytes', timestamp, signature, envelope(), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, signature, envelope(encode({ ...content, unit: { ...content.unit, name: 'Outra' } })), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, signature, { ...envelope(), organizationId: 'outra-org' }, now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, signature, envelope(), now + PROJECTION_MAX_SKEW_MS + 1)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, 'zz', envelope(), now)).toBe(false);
  });
});

describe('conteúdo do resumo', () => {
  it('lê os planos que incluem cada módulo e trata a ausência como vazio (REI-726)', () => {
    const withOffers = { ...content, subscription: { ...content.subscription, offers: { expedicoes: ['Cartório Criminal', 'Gestão de Expedientes'] } } };
    expect(parseSummaryPayload(encode(withOffers))!.subscription.offers).toEqual({ expedicoes: ['Cartório Criminal', 'Gestão de Expedientes'] });
    expect(parseSummaryPayload(encode(content))!.subscription.offers).toEqual({});
    for (const bad of [{ expedicoes: 'Cartório' }, { 'módulo inválido': ['A'] }, { expedicoes: [''] }, ['A']]) {
      expect(parseSummaryPayload(encode({ ...content, subscription: { ...content.subscription, offers: bad } }))).toBeNull();
    }
  });
  it('lê unidade, assinatura e módulos', () => {
    const parsed = parseSummaryPayload(encode(content))!;
    expect(parsed.unit).toMatchObject({ name: '1ª Vara Crime', city: 'Ilhéus', document: '00.000.000/0001-00' });
    expect(parsed.subscription).toMatchObject({ planCode: 'basico', status: 'active', validUntil: '2027-01-01', graceUntil: null });
    expect(parsed.subscription.modules).toEqual([{ code: 'law.expeditions', name: 'Expedições', status: 'active', validUntil: '2027-01-01' }]);
  });
  it('recusa o que foge do contrato', () => {
    const bad = (patch: (value: typeof content) => unknown) => parseSummaryPayload(encode(patch(structuredClone(content))));
    expect(parseSummaryPayload('não é base64 de json')).toBeNull();
    expect(bad((value) => ({ ...value, unit: { ...value.unit, name: '' } }))).toBeNull();
    expect(bad((value) => ({ ...value, subscription: { ...value.subscription, status: 'gratis' } }))).toBeNull();
    expect(bad((value) => ({ ...value, subscription: { ...value.subscription, valid_until: '31/12/2026' } }))).toBeNull();
    expect(bad((value) => ({ ...value, subscription: { ...value.subscription, valid_until: '2026-02-30' } }))).toBeNull();
    expect(bad((value) => ({ ...value, updated_at: 'ontem' }))).toBeNull();
    expect(bad((value) => ({ ...value, unit: { ...value.unit, city: 'x'.repeat(121) } }))).toBeNull();
    expect(bad((value) => ({ ...value, subscription: { ...value.subscription, modules: [{ code: 'law x', status: 'active' }] } }))).toBeNull();
    expect(bad((value) => ({ ...value, subscription: { ...value.subscription, modules: Array.from({ length: 51 }, (_, index) => ({ code: `m${index}`, status: 'active' })) } }))).toBeNull();
  });
  it('só aceita o emissor configurado e escopos válidos', () => {
    const body = { issuer, organization_id: 'tjba', unit_id: '1vcrime-ilheus', payload: encode(content) };
    expect(parseSummaryEnvelope(body, issuer)).toEqual(envelope());
    expect(parseSummaryEnvelope({ ...body, issuer: 'https://outro.example' }, issuer)).toBeNull();
    expect(parseSummaryEnvelope({ ...body, unit_id: 'Unidade Maiúscula' }, issuer)).toBeNull();
  });
});

/** Banco falso: guarda as linhas gravadas e devolve o que a consulta lê. */
function fakePool(options: { knownUnit?: string; storedAt?: Date } = {}) {
  const writes: Array<{ sql: string; params: unknown[] }> = [];
  const known = options.knownUnit ?? '1vcrime-ilheus';
  const execute = async (sql: string, params: unknown[] = []) => {
    if (!sql.trimStart().startsWith('SELECT')) { writes.push({ sql, params }); return [{ affectedRows: 1 }, []]; }
    if (sql.includes('FROM law_organizations')) return [[{ 1: 1 }], []];
    if (sql.includes('FROM law_units') && sql.includes('FOR UPDATE')) return [params[1] === known ? [{ 1: 1 }] : [], []];
    if (sql.includes('FROM law_units')) return [params[1] === known ? [{ 1: 1 }] : [], []];
    if (sql.includes('FROM law_unit_profile') && sql.includes('FOR UPDATE')) return [options.storedAt ? [{ sourceUpdatedAt: options.storedAt }] : [], []];
    if (sql.includes('FROM law_unit_profile')) return [[{ name: 'Vara', publicName: null, organizationName: null, document: null, address: null, city: 'Ilhéus', contact: null, syncedAt: new Date('2026-12-11T11:05:00Z') }], []];
    if (sql.includes('FROM law_unit_subscription_modules')) return [[{ code: 'law.expeditions', name: 'Expedições', status: 'active', validUntil: '2027-01-01' }], []];
    if (sql.includes('FROM law_unit_subscription')) return [[{ planCode: 'basico', planName: 'Básico', status: 'active', startedOn: '2026-01-01', validUntil: '2027-01-01', graceUntil: null }], []];
    writes.push({ sql, params });
    return [{ affectedRows: 1 }, []];
  };
  const pool = { execute, getConnection: async () => ({ execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }) } as unknown as Pool;
  return { pool, writes };
}

describe('rotas do resumo da unidade', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());
  const signed = (payload = encode(content), unit = '1vcrime-ilheus', at = timestamp) => {
    const body = { issuer, organization_id: 'tjba', unit_id: unit, payload };
    const signature = summarySignature(secret, at, { issuer, organizationId: 'tjba', unitId: unit, payload });
    return { body, headers: { 'x-fokus-timestamp': at, 'x-fokus-signature': signature } };
  };

  async function buildIngest(db = fakePool()) {
    app = Fastify();
    registerUnitSummaryIngestRoute(app, db.pool, { secret, issuer, now: () => now });
    await app.ready();
    return db;
  }

  it('grava unidade, assinatura e módulos quando a assinatura confere', async () => {
    const db = await buildIngest();
    const { body, headers } = signed();
    const response = await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'stored' });
    expect(db.writes.map((write) => write.sql.match(/INTO (\w+)/)?.[1] ?? write.sql.slice(0, 20))).toEqual(['law_unit_profile', 'law_unit_subscription', 'DELETE FROM law_unit', 'law_unit_subscription_modules']);
  });
  it('recusa assinatura inválida, conteúdo inválido e unidade desconhecida', async () => {
    const db = await buildIngest();
    const good = signed();
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: good.body, headers: { ...good.headers, 'x-fokus-signature': '00'.repeat(32) } })).statusCode).toBe(401);
    const tampered = { ...good.body, unit_id: 'outra-unidade' };
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: tampered, headers: good.headers })).statusCode).toBe(401);
    const invalid = signed(encode({ ...content, subscription: { ...content.subscription, status: 'gratis' } }));
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: invalid.body, headers: invalid.headers })).statusCode).toBe(422);
    const unknown = signed(encode(content), 'unidade-de-outra-org');
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: unknown.body, headers: unknown.headers })).json()).toEqual({ error: 'unit_not_found' });
    expect(db.writes).toEqual([]);
    const old = signed(encode(content), '1vcrime-ilheus', String(Date.UTC(2026, 11, 11, 11, 0, 0)));
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: old.body, headers: old.headers })).statusCode).toBe(401);
  });
  it('não substitui por um resumo mais antigo que o guardado', async () => {
    const db = await buildIngest(fakePool({ storedAt: new Date('2026-12-11T11:30:00Z') }));
    const { body, headers } = signed();
    const response = await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers });
    expect(response.json()).toEqual({ status: 'stale' });
    expect(db.writes).toEqual([]);
  });

  async function buildRead(permissions: AuthorizationSnapshot['permissions'], moduleEnabled = true) {
    const session = { issuer, subject: 'chefe', tenant: { organizationId: 'tjba', unitId: '1vcrime-ilheus' } } as LawSession;
    app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = session; });
    app.decorate('authorizationService', { resolve: async () => ({ role: 'lead', moduleEnabled, permissions, policies: {}, substitute: false }) } as unknown as AuthorizationService);
    registerUnitSummaryRoutes(app, fakePool().pool, 'https://dev.fokuscloud.com.br/portal/fokus-law');
    await app.ready();
  }
  it('mostra a unidade a todos e a assinatura só ao administrador, e recusa quem não tem módulo', async () => {
    await buildRead(['subscription.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/summary' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      synced: true, portalUrl: 'https://dev.fokuscloud.com.br/portal/fokus-law', unit: { city: 'Ilhéus' },
      subscription: { planName: 'Básico', status: 'active', modules: [{ code: 'law.expeditions' }] },
    });
    await app.close();
    await buildRead(['work.read', 'profiles.read']);
    const limited = await app.inject({ method: 'GET', url: '/unit/summary' });
    expect(limited.statusCode).toBe(200);
    expect(limited.json()).toMatchObject({ synced: true, unit: { city: 'Ilhéus' } });
    expect(limited.json().subscription).toBeUndefined();
    expect(limited.json().availability).toMatchObject({ planName: 'Básico', status: 'active', modules: [{ code: 'law.expeditions', status: 'active' }] });
    expect(JSON.stringify(limited.json().availability)).not.toContain('2027');
    await app.close();
    await buildRead(['subscription.read'], false);
    expect((await app.inject({ method: 'GET', url: '/unit/summary' })).statusCode).toBe(403);
  });
});
