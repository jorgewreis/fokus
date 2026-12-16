import type { FastifyInstance } from 'fastify';
import type { CnjTableService } from './cnj-tables.js';
import type { CourtConsultationService } from './court-consultations.js';
import { lawContext } from './permission-gate.js';

/**
 * Sistema › Integrações (REI-843): estado da fila de consultas da unidade (DataJud/DJEN), falhas e da TPU, com o
 * reprocessamento em lote. Quem administra a unidade (unit.policies.manage) vê e opera.
 */

const nullableText = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;
const nullableInt = { anyOf: [{ type: 'integer' }, { type: 'null' }] } as const;
const statusSchema = {
  type: 'object', additionalProperties: false, required: ['consultations', 'tpu'],
  properties: {
    consultations: {
      type: 'object', additionalProperties: false,
      required: ['available', 'sources', 'counts', 'failures', 'failed', 'oldestPendingAt', 'restrictedProcesses', 'refresh'],
      properties: {
        available: { type: 'boolean' },
        sources: { type: 'array', items: { type: 'string' } },
        counts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['source', 'status', 'total'],
          properties: { source: { type: 'string' }, status: { type: 'string' }, total: { type: 'integer' } } } },
        failures: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['reason', 'total'],
          properties: { reason: { type: 'string' }, total: { type: 'integer' } } } },
        failed: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['cnj', 'source', 'reason', 'attempts', 'requestedAt'],
          properties: { cnj: { type: 'string' }, source: { type: 'string' }, reason: nullableText, attempts: { type: 'integer' }, requestedAt: nullableText } } },
        oldestPendingAt: nullableText,
        restrictedProcesses: { type: 'integer' },
        refresh: { type: 'object', additionalProperties: false, required: ['enabled', 'maxAgeHours', 'workerIntervalMs'],
          properties: { enabled: { type: 'boolean' }, maxAgeHours: { type: 'integer' }, workerIntervalMs: { type: 'integer' } } },
      },
    },
    tpu: {
      type: 'object', additionalProperties: false, required: ['configured', 'tables'],
      properties: {
        configured: { type: 'boolean' },
        tables: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind', 'active', 'removed', 'lastRun', 'lastSuccessAt'],
          properties: {
            kind: { type: 'string' }, active: { type: 'integer' }, removed: { type: 'integer' }, lastSuccessAt: nullableText,
            lastRun: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false,
              required: ['status', 'startedAt', 'finishedAt', 'items', 'deactivated', 'version', 'error'],
              properties: { status: { type: 'string' }, startedAt: { type: 'string' }, finishedAt: nullableText, items: nullableInt,
                deactivated: nullableInt, version: nullableText, error: nullableText } }] },
          } } },
      },
    },
  },
} as const;
const errorResponse = { type: 'object', required: ['error'], properties: { error: { type: 'string' } } } as const;

export type IntegrationRefreshPolicy = { enabled: boolean; maxAgeHours: number; workerIntervalMs: number };

export function registerIntegrationRoutes(app: FastifyInstance, deps: {
  court: CourtConsultationService; tables: CnjTableService; tpuConfigured: boolean; refresh: IntegrationRefreshPolicy;
}): void {
  app.get('/unit/integrations', {
    schema: { response: { 200: statusSchema, 403: errorResponse } },
    config: { permission: 'unit.policies.manage' },
  }, async (request) => {
    const { session } = lawContext(request);
    const [consultations, tables] = await Promise.all([deps.court.queueStatus(session), deps.tables.status()]);
    return { consultations: { ...consultations, refresh: deps.refresh }, tpu: { configured: deps.tpuConfigured, tables } };
  });

  app.post('/unit/integrations/consultations/retry', {
    schema: { response: { 200: { type: 'object', additionalProperties: false, required: ['retried'], properties: { retried: { type: 'integer' } } },
      403: errorResponse, 409: errorResponse } },
    config: { permission: 'unit.policies.manage' },
  }, async (request) => ({ retried: await deps.court.retryFailed(lawContext(request).session) }));
}

/**
 * Política da consulta externa (REI-843), lida do ambiente. Em produção o worker vem ligado (1 minuto) e a nova consulta
 * diária também; fora dela, só com as variáveis. `LAW_COURT_WORKER_INTERVAL_MS=0` desliga o worker e, com ele, a nova consulta;
 * `LAW_COURT_REFRESH_HOURS=0` desliga só a nova consulta.
 */
export function courtRefreshPolicy(env: Record<string, string | undefined>, nodeEnv: string): IntegrationRefreshPolicy {
  const whole = (value: string | undefined, fallback: number) => {
    const parsed = value === undefined || value.trim() === '' ? fallback : Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
  };
  const production = nodeEnv === 'production';
  const interval = whole(env.LAW_COURT_WORKER_INTERVAL_MS, production ? 60_000 : 0);
  const workerIntervalMs = interval >= 1000 ? interval : 0;
  const maxAgeHours = whole(env.LAW_COURT_REFRESH_HOURS, 24);
  return { enabled: workerIntervalMs > 0 && maxAgeHours > 0, maxAgeHours, workerIntervalMs };
}
