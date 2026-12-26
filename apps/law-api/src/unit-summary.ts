import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { hasLawPermission } from './authorization.js';
import { lawContext } from './permission-gate.js';
import { INTERNAL_NONCE_PATTERN, mysqlInternalNonceRegistry, type InternalNonceRegistry } from './internal-request-nonce.js';
import { PROJECTION_MAX_SKEW_MS } from './unit-projection.js';
import { lockOrganizationUnit } from './production-policy-lock.js';
import { DEFAULT_UNIT_TIME_ZONE, isValidTimeZone } from './unit-time-zone.js';

/**
 * Dados da unidade e da assinatura (REI-719). O Fokus Cloud é a origem: envia um resumo assinado quando algo muda e uma
 * conferência diária. O Law guarda só a cópia de consulta, que nenhuma rota do Law altera.
 */
export const SUBSCRIPTION_STATUSES = ['active', 'grace', 'suspended', 'cancelled', 'none'] as const;
export const MODULE_STATUSES = ['active', 'suspended', 'expired'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type ModuleStatus = (typeof MODULE_STATUSES)[number];

export type UnitSummary = {
  updatedAt: string;
  unit: {
    name: string; publicName: string | null; organizationName: string | null; document: string | null; address: string | null; city: string | null; contact: string | null;
    timeZone: string;
    /** Identidade institucional (REI-836): opcional no contrato, ausente vale nulo. */
    court: string | null; comarca: string | null; division: string | null; cnjOrganCode: string | null; logoUrl: string | null; email: string | null;
  };
  subscription: {
    planCode: string | null; planName: string | null; status: SubscriptionStatus; startedOn: string | null; validUntil: string | null; graceUntil: string | null;
    modules: Array<{ code: string; name: string | null; status: ModuleStatus; validUntil: string | null }>;
    /** Nomes dos planos que incluem cada módulo do Law, para o aviso do menu; vazio quando o Cloud não envia. */
    offers: Record<string, string[]>;
  };
};

export type UnitSummaryEnvelope = { issuer: string; organizationId: string; unitId: string; payload: string };

/** Caminho lógico assinado, igual nos dois lados mesmo quando um proxy acrescenta prefixo à URL. */
export const UNIT_SUMMARY_PATH = '/internal/unit-summaries';

/**
 * HMAC-SHA256 do envelope: o conteúdo viaja como texto base64, assinado como veio, sem depender de como cada lado serializa JSON.
 * Cobre também o identificador de uso único, o método e o caminho (REI-791, I2).
 */
export function summarySignature(secret: string, timestamp: string, nonce: string, envelope: UnitSummaryEnvelope): string {
  return createHmac('sha256', secret)
    .update([timestamp, nonce, 'POST', UNIT_SUMMARY_PATH, envelope.issuer, envelope.organizationId, envelope.unitId, envelope.payload].join('\n'))
    .digest('hex');
}

export function verifySummarySignature(secret: string, timestamp: string, nonce: string, signature: string, envelope: UnitSummaryEnvelope, now: number): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > PROJECTION_MAX_SKEW_MS) return false;
  if (!INTERNAL_NONCE_PATTERN.test(nonce)) return false;
  const expected = Buffer.from(summarySignature(secret, timestamp, nonce, envelope), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const SCOPE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MODULES = 50;

export function parseSummaryEnvelope(body: unknown, expectedIssuer: string): UnitSummaryEnvelope | null {
  if (typeof body !== 'object' || body === null) return null;
  const { issuer, organization_id: organizationId, unit_id: unitId, payload } = body as Record<string, unknown>;
  if (issuer !== expectedIssuer || typeof organizationId !== 'string' || !SCOPE_PATTERN.test(organizationId)
    || typeof unitId !== 'string' || !SCOPE_PATTERN.test(unitId) || typeof payload !== 'string' || payload.length > 64_000) return null;
  return { issuer: expectedIssuer, organizationId, unitId, payload };
}

const text = (value: unknown, max: number): string | null | undefined => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > max ? undefined : (trimmed || null);
};
const day = (value: unknown): string | null | undefined => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  // Dia que não existe (30 de fevereiro) volta como outra data: recusa.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : undefined;
};

