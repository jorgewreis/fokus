import Fastify, { type RouteOptions } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { CnjTableService } from '../src/cnj-tables.js';
import { CourtConsultationService } from '../src/court-consultations.js';
import { registerLawRoutes } from '../src/law-routes.js';
import { registerErrorBoundary } from '../src/observability.js';

/** Pool que nunca é consultado: registrar rotas não toca o banco. */
const pool = { execute: vi.fn(async () => { throw new Error('sem banco no registro das rotas'); }), query: vi.fn(), getConnection: vi.fn() } as unknown as Pool;

/** A composição inteira, como `server.ts` a monta, sem ambiente nem banco. */
export async function buildComposedApp(unitProjection = true) {
  const app = Fastify();
  const routes: RouteOptions[] = [];
  app.addHook('onRoute', (route) => { routes.push(route); });
  registerErrorBoundary(app);
  registerLawRoutes(app, {
    database: pool,
    cpfIdentitySecret: 'synthetic-cpf-identity-secret-with-32-bytes!',
    courtService: new CourtConsultationService(pool, []),
    cnjTables: new CnjTableService(pool, null),
    adjustDeadlines: async () => undefined,
    portalUrl: null,
    unitProjection: unitProjection ? { secret: 'synthetic-unit-projection-secret-32-bytes!', issuer: 'https://cloud.synthetic.test', supportAccessLimit: 5 } : null,
    cloudService: null,
    pingDatabase: async () => undefined,
  });
  await app.ready();
  return { app, routes };
}

const methodsOf = (route: RouteOptions) => (Array.isArray(route.method) ? route.method : [route.method]).filter((method) => method !== 'HEAD');

describe('composição das rotas da law-api', () => {
  it('toda rota é pública por declaração ou tem config.permission; as públicas são só saúde e ingestões assinadas', async () => {
    const { app, routes } = await buildComposedApp();
    const listed = routes.filter((route) => methodsOf(route).length > 0);
    expect(listed.length).toBeGreaterThan(150);
    const missing = listed.filter((route) => route.config?.auth !== 'public' && route.config?.permission === undefined)
      .map((route) => `${methodsOf(route).join(',')} ${route.url}`);
    expect(missing).toEqual([]);
    const publicRoutes = listed.filter((route) => route.config?.auth === 'public').map((route) => route.url).sort();
    expect(publicRoutes).toEqual(['/health', '/health/live', '/health/ready', '/internal/message-credits', '/internal/platform-notices', '/internal/support-revocations', '/internal/support-ticket-accesses', '/internal/unit-consultation-status', '/internal/unit-directory', '/internal/unit-projections', '/internal/unit-summaries']);
    await app.close();
  });

  it('sem a projeção de lotação, as ingestões do Cloud não existem', async () => {
    const { app, routes } = await buildComposedApp(false);
    expect(routes.some((route) => route.url.startsWith('/internal/'))).toBe(false);
    await app.close();
  });

  it('a autorização é registrada antes dos módulos e o gate de permissão acompanha', async () => {
    const { app, routes } = await buildComposedApp();
    expect(app.hasDecorator('authorizationService')).toBe(true);
    expect(app.hasDecorator('domainErrors')).toBe(true);
    expect(app.hasRequestDecorator('lawAuthorization')).toBe(true);
    // Sem sessão o gate não resolve nada; o handler então falha ao ler o contexto (500), nunca devolve dados.
    const response = await app.inject({ method: 'GET', url: '/people' });
    expect(response.statusCode).toBe(500);
    expect(routes.findIndex((route) => route.url === '/auth/authorization')).toBeLessThan(routes.findIndex((route) => route.url === '/people'));
    await app.close();
  });
});
