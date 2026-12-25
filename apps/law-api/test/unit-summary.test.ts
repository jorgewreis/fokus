import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from '../src/unit-projection.js';
import {
  parseSummaryEnvelope, parseSummaryPayload, registerUnitSummaryIngestRoute, registerUnitSummaryRoutes, summarySignature, verifySummarySignature,
  type UnitSummaryEnvelope,
} from '../src/unit-summary.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
const issuer = 'https://dev.fokuscloud.com.br';
const timestamp = String(Date.UTC(2026, 11, 11, 12, 0, 0));
const now = Date.UTC(2026, 11, 11, 12, 0, 30);
const nonce = 'nonce-sintetico-do-resumo-01';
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
    const signature = summarySignature(secret, timestamp, nonce, envelope());
    expect(verifySummarySignature(secret, timestamp, nonce, signature, envelope(), now)).toBe(true);
    expect(verifySummarySignature('outro-segredo-com-mais-de-trinta-e-dois-bytes', timestamp, nonce, signature, envelope(), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, nonce, signature, envelope(encode({ ...content, unit: { ...content.unit, name: 'Outra' } })), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, nonce, signature, { ...envelope(), organizationId: 'outra-org' }, now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, nonce, signature, envelope(), now + PROJECTION_MAX_SKEW_MS + 1)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, nonce, 'zz', envelope(), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, 'outro-nonce-sintetico-01', signature, envelope(), now)).toBe(false);
    expect(verifySummarySignature(secret, timestamp, 'curto', summarySignature(secret, timestamp, 'curto', envelope()), envelope(), now)).toBe(false);
  });
});

