import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { LAW_MATTER_ROLES, LAW_PROCESS_PERSON_ROLE_LABELS, type LawProcessPerson } from '@fokus/contracts';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import type { ModuleAccessService } from '../src/module-access.js';
import {
  ProcessDefendantUnderageError, ProcessPeopleService, ProcessPersonLinkNotFoundError, ProcessPersonNotFoundError, registerProcessPeopleRoutes,
} from '../src/process-people.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cnj = '0000001-02.2026.8.05.0001';
const person: LawProcessPerson = {
  personId: 'person-1', fullName: 'Maria da Silva', nature: 'natural', role: 'victim', hasTaxId: true, provisionalId: null,
  createdAt: '2026-12-01T12:00:00.000Z',
};

describe('rotas de pessoas do processo', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); await app?.close(); });

  function build(permissions: AuthorizationSnapshot['permissions'], allowed = true) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    const modules = { decide: vi.fn().mockResolvedValue({ allowed, module: 'pessoas.reus' }) } as unknown as ModuleAccessService;
    // Medida protetiva: a classe do processo e a cadeia dela na tabela do CNJ dão nome às partes.
    const execute = vi.fn(async (sql: string) => [sql.includes('law_cnj_table_items') ? [{ code: 1268 }, { code: 308 }, { code: 268 }] : [{ processId: 'proc-1', classCode: 1268 }], []]);
    registerProcessPeopleRoutes(app, { query: vi.fn(), execute } as unknown as Pool, async () => ({ id: 'proc-1' }), (value) => value === cnj, modules);
  }

  it('exige as duas permissões de leitura e recusa com 403 quem tem só uma', async () => {
    build(['process.read']);
    expect((await app.inject(`/processes/${cnj}/people`)).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/processes/${cnj}/people`, payload: { personId: 'person-1', role: 'victim' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/processes/${cnj}/people/person-1` })).json()).toEqual({ error: 'permission_denied' });
  });

  it('lista, vincula e desvincula pessoas do processo', async () => {
    vi.spyOn(ProcessPeopleService.prototype, 'list').mockResolvedValue({ people: [person], formerDefendants: [] });
    vi.spyOn(ProcessPeopleService.prototype, 'link').mockResolvedValue(person);
    vi.spyOn(ProcessPeopleService.prototype, 'unlink').mockResolvedValue();
    build(['process.read', 'process.create', 'person.read']);
    const listed = await app.inject(`/processes/${cnj}/people`);
    expect(listed.statusCode).toBe(200);
    expect(listed.headers['cache-control']).toBe('no-store');
    expect(listed.json()).toEqual({ people: [person], formerDefendants: [], defendantsEnabled: true, roles: LAW_MATTER_ROLES.criminal,
      roleLabels: { ...LAW_PROCESS_PERSON_ROLE_LABELS, defendant: 'Requerido', victim: 'Requerente' } });
    expect((await app.inject('/processes/123/people')).json()).toEqual({ error: 'invalid_cnj' });
    const linked = await app.inject({ method: 'POST', url: `/processes/${cnj}/people`, payload: { personId: 'person-1', role: 'victim' } });
    expect(linked.statusCode).toBe(201);
    expect(linked.json()).toEqual(person);
    expect((await app.inject({ method: 'DELETE', url: `/processes/${cnj}/people/person-1` })).statusCode).toBe(204);
  });

  it('traduz os erros do serviço e recusa o papel de réu sem o adicional', async () => {
    vi.spyOn(ProcessPeopleService.prototype, 'link').mockRejectedValueOnce(new ProcessPersonNotFoundError())
      .mockRejectedValueOnce(new ProcessDefendantUnderageError());
    vi.spyOn(ProcessPeopleService.prototype, 'changeRole').mockRejectedValue(new ProcessPersonLinkNotFoundError());
    vi.stubEnv('LAW_REUS_ADDON_REQUIRED', '1');
    build(['process.create', 'person.read'], false);
    const missing = await app.inject({ method: 'POST', url: `/processes/${cnj}/people`, payload: { personId: 'nope', role: 'victim' } });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'person_not_found' });
    const underage = await app.inject({ method: 'POST', url: `/processes/${cnj}/people`, payload: { personId: 'person-1', role: 'prosecutor' } });
    expect(underage.statusCode).toBe(422);
    expect(underage.json()).toEqual({ error: 'defendant_underage' });
    const role = await app.inject({ method: 'PATCH', url: `/processes/${cnj}/people/person-1`, payload: { role: 'victim' } });
    expect(role.statusCode).toBe(404);
    expect(role.json()).toEqual({ error: 'link_not_found' });
    const defendant = await app.inject({ method: 'POST', url: `/processes/${cnj}/people`, payload: { personId: 'person-1', role: 'defendant' } });
    expect(defendant.statusCode).toBe(403);
    expect(defendant.json()).toEqual({ error: 'module_not_in_plan', module: 'pessoas.reus' });
  });
});
