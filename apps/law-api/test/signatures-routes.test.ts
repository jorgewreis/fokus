import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot, LawRole } from '../src/authorization.js';
import { expeditionErrors } from '../src/expedition-routes.js';
import { registerDomainErrors } from '../src/http-errors.js';
import { registerSignatureRoutes, SignatureService, SignatureWorkspaceNotFoundError, SignerNotFoundError } from '../src/signatures.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const settings = { signerSubject: 'juiza', systemName: 'PJe' };
const actor = expect.objectContaining({ subject: 'synthetic-server' });

describe('rotas de assinatura', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  function build(permissions: AuthorizationSnapshot['permissions'], role: LawRole = 'server') {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions, { role, roles: [role] }) });
    // Como em produção: a tabela das expedições (SignerNotFoundError → 409) convive com a sobrescrita destas rotas.
    registerDomainErrors(app, expeditionErrors);
    registerSignatureRoutes(app, {} as Pool);
  }

  it('lista pendências e configuração com work.read; grava só com work.catalog.manage', async () => {
    const pending = vi.spyOn(SignatureService.prototype, 'pending').mockResolvedValue([]);
    const readSettings = vi.spyOn(SignatureService.prototype, 'readSettings').mockResolvedValue({ ...settings, signers: [] });
    const save = vi.spyOn(SignatureService.prototype, 'saveSettings').mockResolvedValue(undefined);
    build([]);
    expect((await app.inject('/workspaces/space/signatures')).statusCode).toBe(403);
    expect((await app.inject('/workspaces/space/signature-settings')).statusCode).toBe(403);
    await app.close();
    build(['work.read'], 'judge');
    const list = await app.inject('/workspaces/space/signatures');
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([]);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(pending).toHaveBeenCalledWith(actor, 'judge', 'space', false);
    expect((await app.inject('/workspaces/space/signature-settings')).json()).toEqual({ ...settings, signers: [] });
    expect(readSettings).toHaveBeenCalledOnce();
    expect((await app.inject({ method: 'PUT', url: '/workspaces/space/signature-settings', payload: settings })).statusCode).toBe(403);
    expect(save).not.toHaveBeenCalled();
    await app.close();
    build(['work.catalog.manage']);
    expect((await app.inject({ method: 'PUT', url: '/workspaces/space/signature-settings', payload: settings })).statusCode).toBe(204);
    expect(save).toHaveBeenCalledWith(actor, 'space', settings);
  });

  it('dá os atos de toda a unidade só à chefia, na lista e na contagem (REI-896)', async () => {
    const pending = vi.spyOn(SignatureService.prototype, 'pending').mockResolvedValue([]);
    const count = vi.spyOn(SignatureService.prototype, 'countPending').mockResolvedValue({ total: 4, scope: 'unit' });
    build([], 'lead');
    expect((await app.inject('/workspaces/all/signatures/count')).statusCode).toBe(403);
    for (const [role, everyone] of [['lead', true], ['server', false], ['judge', false], ['administrator', false]] as const) {
      await app.close();
      build(['work.read'], role);
      expect((await app.inject('/workspaces/all/signatures?all=true')).statusCode).toBe(200);
      expect(pending).toHaveBeenLastCalledWith(actor, role, 'all', everyone);
      expect((await app.inject('/workspaces/all/signatures/count')).json()).toEqual({ total: 4, scope: 'unit' });
      expect(count).toHaveBeenLastCalledWith(actor, role, 'all', everyone);
      await app.inject('/workspaces/all/signatures');
      expect(pending).toHaveBeenLastCalledWith(actor, role, 'all', false);
    }
  });

  it('traduz espaço ausente e assinante inexistente (422 aqui, não o 409 das expedições)', async () => {
    vi.spyOn(SignatureService.prototype, 'pending').mockRejectedValue(new SignatureWorkspaceNotFoundError());
    vi.spyOn(SignatureService.prototype, 'saveSettings').mockRejectedValue(new SignerNotFoundError());
    build(['work.read', 'work.catalog.manage']);
    const missing = await app.inject('/workspaces/space/signatures');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'workspace_not_found' });
    const invalid = await app.inject({ method: 'PUT', url: '/workspaces/space/signature-settings', payload: settings });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toEqual({ error: 'invalid_signer' });
  });
});
