import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { healthResponseSchema, type HealthResponse } from '@fokus/contracts';

export type HealthDependencies = {
  /** Resolve quando o banco responde; rejeita ou demora quando não. */
  pingDatabase: () => Promise<unknown>;
  /** Tempo máximo que a prontidão espera pelo banco antes de o declarar fora (padrão 2 s). */
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`health check timed out after ${ms} ms`)), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

/**
 * Saúde da API em dois níveis, como o deploy e o balanceador precisam (Etapa 0 do plano de 12/12/2026):
 * - `/health/live`: o processo responde. Nunca consulta dependência, para o supervisor não reiniciar a API por culpa do banco.
 * - `/health/ready`: a API pode atender, o que inclui o MySQL responder a `SELECT 1`. Sem banco devolve 503.
 * - `/health`: alias de prontidão, mantido porque o deploy DEV e o nginx já o consultam.
 */
export function registerHealthRoutes(app: FastifyInstance, dependencies: HealthDependencies): void {
  const timeoutMs = dependencies.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const live = async (): Promise<HealthResponse> => ({ status: 'ok', service: 'law-api' });
  const ready = async (request: FastifyRequest, reply: FastifyReply): Promise<HealthResponse> => {
    reply.header('Cache-Control', 'no-store');
    try {
      await withTimeout(dependencies.pingDatabase(), timeoutMs);
      return { status: 'ok', service: 'law-api', checks: { database: 'up' } };
    } catch (error) {
      request.log.error({ err: error }, 'health: database unavailable');
      reply.code(503);
      return { status: 'unavailable', service: 'law-api', checks: { database: 'down' } };
    }
  };
  const schema = { response: { 200: healthResponseSchema, 503: healthResponseSchema } };

  app.get('/health/live', { config: { auth: 'public' }, schema: { response: { 200: healthResponseSchema } } }, live);
  app.get('/health/ready', { config: { auth: 'public' }, schema }, ready);
  app.get('/health', { config: { auth: 'public' }, schema }, ready);
}
