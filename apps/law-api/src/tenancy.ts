import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { ExecuteValues } from 'mysql2';
import { isLawSession, type LawSession, type TenantContext } from '@fokus/auth';

export interface TenantContextResolver {
  resolve(issuer: string, subject: string): Promise<TenantContext | null>;
}

export class TenantContextUnavailableError extends Error {
  constructor() {
    super('No unique active unit is assigned to this identity.');
    this.name = 'TenantContextUnavailableError';
  }
}

type TenantAssignmentRow = RowDataPacket & {
  organizationId: string;
  unitId: string;
};

/** Resolves context only from server-managed assignments, never request data or OIDC claims. */
export class MysqlTenantContextResolver implements TenantContextResolver {
  constructor(private readonly pool: Pool) {}

  async resolve(issuer: string, subject: string): Promise<TenantContext | null> {
    const [rows] = await this.pool.execute<TenantAssignmentRow[]>(`
      SELECT a.organization_id AS organizationId, a.unit_id AS unitId
      FROM law_user_unit_assignments AS a
      INNER JOIN law_organizations AS o
        ON o.organization_id = a.organization_id AND o.status = 'active'
      INNER JOIN law_units AS u
        ON u.organization_id = a.organization_id AND u.unit_id = a.unit_id AND u.status = 'active'
      WHERE a.issuer = ? AND a.subject = ? AND a.status = 'active'
      ORDER BY a.organization_id, a.unit_id
      LIMIT 2
    `, [issuer, subject]);

    // Until an explicit unit switcher is implemented, reject identities with no
    // assignment or more than one active unit instead of choosing implicitly.
    if (rows.length !== 1) return null;
    const row = rows[0]!;
    return { organizationId: row.organizationId, unitId: row.unitId };
  }
}

export type LawUserProfile = { displayName: string | null; unitName: string | null };

export interface LawProfileStore {
  saveDisplayName(issuer: string, subject: string, tenant: TenantContext, displayName: string): Promise<void>;
  read(session: LawSession): Promise<LawUserProfile>;
}

/** Presentation data of the signed-in user, kept per server-managed unit assignment. */
export class MysqlLawProfileStore implements LawProfileStore {
  constructor(private readonly pool: Pool) {}

  async saveDisplayName(issuer: string, subject: string, tenant: TenantContext, displayName: string): Promise<void> {
    await this.pool.execute(`UPDATE law_user_unit_assignments SET display_name = ?
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
    [displayName, issuer, subject, tenant.organizationId, tenant.unitId]);
  }

  async read(session: LawSession): Promise<LawUserProfile> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & LawUserProfile>>(`
      SELECT a.display_name AS displayName, u.display_name AS unitName
      FROM law_user_unit_assignments AS a
      INNER JOIN law_units AS u ON u.organization_id = a.organization_id AND u.unit_id = a.unit_id
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?
      LIMIT 1
    `, [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId]);
    return { displayName: rows[0]?.displayName ?? null, unitName: rows[0]?.unitName ?? null };
  }
}

declare const tenantTableBrand: unique symbol;
export type TenantTable = string & { readonly [tenantTableBrand]: true };

/** Table identifiers are application constants and are restricted to Law tables. */
export function defineTenantTable(name: string): TenantTable {
  if (!/^law_[a-z][a-z0-9_]{0,60}$/.test(name)) {
    throw new Error('Tenant table must be a fixed law_* SQL identifier.');
  }
  return name as TenantTable;
}

export interface TenantSqlExecutor {
  select<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values: readonly unknown[],
  ): Promise<readonly T[]>;
  execute(sql: string, values: readonly unknown[]): Promise<void>;
}

export function buildTenantScopedReadQuery(table: TenantTable): string {
  return `SELECT * FROM \`${table}\` WHERE id = ? AND organization_id = ? AND unit_id = ? LIMIT 1`;
}

function sqlColumn(column: string): string {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(column)) throw new Error('Tenant-scoped SQL column is invalid.');
  return `\`${column}\``;
}

/**
 * All record lookups go through this repository so both tenant keys are always
 * bound from the validated server session. Missing/cross-unit IDs are identical.
 */
export class MysqlTenantScopedRepository {
  constructor(private readonly executor: TenantSqlExecutor) {}