/** Logotipo: só endereço https absoluto, sem credenciais, até 500 caracteres. */
const logo = (value: unknown): string | null | undefined => {
  const raw = text(value, 500);
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && /^[\x21-\x7e]+$/.test(raw) ? url.toString() : undefined;
  } catch { return undefined; }
};
const email = (value: unknown): string | null | undefined => {
  const raw = text(value, 200);
  return raw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? undefined : raw;
};
const organCode = (value: unknown): string | null | undefined => {
  const raw = text(value, 16);
  return raw && !/^\d{1,16}$/.test(raw) ? undefined : raw;
};

/** Valida o conteúdo; devolve nulo se qualquer campo fugir do contrato. */
export function parseSummaryPayload(encoded: string): UnitSummary | null {
  let raw: unknown;
  try { raw = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')); } catch { return null; }
  if (typeof raw !== 'object' || raw === null) return null;
  const { updated_at: updatedAt, unit, subscription } = raw as Record<string, unknown>;
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt)) || typeof unit !== 'object' || unit === null
    || typeof subscription !== 'object' || subscription === null) return null;
  const u = unit as Record<string, unknown>;
  const s = subscription as Record<string, unknown>;
  const name = text(u.name, 160);
  const parsedUnit = {
    name: name ?? '', publicName: text(u.public_name, 160), organizationName: text(u.organization_name, 200), document: text(u.document, 32),
    address: text(u.address, 300), city: text(u.city, 120), contact: text(u.contact, 200),
    timeZone: u.time_zone === undefined ? DEFAULT_UNIT_TIME_ZONE : u.time_zone,
    court: text(u.court, 160), comarca: text(u.comarca, 120), division: text(u.division, 160), cnjOrganCode: organCode(u.cnj_organ_code),
    logoUrl: logo(u.logo_url), email: email(u.email),
  };
  if (!parsedUnit.name || Object.values(parsedUnit).includes(undefined) || !isValidTimeZone(parsedUnit.timeZone)) return null;
  const status = s.status;
  if (typeof status !== 'string' || !(SUBSCRIPTION_STATUSES as readonly string[]).includes(status)) return null;
  const planCode = text(s.plan_code, 80); const planName = text(s.plan_name, 160);
  const startedOn = day(s.started_on); const validUntil = day(s.valid_until); const graceUntil = day(s.grace_until);
  if ([planCode, planName, startedOn, validUntil, graceUntil].includes(undefined)) return null;
  const rawModules = s.modules ?? [];
  if (!Array.isArray(rawModules) || rawModules.length > MAX_MODULES) return null;
  const modules: UnitSummary['subscription']['modules'] = [];
  for (const entry of rawModules) {
    if (typeof entry !== 'object' || entry === null) return null;
    const m = entry as Record<string, unknown>;
    const code = text(m.code, 80); const moduleName = text(m.name, 160); const until = day(m.valid_until);
    if (!code || !/^[A-Za-z0-9._-]+$/.test(code) || moduleName === undefined || until === undefined
      || typeof m.status !== 'string' || !(MODULE_STATUSES as readonly string[]).includes(m.status)) return null;
    modules.push({ code, name: moduleName, status: m.status as ModuleStatus, validUntil: until });
  }
  const offers = parseOffers(s.offers);
  if (offers === null) return null;
  return {
    updatedAt: new Date(updatedAt).toISOString(), unit: parsedUnit as UnitSummary['unit'],
    subscription: { planCode: planCode as string | null, planName: planName as string | null, status: status as SubscriptionStatus,
      startedOn: startedOn as string | null, validUntil: validUntil as string | null, graceUntil: graceUntil as string | null, modules, offers },
  };
}

