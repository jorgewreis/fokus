/**
 * Permissão declarada na rota (etapa 3 do plano de 12/12): `config.permission` substitui, em cada handler, a leitura da
 * sessão por cast, a chamada a `authorizationService.resolve` e o 403 escrito à mão.
 *
 * - `'work.read'` ou `['work.read', 'work.update']`: resolve a autorização uma vez e exige todas as permissões.
 * - `'authorized'`: resolve e exige um perfil na unidade; a regra fina fica no handler (ex.: criar com ou sem responsável).
 * - `'session'`: só a sessão, já garantida pelo gancho de autenticação; o serviço chamado é quem recusa (ex.: perfis).
 *
 * O resultado fica em `request.lawAuthorization`, lido pelos handlers por `lawContext(request)`.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { hasLawPermission, type AuthorizationSnapshot, type LawPermission } from './authorization.js';

export type RoutePermission = LawPermission | readonly LawPermission[] | 'authorized' | 'session';

declare module 'fastify' {
  interface FastifyContextConfig {
    permission?: RoutePermission;
    /**
     * Rota de um setor (parâmetros `spaceId` e `sectorId`): a permissão é resolvida com os ajustes daquele setor
     * (REI-838), então o que foi concedido no setor A não vale no B, e o que foi negado no A não tira dos demais.
     */
    sectorScoped?: boolean;
  }
  interface FastifyRequest {
    lawAuthorization: AuthorizationSnapshot | null;
  }
}

export type LawRequestContext = { session: LawSession; authorization: AuthorizationSnapshot };

/** Permissões exigidas por um valor de `config.permission`; vazio quando a rota decide sozinha ou delega ao serviço. */
export function requiredPermissions(permission: RoutePermission): readonly LawPermission[] {
  if (permission === 'authorized' || permission === 'session') return [];
  return typeof permission === 'string' ? [permission] : permission;
}

export function registerPermissionGate(app: FastifyInstance): void {
  app.decorateRequest('lawAuthorization', null);
  app.addHook('preHandler', async (request, reply) => {
    const permission = request.routeOptions.config.permission;
    if (permission === undefined || permission === 'session' || !request.lawSession) return;
    const params = request.params as Record<string, unknown> | undefined;
    const sector = request.routeOptions.config.sectorScoped && typeof params?.spaceId === 'string' && typeof params?.sectorId === 'string'
      ? { spaceId: params.spaceId, sectorId: params.sectorId } : null;
    const authorization = sector
      ? await app.authorizationService.resolveForSector(request.lawSession, sector.spaceId, sector.sectorId)
      : await app.authorizationService.resolve(request.lawSession);
    request.lawAuthorization = authorization;
    const needed = requiredPermissions(permission);
    if (!authorization || !needed.every((item) => hasLawPermission(authorization, item))) {
      return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    }
  });
}

/** Sessão de uma rota autenticada. Falta dela é erro de montagem (rota pública lendo sessão), não de uso: vira 500. */
export function lawSessionOf(request: FastifyRequest): LawSession {
  if (!request.lawSession) throw new Error(`Rota ${request.method} ${request.routeOptions.url} exige sessão e não tem config.auth público.`);
  return request.lawSession;
}

/** Sessão e autorização de uma rota com `config.permission` resolvido pelo gate. */
export function lawContext(request: FastifyRequest): LawRequestContext {
  const session = lawSessionOf(request);
  if (!request.lawAuthorization) {
    throw new Error(`Rota ${request.method} ${request.routeOptions.url} lê a autorização sem config.permission que a resolva.`);
  }
  return { session, authorization: request.lawAuthorization };
}
