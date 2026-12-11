import Fastify from 'fastify';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { ModuleAccessService, decideModule, moduleForPath, registerModuleGate, type PlanSnapshot } from '../src/module-access.js';

const active = (...codes: string[]): PlanSnapshot => ({ status: 'active', modules: codes.map((code) => ({ code, status: 'active' })) });

describe('chaves de habilitação por módulo (REI-703)', () => {
  it('libera tudo quando o Cloud não enviou a assinatura ou ela está fora da situação normal', () => {
    for (const plan of [null, { status: 'expired', modules: [] }, { status: 'active', modules: [] }] as PlanSnapshot[]) {
      expect(decideModule(plan, 'processos')).toEqual({ allowed: true });
      expect(decideModule(plan, 'pessoas.reus')).toEqual({ allowed: true });
    }
  });

  it('Expedições exige Processos e aceita o módulo de tarefas do catálogo', () => {
    expect(decideModule(active('processos', 'expedicoes'), 'expedicoes')).toEqual({ allowed: true });
    expect(decideModule(active('processos', 'tarefas'), 'expedicoes')).toEqual({ allowed: true });
    expect(decideModule(active('expedicoes', 'tarefas'), 'expedicoes')).toEqual({ allowed: false, module: 'processos', reason: 'not_in_plan' });
    expect(decideModule(active('processos', 'contatos'), 'expedicoes')).toEqual({ allowed: false, module: 'expedicoes', reason: 'not_in_plan' });
  });

  it('Réus é adicional de Pessoas: sem Pessoas ou sem o adicional na assinatura, fica fechado', () => {
    expect(decideModule(active('processos', 'contatos', 'pessoas.reus'), 'pessoas.reus')).toEqual({ allowed: true });
    expect(decideModule(active('processos', 'contatos'), 'pessoas.reus')).toEqual({ allowed: false, module: 'pessoas.reus', reason: 'not_in_plan' });
    expect(decideModule(active('processos', 'pessoas.reus'), 'pessoas.reus')).toEqual({ allowed: false, module: 'pessoas', reason: 'not_in_plan' });
  });

  it('distingue módulo suspenso ou vencido de módulo que o plano nunca teve', () => {
    const plan: PlanSnapshot = { status: 'active', modules: [{ code: 'processos', status: 'suspended' }, { code: 'contatos', status: 'active' }] };
    expect(decideModule(plan, 'processos')).toEqual({ allowed: false, module: 'processos', reason: 'inactive' });
    expect(decideModule(plan, 'pessoas')).toEqual({ allowed: true });
  });

  it.each([
    ['/processes', 'processos'], ['/processes/0000001-59.2026.8.05.0001/defendants', 'processos'], ['/process-sectors', 'processos'], ['/sector-move-acts', 'processos'],
    ['/workspaces/s1/sectors', 'processos'], ['/workspaces/s1/sectors/x', 'processos'],
    ['/people', 'pessoas'], ['/people/summary', 'pessoas'],
    ['/work-items/w/assignment', 'expedicoes'], ['/ordering-weights', 'expedicoes'], ['/workspaces/s1/expeditions', 'expedicoes'], ['/workspaces/s1/tasks', 'expedicoes'],
    ['/workspaces', null], ['/workspaces/s1/members', null], ['/unit/summary', null], ['/authorization/members', null], ['/agenda/holidays', null], ['/me/view-preferences/home', null], ['/home/settings', null],
  ])('o caminho %s pertence a %s', (path, expected) => {
    expect(moduleForPath(path)).toBe(expected);
  });

  it('recusa com module_not_in_plan a rota do módulo fora do plano e deixa passar as demais', async () => {
    const rows: Record<string, unknown[]> = {
      'law_unit_subscription ': [{ status: 'active' }],
      'law_unit_subscription_modules': [{ code: 'contatos', status: 'active' }],
    };
    const pool = { execute: async (sql: string) => [sql.includes('law_unit_subscription_modules') ? rows.law_unit_subscription_modules : rows['law_unit_subscription ']] } as unknown as Pool;
    const app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { (request as unknown as { lawSession: unknown }).lawSession = { tenant: { organizationId: 'o', unitId: 'u' } }; });
    registerModuleGate(app, new ModuleAccessService(pool));
    for (const path of ['/processes', '/people', '/unit/summary']) app.get(path, async () => ({ ok: true }));
    const blocked = await app.inject({ url: '/processes?q=1' });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({ error: 'module_not_in_plan', module: 'processos', reason: 'not_in_plan' });
    expect((await app.inject({ url: '/people' })).statusCode).toBe(200);
    expect((await app.inject({ url: '/unit/summary' })).statusCode).toBe(200);
    await app.close();
  });
});