const MAX_OFFER_MODULES = 20;
const MAX_OFFER_PLANS = 10;

/** Planos por módulo: ausente vale vazio, assim como a lista vazia, que é como o PHP escreve um mapa sem itens; outro formato recusa o resumo. */
function parseOffers(raw: unknown): Record<string, string[]> | null {
  if (raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) return {};
  if (typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length > MAX_OFFER_MODULES) return null;
  const offers: Record<string, string[]> = {};
  for (const [code, plans] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(code) || !Array.isArray(plans) || plans.length > MAX_OFFER_PLANS) return null;
    const names: string[] = [];
    for (const plan of plans) {
      const name = text(plan, 160);
      if (!name) return null;
      names.push(name);
    }
    offers[code] = names;
  }
  return offers;
}

/** Grava a cópia de consulta. Um resumo mais antigo que o já guardado não a substitui. */
export async function storeUnitSummary(pool: Pool, scope: { organizationId: string; unitId: string }, summary: UnitSummary): Promise<'stored' | 'stale' | 'unit_not_found'> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (!await lockOrganizationUnit(connection, scope.organizationId, scope.unitId)) { await connection.rollback(); return 'unit_not_found'; }
    const [units] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM law_units WHERE organization_id = ? AND unit_id = ? LIMIT 1', [scope.organizationId, scope.unitId]);
    if (!units.length) { await connection.rollback(); return 'unit_not_found'; }
    const [current] = await connection.execute<Array<RowDataPacket & { sourceUpdatedAt: Date }>>(`SELECT source_updated_at AS sourceUpdatedAt
      FROM law_unit_profile WHERE organization_id = ? AND unit_id = ? FOR UPDATE`, [scope.organizationId, scope.unitId]);
    const sentAt = new Date(summary.updatedAt);
    if (current[0] && new Date(current[0].sourceUpdatedAt).getTime() > sentAt.getTime()) { await connection.rollback(); return 'stale'; }
    const u = summary.unit; const s = summary.subscription;
    await connection.execute('UPDATE law_units SET time_zone = ? WHERE organization_id = ? AND unit_id = ?',
      [u.timeZone, scope.organizationId, scope.unitId]);
    await connection.execute(`INSERT INTO law_unit_profile (organization_id, unit_id, name, public_name, organization_name, document, address, city, contact,
        court_name, comarca, court_division, cnj_organ_code, logo_url, institutional_email, source_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), public_name = VALUES(public_name),
        organization_name = VALUES(organization_name), document = VALUES(document), address = VALUES(address), city = VALUES(city),
        contact = VALUES(contact), court_name = VALUES(court_name), comarca = VALUES(comarca), court_division = VALUES(court_division),
        cnj_organ_code = VALUES(cnj_organ_code), logo_url = VALUES(logo_url), institutional_email = VALUES(institutional_email),
        source_updated_at = VALUES(source_updated_at), synced_at = CURRENT_TIMESTAMP(3)`,
    [scope.organizationId, scope.unitId, u.name, u.publicName, u.organizationName, u.document, u.address, u.city, u.contact,
      u.court, u.comarca, u.division, u.cnjOrganCode, u.logoUrl, u.email, sentAt]);
    await connection.execute(`INSERT INTO law_unit_subscription (organization_id, unit_id, plan_code, plan_name, status, started_on, valid_until, grace_until, offers, source_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE plan_code = VALUES(plan_code), plan_name = VALUES(plan_name), status = VALUES(status),
        started_on = VALUES(started_on), valid_until = VALUES(valid_until), grace_until = VALUES(grace_until), offers = VALUES(offers),
        source_updated_at = VALUES(source_updated_at), synced_at = CURRENT_TIMESTAMP(3)`,
    [scope.organizationId, scope.unitId, s.planCode, s.planName, s.status, s.startedOn, s.validUntil, s.graceUntil, JSON.stringify(s.offers), sentAt]);
    await connection.execute('DELETE FROM law_unit_subscription_modules WHERE organization_id = ? AND unit_id = ?', [scope.organizationId, scope.unitId]);
    for (const entry of s.modules) {
      await connection.execute(`INSERT INTO law_unit_subscription_modules (organization_id, unit_id, module_code, module_name, status, valid_until)
        VALUES (?, ?, ?, ?, ?, ?)`, [scope.organizationId, scope.unitId, entry.code, entry.name, entry.status, entry.validUntil]);
    }
    await connection.commit();
    return 'stored';
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