  async findById<T extends Record<string, unknown> = Record<string, unknown>>(
    session: LawSession,
    table: TenantTable,
    id: string,
  ): Promise<T | null> {
    if (!isLawSession(session)) throw new Error('A validated Law session is required for tenant-scoped queries.');
    const rows = await this.executor.select<T>(buildTenantScopedReadQuery(table), [
      id,
      session.tenant.organizationId,
      session.tenant.unitId,
    ]);
    return rows[0] ?? null;
  }

  async list<T extends Record<string, unknown> = Record<string, unknown>>(
    session: LawSession,
    table: TenantTable,
    limit = 100,
    offset = 0,
  ): Promise<readonly T[]> {
    if (!isLawSession(session)) throw new Error('A validated Law session is required for tenant-scoped queries.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) {
      throw new Error('Tenant-scoped pagination is invalid.');
    }
    return this.executor.select<T>(
      `SELECT * FROM \`${table}\` WHERE organization_id = ? AND unit_id = ? ORDER BY id LIMIT ? OFFSET ?`,
      [session.tenant.organizationId, session.tenant.unitId, limit, offset],
    );
  }

  async insert(
    session: LawSession,
    table: TenantTable,
    id: string,
    values: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    if (!isLawSession(session)) throw new Error('A validated Law session is required for tenant-scoped writes.');
    if ('organization_id' in values || 'unit_id' in values || 'organizationId' in values || 'unitId' in values) {
      throw new Error('Tenant keys are assigned from the validated server session.');
    }
    const entries = Object.entries(values);
    if (!id || entries.length === 0 || entries.some(([column]) => column === 'id')) {
      throw new Error('Tenant-scoped inserts require a server-assigned id and non-tenant fields.');
    }
    const columns = ['id', 'organization_id', 'unit_id', ...entries.map(([column]) => column)];
    const sql = `INSERT INTO \`${table}\` (${columns.map(sqlColumn).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
    await this.executor.execute(sql, [id, session.tenant.organizationId, session.tenant.unitId, ...entries.map(([, value]) => value)]);
  }

  async updateById(
    session: LawSession,
    table: TenantTable,
    id: string,
    changes: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    if (!isLawSession(session)) throw new Error('A validated Law session is required for tenant-scoped writes.');
    if ('organization_id' in changes || 'unit_id' in changes || 'organizationId' in changes || 'unitId' in changes || 'id' in changes) {
      throw new Error('Tenant-scoped updates cannot change row or tenant identifiers.');
    }
    const entries = Object.entries(changes);
    if (entries.length === 0) throw new Error('Tenant-scoped updates require at least one field.');
    const assignments = entries.map(([column]) => `${sqlColumn(column)} = ?`).join(', ');
    await this.executor.execute(
      `UPDATE \`${table}\` SET ${assignments} WHERE id = ? AND organization_id = ? AND unit_id = ?`,
      [...entries.map(([, value]) => value), id, session.tenant.organizationId, session.tenant.unitId],
    );
  }
}

export function createMysqlTenantScopedRepository(pool: Pool): MysqlTenantScopedRepository {
  return new MysqlTenantScopedRepository({
    async select<T extends Record<string, unknown>>(sql: string, values: readonly unknown[]): Promise<readonly T[]> {
      const [rows] = await pool.execute<RowDataPacket[]>(sql, [...values] as ExecuteValues[]);
      return rows as T[];
    },
    async execute(sql: string, values: readonly unknown[]): Promise<void> {
      await pool.execute(sql, [...values] as ExecuteValues[]);
    },
  });
}
