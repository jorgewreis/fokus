import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import {
  HierarchyRuleBreaksItemsError, HierarchyRuleInvalidError, HierarchyRuleNotFoundError, HierarchyRuleService, registerHierarchyRuleRoutes, type LawHierarchyRule,
} from '../src/hierarchy-rules.js';
import { buildRouteTestApp, syntheticAuthorization, syntheticSession } from './helpers/route-app.js';

const rule: LawHierarchyRule = {
  id: 'rule-1', parentTypeCode: 'expedition', parentTypeName: 'Expediente', childTypeCode: 'task', childTypeName: 'Tarefa',
  relationshipCode: 'contains', minChildren: 1, maxChildren: null,
};
const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;

describe('rotas das regras de hierarquia', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });

  function build(permissions: Parameters<typeof syntheticAuthorization>[0]) {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerHierarchyRuleRoutes(app, pool);
    return app;
  }

  it('lista as regras só com work.read', async () => {
    const list = vi.spyOn(HierarchyRuleService.prototype, 'list').mockResolvedValue([rule]);
    build(['work.catalog.manage']);
    expect((await app.inject('/workspaces/space/hierarchy-rules')).statusCode).toBe(403);
    await app.close();
    build(['work.read']);
    const response = await app.inject('/workspaces/space/hierarchy-rules');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([rule]);
    expect(list).toHaveBeenCalledWith(syntheticSession, 'space');
  });

  it('altera a regra só com work.catalog.manage e responde 204', async () => {
    const update = vi.spyOn(HierarchyRuleService.prototype, 'update').mockResolvedValue();
    build(['work.read']);
    expect((await app.inject({ method: 'PATCH', url: '/workspaces/space/hierarchy-rules/rule-1', payload: { minChildren: 2 } })).statusCode).toBe(403);
    expect(update).not.toHaveBeenCalled();
    await app.close();
    build(['work.catalog.manage']);
    const response = await app.inject({ method: 'PATCH', url: '/workspaces/space/hierarchy-rules/rule-1', payload: { minChildren: 2 } });
    expect(response.statusCode).toBe(204);
    expect(update).toHaveBeenCalledWith(syntheticSession, 'space', 'rule-1', { minChildren: 2 });
  });

  it('traduz os erros de domínio nos códigos de sempre', async () => {
    build(['work.catalog.manage']);
    const patch = () => app.inject({ method: 'PATCH', url: '/workspaces/space/hierarchy-rules/rule-1', payload: { maxChildren: null } });
    const cases: Array<[Error, number, string]> = [
      [new HierarchyRuleNotFoundError(), 404, 'hierarchy_rule_not_found'],
      [new HierarchyRuleInvalidError(), 422, 'invalid_hierarchy_rule'],
      [new HierarchyRuleBreaksItemsError(), 409, 'hierarchy_rule_breaks_existing_items'],
    ];
    for (const [error, status, code] of cases) {
      vi.spyOn(HierarchyRuleService.prototype, 'update').mockRejectedValueOnce(error);
      const response = await patch();
      expect(response.statusCode).toBe(status);
      expect(response.json()).toEqual({ error: code });
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });
});
