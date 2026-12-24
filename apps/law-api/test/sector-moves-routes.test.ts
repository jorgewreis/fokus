import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { MoveActsInvalidError, MoveSectorNotFoundError, SectorMoveService, registerSectorMoveRoutes } from '../src/sector-moves.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const gabinete = { id: 'sec-gab', name: 'Gabinete' };
const cartorio = { id: 'sec-car', name: 'Cartório' };
const secretaria = { id: 'sec-sec', name: 'Secretaria' };
const cnj = '0000001-02.2026.8.05.0001';

describe('rotas de movimentação entre setores', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  function build(permissions: AuthorizationSnapshot['permissions'], found: { id: string } | null = { id: 'proc-1' }) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    const service = new SectorMoveService({} as Pool);
    service.resolve = vi.fn().mockResolvedValue({ spaceId: 'space-1', entry: cartorio, sectors: [cartorio, gabinete, secretaria] });
    service.listActs = vi.fn().mockResolvedValue([{ act: 'Despacho', enabled: true, sectorId: 'sec-car', sectorArchived: false, templateId: null, movements: [], uses: 0 }]);
    service.saveActs = vi.fn().mockRejectedValue(new MoveActsInvalidError());
    service.setEntry = vi.fn().mockRejectedValue(new MoveSectorNotFoundError());
    service.history = vi.fn().mockResolvedValue([]);
    service.move = vi.fn().mockRejectedValue(new MoveSectorNotFoundError());
    registerSectorMoveRoutes(app, {} as Pool, async () => found, (value) => value === cnj, service);
    return service;
  }

  it('recusa com 403 quem não tem a permissão de cada rota', async () => {
    build(['person.read']);
    expect((await app.inject('/process-sectors')).statusCode).toBe(403);
    expect((await app.inject('/sector-move-acts')).json()).toEqual({ error: 'permission_denied' });
    expect((await app.inject({ method: 'PUT', url: '/sector-move-acts', payload: { acts: [{ act: 'Despacho', enabled: true }] } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/process-sectors/entry', payload: { sectorId: 'sec-gab' } })).statusCode).toBe(403);
    expect((await app.inject(`/processes/${cnj}/sector-moves`)).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/processes/${cnj}/sector`, payload: { sectorId: 'sec-gab' } })).statusCode).toBe(403);
  });

  it('lista setores e atos para quem lê processos ou trabalho e aplica a visibilidade do processo', async () => {
    build(['process.read']);
    const sectors = await app.inject('/process-sectors');
    expect(sectors.statusCode).toBe(200);
    expect(sectors.headers['cache-control']).toBe('no-store');
    expect(sectors.json()).toEqual({ sectors: [cartorio, gabinete, secretaria], entrySectorId: 'sec-car' });
    expect((await app.inject('/sector-move-acts')).json()).toEqual({ acts: [{ act: 'Despacho', enabled: true, sectorId: 'sec-car', sectorArchived: false, templateId: null, movements: [], uses: 0 }], sectors: [cartorio, gabinete, secretaria], entrySectorId: 'sec-car' });
    expect((await app.inject(`/processes/${cnj}/sector-moves`)).json()).toEqual({ moves: [] });
    expect((await app.inject('/processes/123/sector-moves')).json()).toEqual({ error: 'invalid_cnj' });
    await app.close();

    build(['work.read']);
    expect((await app.inject('/sector-move-acts')).statusCode).toBe(200);
    await app.close();

    build(['process.read'], null);
    expect((await app.inject(`/processes/${cnj}/sector-moves`)).json()).toEqual({ error: 'process_not_found' });
  });

  it('traduz os erros do serviço nos códigos de cada rota', async () => {
    build(['process.catalog.manage', 'work.catalog.manage', 'process.create']);
    const acts = await app.inject({ method: 'PUT', url: '/sector-move-acts', payload: { acts: [{ act: 'Despacho', enabled: true }] } });
    expect(acts.statusCode).toBe(422);
    expect(acts.json()).toEqual({ error: 'invalid_acts' });
    const entry = await app.inject({ method: 'PUT', url: '/process-sectors/entry', payload: { sectorId: 'nope' } });
    expect(entry.statusCode).toBe(404);
    expect(entry.json()).toEqual({ error: 'sector_not_found' });
    const move = await app.inject({ method: 'POST', url: `/processes/${cnj}/sector`, payload: { sectorId: 'nope' } });
    expect(move.statusCode).toBe(404);
    expect(move.json()).toEqual({ error: 'sector_not_found' });
  });
});
