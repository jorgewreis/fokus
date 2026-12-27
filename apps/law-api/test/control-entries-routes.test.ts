import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { ControlEntryRequiredError, ControlEntryService, registerControlEntryRoutes } from '../src/control-entries.js';
import { registerExpeditionRoutes } from '../src/expedition-routes.js';
import { ExpeditionService } from '../src/expeditions.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cnj = '0000001-02.2026.8.05.0001';
const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;
const stage = '/workspaces/space/work-items/task/stage';

describe('rotas da entrada em lista de controle', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  const build = (permissions: AuthorizationSnapshot['permissions'], find = vi.fn().mockResolvedValue({ id: 'p1' })) => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerExpeditionRoutes(app, pool);
    registerControlEntryRoutes(app, pool, find, () => true);
    return app;
  };

  it('aceita as duas respostas e recusa as incompletas ou contraditórias', async () => {
    const transition = vi.spyOn(ExpeditionService.prototype, 'transitionTask').mockResolvedValue();
    build(['work.update', 'process.read', 'person.read']);
    const send = (controlEntry: unknown) => app.inject({ method: 'PATCH', url: stage, payload: { stage: 'completed', controlEntry } });
    const included = { personIds: ['pe1'], baseOn: '2026-12-01', values: {} };
    for (const entry of [included, { skipReason: 'Sem efeito' }]) {
      expect((await send(entry)).statusCode).toBe(204);
      expect(transition.mock.lastCall?.at(-1)).toEqual({ entry, allowed: true });
    }
    for (const wrong of [{}, { personIds: ['pe1'] }, { ...included, personIds: [] }, { ...included, skipReason: 'Os dois' }, { ...included, baseOn: '2026-02-30' }, { skipReason: '' }]) expect((await send(wrong)).statusCode).toBe(400);
    expect(transition).toHaveBeenCalledTimes(2);
  });

  it('informa ao serviço que o perfil não consulta pessoas e traduz a falta de resposta', async () => {
    const transition = vi.spyOn(ExpeditionService.prototype, 'transitionTask').mockRejectedValue(new ControlEntryRequiredError());
    build(['work.update', 'process.read']);
    const response = await app.inject({ method: 'PATCH', url: stage, payload: { stage: 'completed' } });
    expect([response.statusCode, response.json()]).toEqual([409, { error: 'control_entry_required' }]);
    expect(transition.mock.lastCall?.at(-1)).toEqual({ allowed: false });
  });

  it('mostra os registros do processo só a quem pode ler processos e pessoas', async () => {
    const read = vi.spyOn(ControlEntryService.prototype, 'ofProcess').mockResolvedValue({ today: '2026-12-26', records: [] });
    const url = `/processes/${cnj}/control-records`;
    build(['work.read', 'process.read']);
    expect((await app.inject(url)).statusCode).toBe(403);
    await app.close();
    build(['work.read', 'process.read', 'person.read'], vi.fn().mockResolvedValue(null));
    expect((await app.inject(url)).statusCode).toBe(404);
    expect(read).not.toHaveBeenCalled();
    await app.close();
    build(['work.read', 'process.read', 'person.read']);
    expect((await app.inject(url)).json()).toEqual({ today: '2026-12-26', records: [] });
  });
});
