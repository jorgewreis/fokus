import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import {
  registerTaskStageRoutes, TaskStageBoundaryError, TaskStageNotAllowedError, TaskStageNotFoundError, TaskStageService, type TaskStageView,
} from '../src/task-stages.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const view: TaskStageView = { stages: [], current: 1, enteredAt: '2026-12-01T00:00:00.000Z', dueAt: '2026-12-03T00:00:00.000Z', overdue: false };
const actor = expect.objectContaining({ subject: 'synthetic-server' });
const url = '/workspaces/space/work-items/wi/model-stage';

describe('rotas das etapas do modelo', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  function build(permissions: AuthorizationSnapshot['permissions']) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerTaskStageRoutes(app, {} as Pool);
  }

  it('lê com work.read e muda com work.update, dizendo ao serviço se quem muda pode alocar', async () => {
    const get = vi.spyOn(TaskStageService.prototype, 'get').mockResolvedValue(view);
    const move = vi.spyOn(TaskStageService.prototype, 'move').mockResolvedValue(view);
    build([]);
    expect((await app.inject(url)).statusCode).toBe(403);
    await app.close();
    build(['work.read']);
    const read = await app.inject(url);
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual(view);
    expect(read.headers['cache-control']).toBe('no-store');
    expect(get).toHaveBeenCalledWith(actor, 'server', 'space', 'wi');
    expect((await app.inject({ method: 'POST', url, payload: { direction: 'next' } })).statusCode).toBe(403);
    expect(move).not.toHaveBeenCalled();
    await app.close();
    build(['work.update']);
    expect((await app.inject({ method: 'POST', url, payload: { toPosition: 2 } })).json()).toEqual(view);
    expect(move).toHaveBeenLastCalledWith(actor, 'server', 'space', 'wi', { toPosition: 2 }, false);
    await app.close();
    build(['work.update', 'work.assign']);
    expect((await app.inject({ method: 'POST', url, payload: { direction: 'previous' } })).statusCode).toBe(200);
    expect(move).toHaveBeenLastCalledWith(actor, 'server', 'space', 'wi', { direction: 'previous' }, true);
  });

  it('traduz tarefa ausente, mudança proibida e etapa fora do fluxo', async () => {
    vi.spyOn(TaskStageService.prototype, 'get').mockRejectedValue(new TaskStageNotFoundError());
    vi.spyOn(TaskStageService.prototype, 'move').mockRejectedValueOnce(new TaskStageNotAllowedError()).mockRejectedValueOnce(new TaskStageBoundaryError());
    build(['work.read', 'work.update']);
    const missing = await app.inject(url);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'model_stage_not_found' });
    const forbidden = await app.inject({ method: 'POST', url, payload: { direction: 'next' } });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toEqual({ error: 'permission_denied' });
    const boundary = await app.inject({ method: 'POST', url, payload: { direction: 'next' } });
    expect(boundary.statusCode).toBe(409);
    expect(boundary.json()).toEqual({ error: 'model_stage_boundary' });
  });
});
