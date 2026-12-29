import type { LawSession } from '@fokus/auth';
import { LAW_COMPETENCES, LAW_CONTROL_LIST_TEMPLATES, LAW_DEADLINE_RULES, LAW_LEGAL_PRIORITY_CODES, LAW_MODULE_MANIFEST, LAW_PROCESS_PERSON_ROLES, lawCompetenceOffers } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { activeCompetences, readUnitCompetences, registerUnitCompetenceRoutes } from '../src/unit-competences.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const session = { issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: 0, authenticatedAt: 0, mfaVerifiedAt: 0,
  mfaMethods: ['totp'], tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
const since = new Date('2026-12-29T21:00:00.000Z');
const rows = [{ code: 'criminal', status: 'active', since }, { code: 'juizado_criminal', status: 'removed', since }, { code: 'codigo_futuro', status: 'active', since }];

describe('catálogo de competências', () => {
  it('só cita recurso, lista, papel e prioridade que existem', () => {
    const known = {
      features: LAW_MODULE_MANIFEST.flatMap((entry) => (entry.features ?? []).map((feature) => feature.key)), controlLists: LAW_CONTROL_LIST_TEMPLATES.map((entry) => entry.key),
      processRoles: LAW_PROCESS_PERSON_ROLES, legalPriorities: LAW_LEGAL_PRIORITY_CODES,
    } as Record<'features' | 'controlLists' | 'processRoles' | 'legalPriorities', readonly string[]>;
    for (const entry of LAW_COMPETENCES) {
      for (const kind of ['features', 'controlLists', 'processRoles', 'legalPriorities'] as const) expect(entry[kind].filter((item) => !known[kind].includes(item)), `${entry.code} ${kind}`).toEqual([]);
      expect(LAW_DEADLINE_RULES, entry.code).toContain(entry.deadlineRule);
      expect(entry.deadlineBasis, entry.code).not.toBe('');
    }
    expect(new Set(LAW_COMPETENCES.map((entry) => entry.code)).size).toBe(LAW_COMPETENCES.length);
  });

  it('o prazo do Juizado Especial Criminal corre em dias corridos, e o do cível em dias úteis', () => {
    const rule = (code: string) => LAW_COMPETENCES.find((entry) => entry.code === code)!.deadlineRule;
    expect([rule('juizado_criminal'), rule('juizado_civel')]).toEqual(['CPP_798', 'CPC_219']);
  });

  it('oferece o genérico a todos e o próprio só a quem importou a competência', () => {
    expect(lawCompetenceOffers('features', 'processos.prescricao', ['civel'])).toBe(false);
    expect(lawCompetenceOffers('features', 'processos.prescricao', ['civel', 'juizado_criminal'])).toBe(true);
    expect(lawCompetenceOffers('controlLists', 'custody', ['juizado_criminal'])).toBe(false);
    expect(lawCompetenceOffers('features', 'processos.parados', [])).toBe(true);
    expect(lawCompetenceOffers('processRoles', 'interested_third_party', [])).toBe(true);
    // A unidade criminal de hoje continua com tudo o que tem.
    for (const kind of ['features', 'controlLists', 'processRoles', 'legalPriorities'] as const) {
      for (const item of LAW_COMPETENCES.flatMap((entry) => [...entry[kind]])) expect(lawCompetenceOffers(kind, item, ['criminal']), item).toBe(true);
    }
  });
});

describe('competências da unidade', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });
  const build = async (permissions: AuthorizationSnapshot['permissions']) => {
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, { role: 'lead', roles: ['lead'], moduleEnabled: true }) });
    const calls: unknown[][] = [];
    const pool = { execute: async (_sql: string, values: unknown[]) => { calls.push(values); return [rows, []]; } } as unknown as Pool;
    registerUnitCompetenceRoutes(app, pool);
    await app.ready();
    return { app, calls, pool };
  };

  it('devolve o catálogo inteiro com a situação de cada competência na unidade', async () => {
    const { app, calls, pool } = await build(['process.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/competences' });
    expect(response.statusCode).toBe(200);
    const { competences } = response.json();
    expect(competences.map((entry: { code: string }) => entry.code)).toEqual(LAW_COMPETENCES.map((entry) => entry.code));
    expect(competences[0]).toEqual({ code: 'criminal', label: 'Vara Criminal', stage: 'available', status: 'active', since: since.toISOString() });
    expect(competences[1]).toMatchObject({ code: 'juizado_criminal', status: 'removed' });
    expect(competences[2]).toMatchObject({ status: 'never', since: null });
    expect(calls[0]).toEqual(['org', 'unit']);
    expect(activeCompetences(await readUnitCompetences(pool, session.tenant))).toEqual(['criminal']);
  });

  it('exige a consulta a processos', async () => {
    const { app } = await build(['work.read']);
    expect((await app.inject({ method: 'GET', url: '/unit/competences' })).statusCode).toBe(403);
  });
});
