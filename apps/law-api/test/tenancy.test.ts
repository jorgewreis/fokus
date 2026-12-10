import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { LawSession } from '@fokus/auth';
import { createCpfIdentityHash } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import {
  buildTenantScopedReadQuery,
  defineTenantTable,
  MysqlTenantContextResolver,
  MysqlTenantScopedRepository,
  type TenantSqlExecutor,
} from '../src/tenancy.js';

const table = defineTenantTable('law_synthetic_cases');
const now = Date.now();
const session: LawSession = {
  issuer: 'https://fokuscloud.example',
  subject: 'synthetic-user-a',
  cpfHash: 'a'.repeat(64),
  issuedAt: now,
  authenticatedAt: now - 2_000,
  mfaVerifiedAt: now - 1_000,
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a' },
};

const syntheticRows = [
  { id: 'case-a1', organization_id: 'synthetic-org-a', unit_id: 'synthetic-unit-a', title: 'A' },
  { id: 'case-b1', organization_id: 'synthetic-org-a', unit_id: 'synthetic-unit-b', title: 'B' },
  { id: 'case-other-org', organization_id: 'synthetic-org-b', unit_id: 'synthetic-unit-a', title: 'C' },
];

describe('Law tenant-scoped repository', () => {
  it('selects scope only from one active server-side identity assignment', async () => {
    const queries: string[] = [];
    const identityHash = createCpfIdentityHash('52998224725', 'test-secret-that-is-at-least-thirty-two-bytes');
    let assignments = [{ organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a', cpfHash: identityHash }];
    const pool = {
      async execute(sql: string) {
        queries.push(sql);
        return [assignments, []];
      },
    } as unknown as Pool;
    const resolver = new MysqlTenantContextResolver(pool, 'test-secret-that-is-at-least-thirty-two-bytes');

    assert.deepEqual(await resolver.resolve('https://fokuscloud.example', 'synthetic-user-a', '52998224725'), {
      organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a',
    });
    assignments = [
      { organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-a', cpfHash: identityHash },
      { organizationId: 'synthetic-org-a', unitId: 'synthetic-unit-b', cpfHash: identityHash },
    ];
    assert.equal(await resolver.resolve('https://fokuscloud.example', 'synthetic-user-a', '52998224725'), null);
    assert.match(queries[0]!, /a\.issuer = \? AND a\.subject = \? AND a\.status = 'active'/);
    assert.match(queries[0]!, /o\.status = 'active'/);
    assert.match(queries[0]!, /u\.status = 'active'/);
    assert.match(queries[0]!, /LIMIT 50/);
  });

  it('requires both organization and unit in each read predicate', async () => {
    const sql: string[] = [];
    const executor: TenantSqlExecutor = {
      async select(query, values) {
        sql.push(query);
        if (query.includes('WHERE id = ?')) {
          return syntheticRows.filter((row) => row.id === values[0]
            && row.organization_id === values[1] && row.unit_id === values[2]);
        }
        return syntheticRows.filter((row) => row.organization_id === values[0] && row.unit_id === values[1]);
      },
      async execute() {},
    };
    const repository = new MysqlTenantScopedRepository(executor);

    assert.match(buildTenantScopedReadQuery(table), /organization_id = \? AND unit_id = \?/);
    assert.deepEqual(await repository.list(session, table), [syntheticRows[0]]);
    assert.equal(await repository.findById(session, table, 'case-b1'), null);
    assert.equal(await repository.findById(session, table, 'case-other-org'), null);
    assert.equal(sql.length, 3);
    for (const query of sql) {
      assert.match(query, /organization_id = \?/);
      assert.match(query, /unit_id = \?/);
    }
  });

  it('binds inserts and updates to the server session and blocks tenant-key reassignment', async () => {
    const calls: Array<{ sql: string; values: readonly unknown[] }> = [];
    const repository = new MysqlTenantScopedRepository({
      async select() { return []; },
      async execute(sql, values) { calls.push({ sql, values }); },
    });

    await repository.insert(session, table, 'case-new', { title: 'Synthetic' });
    await repository.updateById(session, table, 'case-a1', { title: 'Updated' });
    assert.deepEqual(calls[0]!.values, ['case-new', session.tenant.organizationId, session.tenant.unitId, 'Synthetic']);
    assert.match(calls[1]!.sql, /WHERE id = \? AND organization_id = \? AND unit_id = \?$/);
    assert.deepEqual(calls[1]!.values, ['Updated', 'case-a1', session.tenant.organizationId, session.tenant.unitId]);

    await assert.rejects(repository.insert(session, table, 'case-spoof', {
      title: 'Synthetic', unit_id: 'synthetic-unit-b',
    }), /Tenant keys are assigned/);
    await assert.rejects(repository.updateById(session, table, 'case-a1', {
      unitId: 'synthetic-unit-b',
    }), /cannot change row or tenant identifiers/);
  });

  it('accepts only fixed Law table identifiers', () => {
    assert.throws(() => defineTenantTable('law_cases; DROP TABLE law_sessions'), /fixed law_\*/);
    assert.throws(() => defineTenantTable('cases'), /fixed law_\*/);
  });
});
