import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { AllocationNotAllowedError, AllocationService, AlreadyAllocatedError, registerAllocationRoutes } from '../src/allocation.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

/** O serviço é substituído no protótipo: estas rotas só traduzem permissão e erros, o sorteio fica em allocation.test.ts. */
describe('rotas de alocação', () => {
  let app: FastifyInstance;
  const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;
  const url = '/workspaces/space-1/work-items/task-1/allocation';
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('recusa quem não tem perfil na unidade antes de chamar o serviço', async () => {
    const allocate = vi.spyOn(AllocationService.prototype, 'allocate');
    app = buildRouteTestApp({ authorization: null });
    registerAllocationRoutes(app, pool);
    const response = await app.inject({ method: 'POST', url, payload: { mode: 'self_claim' } });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'permission_denied' });
    expect(allocate).not.toHaveBeenCalled();
  });

  it('entrega sessão, snapshot e modo ao serviço e devolve o resultado', async () => {
    const result = { assigneeSubject: 'synthetic-server', origin: 'self_claim' as const, pending: false };
    const allocate = vi.spyOn(AllocationService.prototype, 'allocate').mockResolvedValue(result);
    const authorization = syntheticAuthorization(['work.update']);
    app = buildRouteTestApp({ authorization });
    registerAllocationRoutes(app, pool);
    const response = await app.inject({ method: 'POST', url, payload: { mode: 'self_claim' } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(result);
    expect(allocate).toHaveBeenCalledWith(expect.objectContaining({ subject: 'synthetic-server' }), authorization, 'space-1', 'task-1', 'self_claim');
  });

  it('traduz os erros de domínio do serviço no status e código de sempre', async () => {
    const allocate = vi.spyOn(AllocationService.prototype, 'allocate').mockRejectedValueOnce(new AllocationNotAllowedError())
      .mockRejectedValueOnce(new AlreadyAllocatedError());
    app = buildRouteTestApp({ authorization: syntheticAuthorization(['work.read']) });
    registerAllocationRoutes(app, pool);
    const denied = await app.inject({ method: 'POST', url, payload: { mode: 'lottery' } });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ error: 'permission_denied' });
    expect(denied.headers['cache-control']).toBe('no-store');
    const taken = await app.inject({ method: 'POST', url, payload: { mode: 'lottery' } });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ error: 'already_allocated' });
    expect(allocate).toHaveBeenCalledTimes(2);
  });
});
