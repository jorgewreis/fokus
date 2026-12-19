import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { CentralDeadlinesService, InvalidCentralDeadlinesError, registerCentralDeadlinesRoutes } from '../src/central-deadlines.js';
import { CentralHistoryService, InvalidCentralHistoryError, registerCentralHistoryRoutes } from '../src/central-history.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

describe('rotas da central: contrato e autorização', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  it('exige work.read em histórico e prazos antes de chamar os serviços', async () => {
    const history = { history: vi.fn() } as unknown as CentralHistoryService;
    const deadlines = { deadlines: vi.fn() } as unknown as CentralDeadlinesService;
    app = buildRouteTestApp({ authorization: syntheticAuthorization([]) });
    registerCentralHistoryRoutes(app, {} as Pool, history);
    registerCentralDeadlinesRoutes(app, {} as Pool, deadlines);

    const historyResponse = await app.inject('/workspaces/all/central/history');
    const deadlinesResponse = await app.inject('/workspaces/all/central/deadlines');
    expect(historyResponse.statusCode).toBe(403);
    expect(historyResponse.json()).toEqual({ error: 'permission_denied' });
    expect(deadlinesResponse.statusCode).toBe(403);
    expect(deadlinesResponse.json()).toEqual({ error: 'permission_denied' });
    expect(history.history).not.toHaveBeenCalled();
    expect(deadlines.deadlines).not.toHaveBeenCalled();
  });

  it('rejeita parâmetros de período fora do limite em ambos os contratos', async () => {
    const history = { history: vi.fn().mockRejectedValue(new InvalidCentralHistoryError()) } as unknown as CentralHistoryService;
    const deadlines = { deadlines: vi.fn().mockRejectedValue(new InvalidCentralDeadlinesError()) } as unknown as CentralDeadlinesService;
    app = buildRouteTestApp({ authorization: syntheticAuthorization(['work.read']) });
    registerCentralHistoryRoutes(app, {} as Pool, history);
    registerCentralDeadlinesRoutes(app, {} as Pool, deadlines);

    const historyResponse = await app.inject('/workspaces/all/central/history?days=71');
    const deadlinesResponse = await app.inject('/workspaces/all/central/deadlines?days=32');
    expect(historyResponse.statusCode).toBe(400);
    expect(historyResponse.json()).toEqual({ error: 'invalid_days' });
    expect(deadlinesResponse.statusCode).toBe(400);
    expect(deadlinesResponse.json()).toEqual({ error: 'invalid_days' });
  });

  it('preserva o contrato de resposta e os padrões de período', async () => {
    const historyPayload = { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '2026-12-01', to: '2026-12-08', days: [] };
    const deadlinesPayload = { spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '2026-12-01', to: '2026-12-08', days: [] };
    const history = { history: vi.fn().mockResolvedValue(historyPayload) } as unknown as CentralHistoryService;
    const deadlines = { deadlines: vi.fn().mockResolvedValue(deadlinesPayload) } as unknown as CentralDeadlinesService;
    app = buildRouteTestApp({ authorization: syntheticAuthorization(['work.read']) });
    registerCentralHistoryRoutes(app, {} as Pool, history);
    registerCentralDeadlinesRoutes(app, {} as Pool, deadlines);

    const historyResponse = await app.inject('/workspaces/all/central/history');
    const deadlinesResponse = await app.inject('/workspaces/all/central/deadlines');
    expect(historyResponse.statusCode).toBe(200);
    expect(historyResponse.json()).toEqual(historyPayload);
    expect(history.history).toHaveBeenCalledWith(expect.anything(), 'all', 70);
    expect(deadlinesResponse.statusCode).toBe(200);
    expect(deadlinesResponse.json()).toEqual(deadlinesPayload);
    expect(deadlines.deadlines).toHaveBeenCalledWith(expect.anything(), 'server', 'all', 15);
  });
});
