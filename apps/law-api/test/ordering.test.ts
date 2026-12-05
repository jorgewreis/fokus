import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import { defaultLawTaskOrderingWeights, type LawTaskOrderingWeights } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import type { AuthorizationService, AuthorizationSnapshot } from '../src/authorization.js';
import {
  explainRanking, InvalidOrderingWeightsError, orderingSql, OrderingWeightsService, registerOrderingRoutes, type RankingColumns,
} from '../src/ordering.js';

const session: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'synthetic-lead', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const day = { start: new Date('2026-12-04T03:00:00.000Z'), end: new Date('2026-12-05T03:00:00.000Z') };
const columns: RankingColumns = {
  score: '0', overdueDays: '0', duePoints: '0', legalRawPoints: '0', legalPoints: '0',
  taskLevel: 'medium', taskPoints: '0', expeditionLevel: null, expeditionPoints: '0', ageDays: '0', agePoints: '0',
};

describe('ordering score', () => {
  it('binds one value to every placeholder and inlines only bounded integers', () => {
    const built = orderingSql(defaultLawTaskOrderingWeights(), session, day);
    expect(built.columns.split('?')).toHaveLength(built.columnValues.length + 1);
    expect(built.legalJoin.split('?')).toHaveLength(built.legalJoinValues.length + 1);
    for (const bad of [-1, 1.5, 10001, '1 OR 1=1']) {
      expect(() => orderingSql({ ...defaultLawTaskOrderingWeights(), overdue: bad as number }, session, day))
        .toThrow(InvalidOrderingWeightsError);
    }
  });

  it('explains only what added points, keeping a limit that left nothing', () => {
    expect(explainRanking(columns, 'upcoming', 600)).toEqual({ score: 0, criteria: [] });
    expect(explainRanking({
      ...columns, score: '1210', overdueDays: '2', duePoints: '1020', legalRawPoints: '90', legalPoints: '0',
      taskPoints: '50', expeditionLevel: 'high', expeditionPoints: '75', ageDays: '65', agePoints: '65',
    }, 'overdue', 0)).toEqual({
      score: 1210,
      criteria: [
        { code: 'overdue', points: 1020, days: 2 },
        { code: 'legal_priorities', points: 0, uncappedPoints: 90, cap: 0 },
        { code: 'task_priority', points: 50, level: 'medium' },
        { code: 'expedition_priority', points: 75, level: 'high' },
        { code: 'age', points: 65, days: 65 },
      ],
    });
  });
});

describe('ordering weight routes', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());

  async function build(permissions: AuthorizationSnapshot['permissions']) {
    const saved: LawTaskOrderingWeights[] = [];
    app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = session; });
    app.decorate('authorizationService', {
      resolve: async () => ({ role: 'server', moduleEnabled: true, permissions, policies: {}, substitute: false }),
    } as unknown as AuthorizationService);
    const service = new OrderingWeightsService({} as Pool);
    service.read = async () => defaultLawTaskOrderingWeights();
    service.save = async (_session, weights) => { saved.push(weights); };
    registerOrderingRoutes(app, {} as Pool, service);
    await app.ready();
    return saved;
  }

  const put = (payload: unknown) => app.inject({ method: 'PUT', url: '/ordering-weights', payload: payload as object });

  it('lets any reader consult the weights and only the lead profiles change them', async () => {
    const saved = await build(['work.read']);
    const read = await app.inject('/ordering-weights');
    expect(read.statusCode).toBe(200);
    expect(read.headers['cache-control']).toBe('no-store');
    expect((await put(defaultLawTaskOrderingWeights())).statusCode).toBe(403);
    expect(saved).toEqual([]);
  });

  it('accepts a complete set of weights and rejects partial or out of range ones', async () => {
    const saved = await build(['work.read', 'work.catalog.manage']);
    const weights = defaultLawTaskOrderingWeights();
    expect((await put(weights)).statusCode).toBe(200);
    expect((await put({ ...weights, overdue: -1 })).statusCode).toBe(400);
    expect((await put({ ...weights, legalPriorities: { elderly: 1 } })).statusCode).toBe(400);
    expect((await put({ overdue: 1 })).statusCode).toBe(400);
    expect(saved).toEqual([weights]);
  });
});
