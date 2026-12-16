import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { LAW_CORE_API_PREFIXES, LAW_MODULE_MANIFEST, type LawModuleManifestEntry } from '@fokus/contracts';
import { ModuleAccessService, decideModule, moduleForPath, registerModuleGate } from '../src/module-access.js';

/**
 * Manifesto único de módulos (REI-837): toda rota da API pertence a um módulo do manifesto ou ao núcleo declarado, e um
 * módulo novo registrado só no manifesto já é bloqueado pela API quando o plano não o inclui.
 */
const sourceDir = join(__dirname, '..', 'src');
const routePattern = /app\.(get|post|put|patch|delete)(?:<[^>]*>)?\('([^']+)'/g;
const routes = readdirSync(sourceDir).filter((file) => file.endsWith('.ts'))
  .flatMap((file) => [...readFileSync(join(sourceDir, file), 'utf8').matchAll(routePattern)].map((match) => ({ file, method: match[1].toUpperCase(), path: match[2] })));

describe('manifesto de módulos na API (REI-837)', () => {
  it('cada rota é de um módulo do manifesto ou de um prefixo do núcleo', () => {
    expect(routes.length).toBeGreaterThan(50);
    const orphan = routes.filter(({ path }) => !moduleForPath(path) && !LAW_CORE_API_PREFIXES.includes(path.split('/').filter(Boolean)[0] ?? ''))
      .map(({ file, method, path }) => `${file}: ${method} ${path}`);
    expect(orphan).toEqual([]);
  });

  it('não sobra prefixo de núcleo nem de módulo sem rota', () => {
    const firsts = new Set(routes.map(({ path }) => path.split('/').filter(Boolean)[0]));
    expect(LAW_CORE_API_PREFIXES.filter((prefix) => !firsts.has(prefix))).toEqual([]);
    expect(LAW_MODULE_MANIFEST.flatMap((entry) => entry.apiPrefixes).filter((prefix) => !firsts.has(prefix))).toEqual([]);
  });

  it('mantém o mapa de rotas de antes do manifesto', () => {
    expect(moduleForPath('/processes/1/people')).toBe('pessoas');
    expect(moduleForPath('/processes/1')).toBe('processos');
    expect(moduleForPath('/workspaces/w/sectors')).toBe('processos');
    expect(moduleForPath('/workspaces/w/members')).toBeNull();
    expect(moduleForPath('/workspaces/w/work-items')).toBe('expedicoes');
    expect(moduleForPath('/workspaces/w')).toBeNull();
    expect(moduleForPath('/work-items/x?q=1')).toBe('expedicoes');
    expect(moduleForPath('/unit/summary')).toBeNull();
  });

  it('um módulo fictício só no manifesto é bloqueado na API sem o plano', async () => {
    const ficticio: LawModuleManifestEntry<string> = {
      key: 'ficticio', name: 'Gestão Fictícia', shortName: 'Fictício', mark: 'F', webBase: '/ficticio', readPermission: 'work.read',
      planCodes: ['ficticio'], requires: [], apiPrefixes: ['ficticio'], apiNested: [],
    };
    const manifest = [...LAW_MODULE_MANIFEST, ficticio] as readonly LawModuleManifestEntry<string>[];
    const plan = { status: 'active', modules: [{ code: 'processos', status: 'active' }] };
    expect(moduleForPath('/ficticio/itens', manifest)).toBe('ficticio');
    expect(decideModule(plan, 'ficticio', manifest)).toEqual({ allowed: false, module: 'ficticio', reason: 'not_in_plan' });
    expect(decideModule({ ...plan, modules: [...plan.modules, { code: 'ficticio', status: 'active' }] }, 'ficticio', manifest)).toEqual({ allowed: true });

    const pool = { execute: async (sql: string) => (sql.includes('law_unit_subscription_modules')
      ? [plan.modules, []] : [[{ status: 'active' }], []]) };
    const app = Fastify();
    app.addHook('onRequest', async (request) => {
      (request as unknown as { lawSession: unknown }).lawSession = { tenant: { organizationId: 'org', unitId: 'unit' } };
    });
    registerModuleGate(app, new ModuleAccessService(pool as never), manifest);
    app.get('/ficticio/itens', async () => ({ ok: true }));
    app.get('/processes/x', async () => ({ ok: true }));
    await app.ready();
    const blocked = await app.inject({ method: 'GET', url: '/ficticio/itens' });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({ error: 'module_not_in_plan', module: 'ficticio', reason: 'not_in_plan' });
    expect((await app.inject({ method: 'GET', url: '/processes/x' })).statusCode).toBe(200);
    await app.close();
  });
});