type ProfileRow = RowDataPacket & { name: string; publicName: string | null; organizationName: string | null; document: string | null; address: string | null;
  city: string | null; contact: string | null; timeZone?: string | null; court?: string | null; comarca?: string | null; division?: string | null; cnjOrganCode?: string | null;
  logoUrl?: string | null; email?: string | null; syncedAt: Date };
type SubscriptionRow = RowDataPacket & { planCode: string | null; planName: string | null; status: SubscriptionStatus; startedOn: string | null; validUntil: string | null; graceUntil: string | null; offers?: unknown };
type ModuleRow = RowDataPacket & { code: string; name: string | null; status: ModuleStatus; validUntil: string | null };

function safeJson(value: string): unknown { try { return JSON.parse(value); } catch { return null; } }

export type UnitSummaryView = { synced: boolean; syncedAt: string | null; portalUrl: string | null } & Partial<Pick<UnitSummary, 'unit' | 'subscription'>>;

export async function readUnitSummary(pool: Pool, scope: { organizationId: string; unitId: string }, portalUrl: string | null): Promise<UnitSummaryView> {
  const [profiles] = await pool.execute<ProfileRow[]>(`SELECT name, public_name AS publicName, organization_name AS organizationName, document, address, city, contact,
      court_name AS court, comarca, court_division AS division, cnj_organ_code AS cnjOrganCode, logo_url AS logoUrl, institutional_email AS email,
      synced_at AS syncedAt FROM law_unit_profile WHERE organization_id = ? AND unit_id = ?`, [scope.organizationId, scope.unitId]);
  if (!profiles[0]) return { synced: false, syncedAt: null, portalUrl };
  const [zones] = await pool.execute<Array<RowDataPacket & { timeZone: string | null }>>(
    'SELECT time_zone AS timeZone FROM law_units WHERE organization_id = ? AND unit_id = ? LIMIT 1', [scope.organizationId, scope.unitId]);
  const [subscriptions] = await pool.execute<SubscriptionRow[]>(`SELECT plan_code AS planCode, plan_name AS planName, status,
      DATE_FORMAT(started_on, '%Y-%m-%d') AS startedOn, DATE_FORMAT(valid_until, '%Y-%m-%d') AS validUntil, DATE_FORMAT(grace_until, '%Y-%m-%d') AS graceUntil, offers
    FROM law_unit_subscription WHERE organization_id = ? AND unit_id = ?`, [scope.organizationId, scope.unitId]);
  const [modules] = await pool.execute<ModuleRow[]>(`SELECT module_code AS code, module_name AS name, status, DATE_FORMAT(valid_until, '%Y-%m-%d') AS validUntil
    FROM law_unit_subscription_modules WHERE organization_id = ? AND unit_id = ? ORDER BY module_name, module_code`, [scope.organizationId, scope.unitId]);
  const p = profiles[0]; const s = subscriptions[0];
  return {
    synced: true, syncedAt: new Date(p.syncedAt).toISOString(), portalUrl,
    unit: { name: p.name, publicName: p.publicName, organizationName: p.organizationName, document: p.document, address: p.address, city: p.city, contact: p.contact,
      timeZone: isValidTimeZone(zones[0]?.timeZone) ? zones[0].timeZone : DEFAULT_UNIT_TIME_ZONE,
      court: p.court ?? null, comarca: p.comarca ?? null, division: p.division ?? null, cnjOrganCode: p.cnjOrganCode ?? null, logoUrl: p.logoUrl ?? null, email: p.email ?? null },
    subscription: {
      planCode: s?.planCode ?? null, planName: s?.planName ?? null, status: s?.status ?? 'none', startedOn: s?.startedOn ?? null,
      validUntil: s?.validUntil ?? null, graceUntil: s?.graceUntil ?? null, offers: parseOffers(typeof s?.offers === 'string' ? safeJson(s.offers) : s?.offers) ?? {},
      modules: modules.map((row) => ({ code: row.code, name: row.name, status: row.status, validUntil: row.validUntil })),
    },
  };
}

