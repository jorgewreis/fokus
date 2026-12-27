import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { ControlListService, registerControlListRoutes } from '../src/control-lists.js';
import { ControlReviewForbiddenError, ControlReviewRequiredError, ControlReviewService, registerControlReviewRoutes } from '../src/control-reviews.js';
import { registerExpeditionRoutes } from '../src/expedition-routes.js';
import { ExpeditionService } from '../src/expeditions.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;
const stage = '/workspaces/space/work-items/task/stage';
const record = { id: 'r1', cnj: '0000001-02.2026.8.05.0001', personId: 'pe1', personName: 'Davi Fictício', baseOn: '2026-12-01', nextReviewOn: null, reason: 'Decisão', values: {}, closedOn: null, closeReason: null };

describe('rotas da revisão das listas de controle', () => {
  let app: FastifyInstance;
  const openReviews = vi.fn().mockResolvedValue(undefined);
  afterEach(async () => { vi.restoreAllMocks(); openReviews.mockClear(); await app?.close(); });
  const build = (permissions: AuthorizationSnapshot['permissions']) => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerExpeditionRoutes(app, pool);
    registerControlReviewRoutes(app, pool);
    registerControlListRoutes(app, pool, openReviews);
    return app;
  };

  it('aceita as duas decisões e recusa as incompletas ou contraditórias', async () => {
    const transition = vi.spyOn(ExpeditionService.prototype, 'transitionTask').mockResolvedValue();
    build(['work.update', 'process.read', 'person.read', 'process.create']);
    const send = (reviewDecision: unknown) => app.inject({ method: 'PATCH', url: stage, payload: { stage: 'completed', reviewDecision } });
    const renewed = { outcome: 'renewed', decidedOn: '2026-12-01' };
    for (const decision of [renewed, { outcome: 'closed', decidedOn: '2026-12-01', reason: 'Revogação' }]) {
      expect((await send(decision)).statusCode).toBe(204);
      expect(transition.mock.lastCall?.at(-1)).toEqual({ decision, allowed: { record: true, custody: true } });
    }
    for (const wrong of [{}, { ...renewed, reason: 'Sobra' }, { ...renewed, outcome: 'closed' }, { ...renewed, outcome: 'outra' }, { ...renewed, decidedOn: '2026-02-30' }]) expect((await send(wrong)).statusCode).toBe(400);
  });

  it('informa ao serviço o que o perfil pode decidir e traduz as recusas', async () => {
    const transition = vi.spyOn(ExpeditionService.prototype, 'transitionTask').mockRejectedValue(new ControlReviewRequiredError());
    build(['work.update', 'process.read', 'person.read']);
    const send = () => app.inject({ method: 'PATCH', url: stage, payload: { stage: 'completed' } });
    let response = await send();
    expect([response.statusCode, response.json()]).toEqual([409, { error: 'control_review_required' }]);
    expect(transition.mock.lastCall?.at(-1)).toEqual({ allowed: { record: true, custody: false } });
    transition.mockRejectedValue(new ControlReviewForbiddenError());
    response = await send();
    expect([response.statusCode, response.json()]).toEqual([403, { error: 'control_review_forbidden' }]);
  });

  it('mostra a revisão a quem trabalha na tarefa', async () => {
    const review = { list: { name: 'Monitorados', reviewDays: 90 }, kind: 'record' as const, cnj: record.cnj, personName: null, baseOn: '2026-09-01', nextReviewOn: '2026-11-30', today: '2026-12-27', reasons: [{ code: 'Revogação', label: 'Revogação' }], allowed: false };
    vi.spyOn(ControlReviewService.prototype, 'preview').mockResolvedValue(review);
    build(['work.read']);
    expect((await app.inject('/workspaces/space/work-items/task/control-review')).statusCode).toBe(403);
    await app.close();
    build(['work.update']);
    expect((await app.inject('/workspaces/space/work-items/task/control-review')).json()).toEqual({ review });
  });

  it('prorroga pela lista, e a inclusão já abre as revisões devidas', async () => {
    const renew = vi.spyOn(ControlListService.prototype, 'renew').mockResolvedValue(record);
    vi.spyOn(ControlListService.prototype, 'include').mockResolvedValue(record);
    build(['work.read', 'work.update', 'process.read', 'person.read']);
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
    expect((await post('/control-lists/l1/records/r1/renew', {})).statusCode).toBe(400);
    expect((await post('/control-lists/l1/records/r1/renew', { decidedOn: '2026-12-01' })).statusCode).toBe(200);
    expect(renew.mock.lastCall?.slice(2)).toEqual(['l1', 'r1', { decidedOn: '2026-12-01' }]);
    expect(openReviews).not.toHaveBeenCalled();
    expect((await post('/control-lists/l1/records', { cnj: record.cnj, personId: 'pe1', baseOn: '2026-01-01', reason: 'Decisão', values: {} })).statusCode).toBe(201);
    expect(openReviews).toHaveBeenCalledTimes(1);
  });
});
