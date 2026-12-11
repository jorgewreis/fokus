import Fastify, { type FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthorizationService, AuthorizationSnapshot } from '../src/authorization.js';
import { UNIT_POLICIES, registerUnitPolicyRoutes } from '../src/unit-policies.js';

const session = { issuer: 'https://dev.fokuscloud.com.br', subject: 'chefe', tenant: { organizationId: 'tjba', unitId: '1vcrime-ilheus' } } as LawSession;

function fakePool(stored: Record<string, boolean> = {}) {
  const writes: Array<{ sql: string; params: unknown[] }> = [];
  const execute = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM law_unit_policies') && sql.includes('policy_code = ?')) {
      const code = String(params[2]);
      return [code in stored ? [{ policyCode: code, enabled: stored[code] ? 1 : 0 }] : [], []];
    }
    if (sql.includes('FROM law_unit_policies')) return [Object.entries(stored).map(([policyCode, enabled]) => ({ policyCode, enabled: enabled ? 1 : 0 })), []];
    if (sql.trimStart().startsWith('SELECT')) return [[{ 1: 1 }], []];
    writes.push({ sql, params });
    if (sql.includes('INTO law_unit_policies')) stored[String(params[2])] = Boolean(params[3]);
    return [{ affectedRows: 1 }, []];
  };
  const pool = { execute, getConnection: async () => ({ execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }) } as unknown as Pool;
  return { pool, writes };
}

describe('políticas da unidade', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());
  async function build(permissions: AuthorizationSnapshot['permissions'], db = fakePool(), moduleEnabled = true) {
    app = Fastify();
    app.decorateRequest('lawSession', null);
    app.addHook('onRequest', async (request) => { request.lawSession = session; });
    app.decorate('authorizationService', { resolve: async () => ({ role: 'lead', moduleEnabled, permissions, policies: {}, substitute: false }) } as unknown as AuthorizationService);
    registerUnitPolicyRoutes(app, db.pool);
    await app.ready();
    return db;
  }

  it('usa os nomes decididos e os valores padrão quando a unidade nada gravou', async () => {
    await build(['work.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/policies' });
    expect(response.statusCode).toBe(200);
    expect(response.json().canManage).toBe(false);
    expect(response.json().policies.map((item: { name: string; enabled: boolean }) => [item.name, item.enabled])).toEqual([
      ['Permitir trocar o responsável da tarefa', true], ['Exigir confirmação ao trocar o responsável', false], ['Substituto pode distribuir tarefas', true],
    ]);
    expect(UNIT_POLICIES.map((item) => item.code)).toEqual(['assignment_changes_enabled', 'assignments_require_confirmation', 'substitute_assignment_enabled']);
  });
  it('recusa a consulta quando a unidade não tem o módulo', async () => {
    await build(['work.read'], fakePool(), false);
    expect((await app.inject({ method: 'GET', url: '/unit/policies' })).statusCode).toBe(403);
  });
  it('altera a política só com unit.policies.manage e audita o valor anterior', async () => {
    const db = await build(['unit.policies.manage']);
    const response = await app.inject({ method: 'PUT', url: '/unit/policies/assignments_require_confirmation', payload: { enabled: true } });
    expect(response.statusCode).toBe(200);
    expect(response.json().policies.find((item: { code: string }) => item.code === 'assignments_require_confirmation').enabled).toBe(true);
    const audit = db.writes.find((write) => write.sql.includes('INTO law_audit_events'));
    expect(audit?.params).toContain('unit.policy.changed');
    expect(JSON.parse(String(audit?.params.at(-1)))).toMatchObject({ policy: 'assignments_require_confirmation', previous: false, enabled: true });
  });
  it('não audita quando o valor não muda', async () => {
    const db = await build(['unit.policies.manage'], fakePool({ assignment_changes_enabled: true }));
    expect((await app.inject({ method: 'PUT', url: '/unit/policies/assignment_changes_enabled', payload: { enabled: true } })).statusCode).toBe(200);
    expect(db.writes.some((write) => write.sql.includes('INTO law_audit_events'))).toBe(false);
  });
  it('recusa quem não gerencia, política desconhecida e valor que não é booleano', async () => {
    await build(['profiles.read']);
    expect((await app.inject({ method: 'PUT', url: '/unit/policies/assignment_changes_enabled', payload: { enabled: false } })).statusCode).toBe(403);
    await app.close();
    const db = await build(['unit.policies.manage']);
    expect((await app.inject({ method: 'PUT', url: '/unit/policies/inexistente', payload: { enabled: false } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/unit/policies/assignment_changes_enabled', payload: { enabled: 'sim' } })).statusCode).toBe(422);
    expect(db.writes).toEqual([]);
  });
});
