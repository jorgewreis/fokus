import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { AuthorizationService, AuthorizationSnapshot } from '../../src/authorization.js';
import { registerErrorBoundary } from '../../src/observability.js';
import { registerPermissionGate } from '../../src/permission-gate.js';

export const syntheticSession: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-server', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};

export function syntheticAuthorization(permissions: AuthorizationSnapshot['permissions'], extra: Partial<AuthorizationSnapshot> = {}): AuthorizationSnapshot {
  return { role: 'server', roles: ['server'], moduleEnabled: true, permissions, policies: {}, substitute: false, ...extra };
}

export type RouteTestAppOptions = {
  session?: LawSession | null;
  /** Autorização devolvida pelo serviço; `null` simula pessoa sem perfil na unidade. */
  authorization?: AuthorizationSnapshot | null | ((session: LawSession) => Promise<AuthorizationSnapshot | null>);
  authorizationService?: Partial<AuthorizationService>;
};

/**
 * Aplicação de teste com o que toda rota autenticada encontra em produção: sessão já resolvida, serviço de autorização,
 * gate de permissão (`config.permission`) e handler central de erros. Quem testa uma rota só registra o módulo dela.
 */
export function buildRouteTestApp(options: RouteTestAppOptions = {}): FastifyInstance {
  const app = Fastify();
  const session = options.session === undefined ? syntheticSession : options.session;
  const resolve = typeof options.authorization === 'function' ? options.authorization
    : async () => (options.authorization === undefined ? syntheticAuthorization([]) : options.authorization);
  app.decorateRequest('lawSession', null);
  // Como o gancho de autenticação: a sessão já resolvida e toda resposta sem cache.
  app.addHook('onRequest', async (request, reply) => { request.lawSession = session; reply.header('Cache-Control', 'no-store'); });
  // Sem ajustes de setor no teste, a autorização no setor é a da unidade; quem testa o escopo por setor substitui.
  const resolveForSector = (scoped: LawSession) => resolve(scoped);
  app.decorate('authorizationService', { resolve, resolveForSector, ...options.authorizationService } as unknown as AuthorizationService);
  registerErrorBoundary(app);
  registerPermissionGate(app);
  return app;
}
