import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import {
  registerSpaceConfigurationRoutes, SpaceConfigurationConflictError, SpaceConfigurationInvalidError, SpaceConfigurationNotFoundError, SpaceConfigurationService,
} from '../src/space-configuration.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const actor = expect.objectContaining({ subject: 'synthetic-server' });

describe('rotas da configuração do espaço', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  function build(permissions: AuthorizationSnapshot['permissions']) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerSpaceConfigurationRoutes(app, {} as Pool);
  }

  it('lê com work.read e grava só com work.catalog.manage', async () => {
    const read = vi.spyOn(SpaceConfigurationService.prototype, 'read').mockResolvedValue({ stages: [] } as never);
    const rename = vi.spyOn(SpaceConfigurationService.prototype, 'renameStage').mockResolvedValue(undefined);
    build([]);
    expect((await app.inject('/workspaces/space/configuration')).statusCode).toBe(403);
    await app.close();
    build(['work.read']);
    const response = await app.inject('/workspaces/space/configuration');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ stages: [] });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(read).toHaveBeenCalledWith(actor, 'space');
    expect((await app.inject({ method: 'PATCH', url: '/workspaces/space/stages/st1', payload: { name: 'Nova' } })).statusCode).toBe(403);
    expect(rename).not.toHaveBeenCalled();
    await app.close();
    build(['work.catalog.manage']);
    expect((await app.inject({ method: 'PATCH', url: '/workspaces/space/stages/st1', payload: { name: 'Nova' } })).statusCode).toBe(204);
    expect(rename).toHaveBeenCalledWith(actor, 'space', 'st1', 'Nova');
  });

  it('traduz ausência, configuração inválida (com a mensagem) e conflito (com o próprio código)', async () => {
    vi.spyOn(SpaceConfigurationService.prototype, 'read').mockRejectedValue(new SpaceConfigurationNotFoundError());
    vi.spyOn(SpaceConfigurationService.prototype, 'addStage').mockRejectedValue(new SpaceConfigurationInvalidError('nome obrigatório'));
    vi.spyOn(SpaceConfigurationService.prototype, 'archiveItemType').mockRejectedValue(new SpaceConfigurationConflictError('item_type_in_use'));
    build(['work.read', 'work.catalog.manage']);
    const missing = await app.inject('/workspaces/space/configuration');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'not_found' });
    const invalid = await app.inject({ method: 'POST', url: '/workspaces/space/workflows/wf/stages', payload: { name: '' } });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toEqual({ error: 'invalid_configuration', message: 'nome obrigatório' });
    const conflict = await app.inject({ method: 'POST', url: '/workspaces/space/item-types/t1/archive' });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'item_type_in_use' });
  });
});
