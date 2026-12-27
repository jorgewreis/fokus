import type { FastifyInstance } from 'fastify';
import type { LawControlReport } from '@fokus/contracts';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { ControlReportOutdatedError, ControlReportService, registerControlReportRoutes } from '../src/control-reports.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;
const base = '/control-lists/l1/reports';
const report: LawControlReport = { id: 'r1', from: '2026-11-01', to: '2026-11-30', monthly: true, version: 1, rectifies: null, status: 'pending', latest: true, outdated: false, recipient: 'Cejusc', columns: ['Processo'], records: 0, restricted: 0,
  pdfHash: 'a'.repeat(64), preparedBy: 'Chefia Fictícia', preparedAt: '2026-12-01T12:00:00.000Z', decidedBy: null, decidedAt: null, returnReason: null, email: null, delivery: null, expiredAt: null };
const able: AuthorizationSnapshot['permissions'] = ['work.control_report.approve', 'process.read', 'person.read'];

describe('rotas da relação das listas de controle', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  const build = (permissions: AuthorizationSnapshot['permissions']) => { app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) }); registerControlReportRoutes(app, pool); return app; };

  it('exige a permissão própria em todas as rotas', async () => {
    build(['work.read', 'work.update', 'work.catalog.manage', 'process.read', 'person.read']);
    for (const [method, url, payload] of [['GET', base, undefined], ['POST', base, { from: '2026-11-01', to: '2026-11-30' }], ['GET', `${base}/r1/file`, undefined], ['POST', `${base}/r1/approve`, { pdfHash: 'a'.repeat(64) }], ['POST', `${base}/r1/send`, { pdfHash: 'a'.repeat(64) }], ['POST', `${base}/r1/return`, { reason: 'x' }]] as const) {
      expect((await app.inject({ method, url, ...(payload ? { payload } : {}) })).statusCode).toBe(403);
    }
  });

  it('valida a entrada e traduz a versão que perdeu a validade', async () => {
    const approve = vi.spyOn(ControlReportService.prototype, 'approve').mockRejectedValue(new ControlReportOutdatedError());
    vi.spyOn(ControlReportService.prototype, 'prepare').mockResolvedValue(report);
    build(able);
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
    expect((await post(base, { from: '2026-11-01' })).statusCode).toBe(400);
    expect((await post(base, { from: '2026-11-01', to: '2026-11-30' })).json()).toEqual(report);
    expect((await post(`${base}/r1/approve`, { pdfHash: 'curto' })).statusCode).toBe(400);
    expect(approve).not.toHaveBeenCalled();
    const refused = await post(`${base}/r1/approve`, { pdfHash: 'a'.repeat(64) });
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'control_report_outdated' }]);
    expect((await post(`${base}/r1/return`, { reason: '' })).statusCode).toBe(400);
  });

  it('entrega o PDF sem deixá-lo em cache', async () => {
    vi.spyOn(ControlReportService.prototype, 'file').mockResolvedValue({ pdf: Buffer.from('%PDF-1.7'), name: 'relacao-mensal-2026-11-v1.pdf' });
    build(able);
    const response = await app.inject(`${base}/r1/file`);
    expect(response.headers).toMatchObject({ 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="relacao-mensal-2026-11-v1.pdf"', 'cache-control': 'no-store' });
    expect(response.body).toBe('%PDF-1.7');
  });
});
