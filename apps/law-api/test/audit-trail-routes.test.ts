import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { LawAuditRecord, LawAuditRecordDetail } from '@fokus/contracts';
import { AuditRecordNotFoundError, AuditTrailService, decodeAuditCursor, encodeAuditCursor, InvalidAuditCursorError, registerAuditTrailRoutes } from '../src/audit-trail.js';
import { buildRouteTestApp, syntheticAuthorization, syntheticSession } from './helpers/route-app.js';

const record: LawAuditRecord = {
  id: 'record-1', kind: 'expedition', title: 'Mandado', cnj: '0000001-02.2026.8.05.0001', createdAt: '2026-12-11T12:00:00.000Z', template: null, migratedTemplate: null,
};
const detail: LawAuditRecordDetail = { ...record, templateVersion: null, tasks: [] };
const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;

describe('rotas da trilha de auditoria', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });

  function build(permissions: Parameters<typeof syntheticAuthorization>[0]) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerAuditTrailRoutes(app, pool);
    return app;
  }

  it('busca registros só com audit.read e passa o papel de leitura ao serviço', async () => {
    const search = vi.spyOn(AuditTrailService.prototype, 'search').mockResolvedValue({ records: [record], nextCursor: 'next' });
    build(['work.read']);
    expect((await app.inject('/workspaces/space/audit/records?q=mandado')).statusCode).toBe(403);
    expect(search).not.toHaveBeenCalled();
    await app.close();
    build(['audit.read']);
    const response = await app.inject('/workspaces/space/audit/records?q=mandado');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ records: [record], nextCursor: 'next' });
    expect(search).toHaveBeenCalledWith(syntheticSession, 'server', 'space', 'mandado', { limit: 25, cursor: undefined });
    expect((await app.inject('/workspaces/space/audit/records?limit=100&cursor=abc')).statusCode).toBe(200);
    expect(search).toHaveBeenLastCalledWith(syntheticSession, 'server', 'space', '', { limit: 100, cursor: 'abc' });
    expect((await app.inject('/workspaces/space/audit/records?limit=101')).statusCode).toBe(400);
    search.mockRejectedValueOnce(new InvalidAuditCursorError());
    const bad = await app.inject('/workspaces/space/audit/records?cursor=xx');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid_cursor' });
  });

  it('o cursor guarda criação e id do último registro e recusa o que não emitiu', () => {
    const cursor = encodeAuditCursor(record);
    expect(decodeAuditCursor(cursor)).toEqual({ createdAt: new Date(record.createdAt), id: 'record-1' });
    expect(() => decodeAuditCursor('não é um cursor')).toThrow(InvalidAuditCursorError);
    expect(() => decodeAuditCursor(Buffer.from('["data inválida","id"]').toString('base64url'))).toThrow(InvalidAuditCursorError);
  });

  it('detalha o registro só com audit.read e traduz registro inexistente em 404', async () => {
    const read = vi.spyOn(AuditTrailService.prototype, 'detail').mockResolvedValue(detail);
    build(['work.read']);
    expect((await app.inject('/workspaces/space/audit/records/record-1')).statusCode).toBe(403);
    await app.close();
    build(['audit.read']);
    const response = await app.inject('/workspaces/space/audit/records/record-1');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(detail);
    expect(read).toHaveBeenCalledWith(syntheticSession, 'server', 'space', 'record-1');
    read.mockRejectedValueOnce(new AuditRecordNotFoundError());
    const missing = await app.inject('/workspaces/space/audit/records/record-2');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'audit_record_not_found' });
    expect(missing.headers['cache-control']).toBe('no-store');
  });
});
