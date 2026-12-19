import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applySectorOverrides, AuthorizationService, InvalidSectorPermissionsError, resolveLawAuthorization, type AuthorizationSnapshot,
} from '../src/authorization.js';
import { registerSectorRoutes, SectorService, type Sector, type SectorInput } from '../src/sectors.js';
import { buildRouteTestApp, syntheticSession } from './helpers/route-app.js';

const sector: Sector = { id: 'setor-a', name: 'Cartório', headTitle: null, status: 'active', responsible: null, deputy: null, queue: [], inUse: 0, health: 'no_responsible' };
const input: SectorInput = { name: 'Cartório', headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] };
const server = resolveLawAuthorization({ role: 'server', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
const admin = resolveLawAuthorization({ role: 'administrator', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;

describe('permissões por setor (REI-838)', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); app = undefined; });

  it('concessão só no setor A: grava no A e é recusada no B, pela API', async () => {
    const update = vi.spyOn(SectorService.prototype, 'update').mockResolvedValue(sector);
    const resolveForSector = vi.fn(async (_session: LawSession, _spaceId: string, sectorId: string): Promise<AuthorizationSnapshot> =>
      applySectorOverrides(server, sectorId === 'setor-a' ? [{ permission: 'process.catalog.manage', effect: 'grant' }] : []));
    app = buildRouteTestApp({ authorization: server, authorizationService: { resolveForSector } });
    registerSectorRoutes(app, {} as Pool);

    const inA = await app.inject({ method: 'PUT', url: '/workspaces/espaco/sectors/setor-a', payload: input });
    expect(inA.statusCode).toBe(200);
    const inB = await app.inject({ method: 'PUT', url: '/workspaces/espaco/sectors/setor-b', payload: input });
    expect(inB.statusCode).toBe(403);
    expect(inB.json()).toEqual({ error: 'permission_denied' });
    const archiveB = await app.inject({ method: 'DELETE', url: '/workspaces/espaco/sectors/setor-b' });
    expect(archiveB.statusCode).toBe(403);
    expect(update).toHaveBeenCalledTimes(1);
    expect(resolveForSector).toHaveBeenCalledWith(expect.objectContaining({ subject: syntheticSession.subject }), 'espaco', 'setor-b');
    // Criar setor não é de um setor: segue a permissão da unidade.
    const created = await app.inject({ method: 'POST', url: '/workspaces/espaco/sectors', payload: input });
    expect(created.statusCode).toBe(403);
  });

  it('restrição só no setor A tira a permissão no A e mantém no B', () => {
    const lead = resolveLawAuthorization({ role: 'lead', entitlementActive: true, overrides: [], policies: {}, substitute: false })!;
    const inA = applySectorOverrides(lead, [{ permission: 'work.assign', effect: 'deny' }]);
    expect(inA.permissions).not.toContain('work.assign');
    expect(applySectorOverrides(lead, []).permissions).toContain('work.assign');
  });

  it('ajuste de setor não abre permissão com trava, mesmo gravado direto no banco', () => {
    const boosted = applySectorOverrides(server, [
      { permission: 'process.inclusions.manage', effect: 'grant' }, { permission: 'profiles.manage', effect: 'grant' },
      { permission: 'members.invite', effect: 'grant' }, { permission: 'work.assign', effect: 'grant' },
    ]);
    expect(boosted.permissions).toContain('work.assign');
    for (const locked of ['process.inclusions.manage', 'profiles.manage', 'members.invite'] as const) expect(boosted.permissions).not.toContain(locked);
    // O administrador sempre gerencia perfis: restrição de setor não tira.
    expect(applySectorOverrides(admin, [{ permission: 'profiles.manage', effect: 'deny' }]).permissions).toContain('profiles.manage');
  });

  it('recusa conceder por setor permissão que não se delega, antes de abrir transação', async () => {
    const pool = { getConnection: vi.fn() } as unknown as Pool;
    const service = new AuthorizationService(pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    vi.spyOn(service, 'resolve').mockResolvedValue(admin);
    await expect(service.setMemberSectorPermissions(syntheticSession, 'pessoa', 'espaco', 'setor-a',
      [{ permission: 'process.inclusions.manage', effect: 'grant' }])).rejects.toBeInstanceOf(InvalidSectorPermissionsError);
    await expect(service.setMemberSectorPermissions(syntheticSession, 'pessoa', 'espaco', 'setor-a',
      [{ permission: 'work.read', effect: 'grant' }, { permission: 'work.read', effect: 'deny' }])).rejects.toBeInstanceOf(InvalidSectorPermissionsError);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });

  it('grava os ajustes do setor com evento de auditoria que traz o antes e o depois', async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const connection = {
      beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
      execute: vi.fn(async (sql: string, values: unknown[] = []) => {
        calls.push({ sql, values });
        if (/FROM law_user_unit_roles/.test(sql) || /FROM law_sectors/.test(sql)) return [[{ 1: 1 }], []];
        if (/SELECT permission_code AS permission, effect FROM law_user_sector_permission_overrides/.test(sql)) return [[{ permission: 'work.assign', effect: 'deny' }], []];
        return [{ affectedRows: 1 }, []];
      }),
    } as unknown as PoolConnection;
    const pool = { getConnection: vi.fn(async () => connection) } as unknown as Pool;
    const service = new AuthorizationService(pool, 'test-secret-that-is-at-least-thirty-two-bytes');
    vi.spyOn(service, 'resolve').mockResolvedValue(admin);
    vi.spyOn(service as unknown as { requireProfileManagerLocked: () => Promise<void> }, 'requireProfileManagerLocked').mockResolvedValue();

    await service.setMemberSectorPermissions(syntheticSession, 'pessoa', 'espaco', 'setor-a', [{ permission: 'process.catalog.manage', effect: 'grant' }]);

    const inserted = calls.filter((call) => call.sql.includes('INSERT INTO law_user_sector_permission_overrides'));
    expect(inserted).toHaveLength(1);
    expect(inserted[0]!.values).toEqual([syntheticSession.issuer, 'pessoa', 'synthetic-org', 'synthetic-unit', 'espaco', 'setor-a', 'process.catalog.manage', 'grant']);
    const audit = calls.find((call) => call.sql.includes('INSERT INTO law_audit_events'))!;
    expect(audit.values[5]).toBe('authorization.member.sector_permissions.changed');
    expect(JSON.parse(String(audit.values[8]))).toEqual({
      spaceId: 'espaco', sectorId: 'setor-a', overrides: [{ permission: 'process.catalog.manage', effect: 'grant' }],
      previousOverrides: [{ permission: 'work.assign', effect: 'deny' }],
    });
    expect(connection.commit).toHaveBeenCalled();
  });
});
