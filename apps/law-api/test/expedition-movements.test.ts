import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { actMovements, ExpeditionMovementService, registerExpeditionMovementRoutes } from '../src/expedition-movements.js';
import { MovementProcessNotFoundError } from '../src/movement-links.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cnj = '0000001-59.2026.8.05.0001';
const acts = [{ act: 'Decisão', codes: [332] }, { act: 'Despacho', codes: [] }, { act: 'Audiência', codes: [970] }];

describe('movimentações que correspondem aos atos', () => {
  it('traz as que citam um ato pelo código ou pelo título, da mais nova para a mais antiga e sem repetição', () => {
    const found = actMovements([
      { date: '2026-12-01', at: '2026-12-01T12:00:00.000Z', code: 11010, title: 'Expedição de despacho' },
      { date: '2026-12-10', at: '2026-12-10T12:00:00.000Z', code: 332, title: 'Concessão de liberdade' },
      { date: '2026-12-10', at: '2026-12-10T12:00:00.000Z', code: 332, title: 'Concessão de liberdade' },
      { date: '2026-12-11', at: '2026-12-11T12:00:00.000Z', code: 581, title: 'Documento juntado' },
      { date: '2026-12-12', code: 51, title: 'Conclusos para despacho' },
      { date: '2026-12-05', code: 970, title: 'Audiência' },
      { date: '2026-12-20', title: 'Despacho sem código' },
    ], acts);
    expect(found.map(({ act, title, key }) => [act, title, key])).toEqual([
      ['Decisão', 'Concessão de liberdade', '332:2026-12-10T12:00:00.000Z'],
      ['Audiência', 'Audiência', '970:2026-12-05'],
      ['Despacho', 'Expedição de despacho', '11010:2026-12-01T12:00:00.000Z'],
    ]);
  });
});

describe('rota das movimentações dos atos', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());
  const build = (permissions: Parameters<typeof syntheticAuthorization>[0]) => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    const service = new ExpeditionMovementService({} as Pool);
    service.forProcess = vi.fn().mockRejectedValue(new MovementProcessNotFoundError());
    registerExpeditionMovementRoutes(app, {} as Pool, service);
  };

  it('exige ler processos e criar trabalho, valida o número e responde 404 ao que está fora do acesso', async () => {
    build(['process.read']);
    expect((await app.inject(`/processes/${cnj}/act-movements`)).statusCode).toBe(403);
    await app.close();
    build(['process.read', 'work.create']);
    expect((await app.inject('/processes/123/act-movements')).json()).toEqual({ error: 'invalid_cnj' });
    const hidden = await app.inject(`/processes/${cnj}/act-movements`);
    expect([hidden.statusCode, hidden.json()]).toEqual([404, { error: 'process_not_found' }]);
  });
});
