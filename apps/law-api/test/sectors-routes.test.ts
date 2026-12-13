import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { registerSectorRoutes, SectorNotFoundError, SectorPersonInAnotherSectorError, SectorService, type Sector, type SectorInput } from '../src/sectors.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const sector: Sector = { id: 's1', name: 'Cartório', headTitle: 'Diretor de Secretaria', status: 'active', responsible: null, deputy: null, queue: [], inUse: 0, health: 'no_responsible' };
const input: SectorInput = { name: 'Cartório', headTitle: 'Diretor de Secretaria', responsibleSubject: null, deputySubject: null, queue: [] };
const actor = expect.objectContaining({ subject: 'synthetic-server' });

describe('rotas de setores', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  function build(permissions: AuthorizationSnapshot['permissions']) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerSectorRoutes(app, {} as Pool);
  }

  it('lê com process.read ou work.read e recusa quem não tem nenhuma das duas', async () => {
    const list = vi.spyOn(SectorService.prototype, 'list').mockResolvedValue([sector]);
    build(['process.read']);
    const response = await app.inject('/workspaces/space/sectors');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([sector]);
    expect(response.headers['cache-control']).toBe('no-store');
    await app.close();
    build(['work.read']);
    expect((await app.inject('/workspaces/space/sectors')).statusCode).toBe(200);
    await app.close();
    build(['process.catalog.manage']);
    const denied = await app.inject('/workspaces/space/sectors');
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ error: 'permission_denied' });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('grava só com process.catalog.manage', async () => {
    const create = vi.spyOn(SectorService.prototype, 'create').mockResolvedValue(sector);
    build(['work.read', 'process.read']);
    expect((await app.inject({ method: 'POST', url: '/workspaces/space/sectors', payload: input })).statusCode).toBe(403);
    expect(create).not.toHaveBeenCalled();
    await app.close();
    build(['process.catalog.manage']);
    const created = await app.inject({ method: 'POST', url: '/workspaces/space/sectors', payload: input });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual(sector);
    expect(create).toHaveBeenCalledWith(actor, 'space', input);
  });

  it('traduz os erros do serviço, com o setor onde a pessoa já está', async () => {
    vi.spyOn(SectorService.prototype, 'update').mockRejectedValue(new SectorPersonInAnotherSectorError('pessoa', 'Gabinete'));
    vi.spyOn(SectorService.prototype, 'archive').mockRejectedValue(new SectorNotFoundError());
    build(['process.catalog.manage']);
    const conflict = await app.inject({ method: 'PUT', url: '/workspaces/space/sectors/s1', payload: input });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'person_in_another_sector', reason: 'Gabinete' });
    const missing = await app.inject({ method: 'DELETE', url: '/workspaces/space/sectors/s1' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'sector_not_found' });
  });
});