describe('conteúdo do resumo', () => {
  it('lê os planos que incluem cada módulo e trata a ausência como vazio (REI-726)', () => {
    const withOffers = { ...content, subscription: { ...content.subscription, offers: { expedicoes: ['Cartório Criminal', 'Gestão de Expedientes'] } } };
    expect(parseSummaryPayload(encode(withOffers))!.subscription.offers).toEqual({ expedicoes: ['Cartório Criminal', 'Gestão de Expedientes'] });
    expect(parseSummaryPayload(encode(content))!.subscription.offers).toEqual({});
    // O PHP escreve um mapa vazio como lista: o Cloud sem planos com módulos não pode ter o resumo recusado.
    for (const empty of [[], {}]) {
      expect(parseSummaryPayload(encode({ ...content, subscription: { ...content.subscription, offers: empty } }))!.subscription.offers).toEqual({});
    }
    for (const bad of [{ expedicoes: 'Cartório' }, { 'módulo inválido': ['A'] }, { expedicoes: [''] }, ['A']]) {
      expect(parseSummaryPayload(encode({ ...content, subscription: { ...content.subscription, offers: bad } }))).toBeNull();
    }
  });
  it('lê unidade, assinatura e módulos', () => {
    const parsed = parseSummaryPayload(encode(content))!;
    expect(parsed.unit).toMatchObject({ name: '1ª Vara Crime', city: 'Ilhéus', document: '00.000.000/0001-00' });
    expect(parsed.subscription).toMatchObject({ planCode: 'basico', status: 'active', validUntil: '2027-01-01', graceUntil: null });
    expect(parsed.subscription.modules).toEqual([{ code: 'law.expeditions', name: 'Expedições', status: 'active', validUntil: '2027-01-01' }]);
    // Sem os campos institucionais (Cloud anterior), todos valem nulo.
    expect(parsed.unit).toMatchObject({ court: null, comarca: null, division: null, cnjOrganCode: null, logoUrl: null, email: null });
  });
  it('lê a identidade institucional da unidade (REI-836)', () => {
    const parsed = parseSummaryPayload(encode({ ...content, unit: { ...content.unit, court: 'Tribunal Sintético', comarca: 'Comarca Sintética',
      division: '1ª Vara Sintética', cnj_organ_code: '0001', logo_url: 'https://assets.example.test/logo.png', email: 'vara@example.test' } }))!;
    expect(parsed.unit).toMatchObject({ court: 'Tribunal Sintético', comarca: 'Comarca Sintética', division: '1ª Vara Sintética', cnjOrganCode: '0001',
      logoUrl: 'https://assets.example.test/logo.png', email: 'vara@example.test' });
  });
  it('aceita o fuso IANA e mantém America/Bahia para Cloud anterior', () => {
    expect(parseSummaryPayload(encode(content))!.unit.timeZone).toBe('America/Bahia');
    expect(parseSummaryPayload(encode({ ...content, unit: { ...content.unit, time_zone: 'Pacific/Auckland' } }))!.unit.timeZone).toBe('Pacific/Auckland');
    expect(parseSummaryPayload(encode({ ...content, unit: { ...content.unit, time_zone: 'Mars/Olympus_Mons' } }))).toBeNull();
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
    // Identidade institucional (REI-836): logotipo só https, e-mail e código do órgão no formato.
    expect(bad((value) => ({ ...value, unit: { ...value.unit, logo_url: 'http://example.test/logo.png' } }))).toBeNull();
    expect(bad((value) => ({ ...value, unit: { ...value.unit, logo_url: 'https://user:senha@example.test/logo.png' } }))).toBeNull();
    expect(bad((value) => ({ ...value, unit: { ...value.unit, email: 'sem-arroba' } }))).toBeNull();
    expect(bad((value) => ({ ...value, unit: { ...value.unit, cnj_organ_code: 'A12' } }))).toBeNull();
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
  let sequence = 0;
  const signed = (payload = encode(content), unit = '1vcrime-ilheus', at = timestamp) => {
    const body = { issuer, organization_id: 'tjba', unit_id: unit, payload };
    const requestNonce = `nonce-sintetico-${String(++sequence).padStart(8, '0')}`;
    const signature = summarySignature(secret, at, requestNonce, { issuer, organizationId: 'tjba', unitId: unit, payload });
    return { body, headers: { 'x-fokus-timestamp': at, 'x-fokus-nonce': requestNonce, 'x-fokus-signature': signature } };
  };

  async function buildIngest(db = fakePool()) {
    app = Fastify();
    registerUnitSummaryIngestRoute(app, db.pool, { secret, issuer, now: () => now, nonces: memoryInternalNonceRegistry() });
    await app.ready();
    return db;
  }

  it('grava unidade, assinatura e módulos quando a assinatura confere', async () => {
    const db = await buildIngest();
    const { body, headers } = signed();
    const response = await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'stored' });
    expect(db.writes[0]?.params).toEqual(['America/Bahia', 'tjba', '1vcrime-ilheus']);
    expect(db.writes.map((write) => write.sql.match(/INTO (\w+)/)?.[1] ?? (write.sql.startsWith('UPDATE law_units') ? 'UPDATE law_units' : write.sql.slice(0, 20))))
      .toEqual(['UPDATE law_units', 'law_unit_profile', 'law_unit_subscription', 'DELETE FROM law_unit', 'law_unit_subscription_modules']);
  });
  it('projeta ao registro da unidade o fuso enviado pelo Cloud', async () => {
    const db = await buildIngest();
    const body = { ...content, unit: { ...content.unit, time_zone: 'Pacific/Auckland' } };
    const request = signed(encode(body));
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: request.body, headers: request.headers })).statusCode).toBe(200);
    expect(db.writes[0]?.params).toEqual(['Pacific/Auckland', 'tjba', '1vcrime-ilheus']);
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
  it('recusa a repetição de uma chamada e o identificador trocado ou ausente', async () => {
    await buildIngest();
    const { body, headers } = signed();
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers })).statusCode).toBe(200);
    const replay = await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers });
    expect(replay.statusCode).toBe(409);
    expect(replay.json()).toEqual({ error: 'replayed_summary' });
    const other = signed();
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: other.body, headers: { ...other.headers, 'x-fokus-nonce': 'nonce-sintetico-trocado-99' } })).statusCode).toBe(401);
    const { 'x-fokus-nonce': _omitted, ...withoutNonce } = signed().headers;
    expect((await app.inject({ method: 'POST', url: '/internal/unit-summaries', payload: body, headers: withoutNonce })).statusCode).toBe(401);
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
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, { role: 'lead', roles: ['lead'], moduleEnabled }) });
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