/** Endpoint interno chamado pelo Fokus Cloud, sem sessão de usuário e só com assinatura válida. */
export function registerUnitSummaryIngestRoute(app: FastifyInstance, pool: Pool, options: { secret: string; issuer: string; now?: () => number; nonces?: InternalNonceRegistry }): void {
  const now = options.now ?? Date.now;
  const nonces = options.nonces ?? mysqlInternalNonceRegistry(pool);
  // Caminho literal: a checagem de cobertura de autorização lê as rotas no código-fonte. Igual a UNIT_SUMMARY_PATH.
  app.post('/internal/unit-summaries', { config: { auth: 'public' } }, async (request, reply) => {
    const timestamp = String(request.headers['x-fokus-timestamp'] ?? '');
    const nonce = String(request.headers['x-fokus-nonce'] ?? '');
    const signature = String(request.headers['x-fokus-signature'] ?? '');
    const envelope = parseSummaryEnvelope(request.body, options.issuer);
    if (!envelope || !verifySummarySignature(options.secret, timestamp, nonce, signature, envelope, now())) return reply.code(401).send({ error: 'invalid_summary' });
    if (!await nonces.claim(nonce, Number(timestamp) + PROJECTION_MAX_SKEW_MS)) return reply.code(409).send({ error: 'replayed_summary' });
    const summary = parseSummaryPayload(envelope.payload);
    if (!summary) return reply.code(422).send({ error: 'invalid_summary_payload' });
    const result = await storeUnitSummary(pool, envelope, summary);
    if (result === 'unit_not_found') return reply.code(422).send({ error: 'unit_not_found' });
    return reply.code(200).send({ status: result });
  });
}

/** Consulta da unidade (qualquer perfil ativo) e da assinatura (só quem tem subscription.read, o administrador). */
/** `editable`: há ligação com o Cloud para gravar a edição (unit-profile.ts). */
export function registerUnitSummaryRoutes(app: FastifyInstance, pool: Pool, portalUrl: string | null, editable = false): void {
  // Qualquer perfil ativo consulta; 'authorized' não checa o módulo, então a recusa fica aqui.
  app.get('/unit/summary', { config: { permission: 'authorized' } }, async (request, reply) => {
    const { session, authorization } = lawContext(request);
    if (!authorization.moduleEnabled) return reply.code(403).send({ error: 'permission_denied' });
    const summary = { ...await readUnitSummary(pool, session.tenant, portalUrl), canEdit: editable && !session.support && hasLawPermission(authorization, 'unit.policies.manage') };
    // Quem não tem a permissão de consultar a assinatura (só o administrador) enxerga os dados cadastrais, mas não o plano nem a validade.
    // Todos recebem a disponibilidade dos módulos (sem datas), que o menu usa para esmaecer o que está fora do plano (REI-726).
    const sub = summary.subscription;
    const availability = summary.synced && sub && sub.status !== 'none'
      ? { planName: sub.planName, status: sub.status, modules: sub.modules.map((entry) => ({ code: entry.code, status: entry.status })), offers: sub.offers }
      : null;
    if (!hasLawPermission(authorization, 'subscription.read')) return { ...summary, subscription: undefined, availability };
    return { ...summary, availability };
  });
}
