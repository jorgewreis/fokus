import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { ExecuteValues } from 'mysql2';
import { createCpfIdentityHash, isLawSession, type LawSession, type TenantContext } from '@fokus/auth';
import { safeTimeZone } from './unit-time-zone.js';
import { recordAudit } from './audit-log.js';
import { rememberAccountEmail } from './notice-contact.js';

/** Unidade ativa a que a identidade está lotada, com os nomes para a tela de escolha. */
export type LawUnitOption = TenantContext & { unitName: string; organizationName: string; roleCode: string };

export interface TenantContextResolver {
  resolve(issuer: string, subject: string, cpf: string): Promise<TenantContext | null>;
  /** Todas as unidades ativas da identidade; com mais de uma, a pessoa escolhe depois do login. */
  listUnits?(issuer: string, subject: string, cpf: string): Promise<LawUnitOption[]>;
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
  cpfHash: string | null;
  unitName: string;
  organizationName: string;
  roleCode: string;
};

/** Resolves unit scope from server-managed assignments; the signed CPF claim only binds identity. */
export class MysqlTenantContextResolver implements TenantContextResolver {
  constructor(private readonly pool: Pool, private readonly cpfIdentitySecret: string) {}

  async resolve(issuer: string, subject: string, cpf: string): Promise<TenantContext | null> {
    // Sem escolha explícita, só há contexto quando a identidade tem exatamente uma unidade ativa.
    const units = await this.listUnits(issuer, subject, cpf);
    if (units.length !== 1) return null;
    return { organizationId: units[0]!.organizationId, unitId: units[0]!.unitId };
  }

  async listUnits(issuer: string, subject: string, cpf: string): Promise<LawUnitOption[]> {
    const cpfHash = createCpfIdentityHash(cpf, this.cpfIdentitySecret);
    const [rows] = await this.pool.execute<TenantAssignmentRow[]>(`
      SELECT a.organization_id AS organizationId, a.unit_id AS unitId, i.cpf_hash AS cpfHash,
        u.display_name AS unitName, o.display_name AS organizationName, r.role_code AS roleCode
      FROM law_user_unit_assignments AS a
      INNER JOIN law_user_unit_roles AS r
        ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
      LEFT JOIN law_user_identity_links AS i ON i.issuer = a.issuer AND i.subject = a.subject
      INNER JOIN law_organizations AS o
        ON o.organization_id = a.organization_id AND o.status = 'active'
      INNER JOIN law_units AS u
        ON u.organization_id = a.organization_id AND u.unit_id = a.unit_id AND u.status = 'active'
      WHERE a.issuer = ? AND a.subject = ? AND a.status = 'active'
        AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
      ORDER BY o.display_name, u.display_name, a.organization_id, a.unit_id
      LIMIT 50
    `, [issuer, subject, Date.now()]);

    if (!rows.length) return [];
    const first = rows[0]!;
    // O vínculo do CPF é da identidade, não da unidade: confere uma vez para todas as lotações.
    if (first.cpfHash !== null && first.cpfHash !== cpfHash) return [];
    if (first.cpfHash === null && !await this.linkPreauthorizedAccount(issuer, subject, first, cpfHash, cpf.slice(-4))) return [];
    return rows.map((row) => ({
      organizationId: row.organizationId, unitId: row.unitId,
      unitName: row.unitName, organizationName: row.organizationName, roleCode: row.roleCode,
    }));
  }

  private async linkPreauthorizedAccount(issuer: string, subject: string, tenant: TenantContext,
    cpfHash: string, cpfLastFour: string): Promise<boolean> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.execute<Array<RowDataPacket & { cpfHash: string }>>(
        'SELECT cpf_hash AS cpfHash FROM law_user_identity_links WHERE issuer = ? AND subject = ? FOR UPDATE',
        [issuer, subject]);
      if (existing.length) {
        await connection.rollback();
        return existing[0]!.cpfHash === cpfHash;
      }
      const [membership] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments AS a
        JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
          AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id AND r.status = 'active'
        WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ? AND a.status = 'active'
        LIMIT 1 FOR UPDATE`, [issuer, subject, tenant.organizationId, tenant.unitId]);
      if (!membership.length) {
        await connection.rollback();
        return false;
      }
      await connection.execute(`INSERT INTO law_user_identity_links
        (issuer, subject, cpf_hash, cpf_last_four, organization_id, unit_id, linked_by_issuer, linked_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [issuer, subject, cpfHash, cpfLastFour, tenant.organizationId, tenant.unitId, issuer, subject]);
      await recordAudit(connection, { organizationId: tenant.organizationId, unitId: tenant.unitId, issuer: issuer, subject: subject }, { action: 'authorization.member.identity.linked', resourceType: 'law_user_identity_link', resourceId: subject, data: { source: 'signed_oidc_cpf_claim', preauthorizedMembership: true } });
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') {
        const [existing] = await this.pool.execute<Array<RowDataPacket & { cpfHash: string }>>(
          'SELECT cpf_hash AS cpfHash FROM law_user_identity_links WHERE issuer = ? AND subject = ?', [issuer, subject]);
        return existing[0]?.cpfHash === cpfHash;
      }
      throw error;
    } finally {
      connection.release();
    }
  }
}

export type LawUserProfile = {
  displayName: string | null; unitName: string | null; userIdentifier: string;
  /** Fuso da unidade (REI-830), já validado: a interface corta os dias com ele. */
  unitTimeZone?: string;
};

export interface LawProfileStore {
  saveDisplayName(issuer: string, subject: string, tenant: TenantContext, displayName: string): Promise<void>;
  /** E-mail do cadastro, para os avisos. */
  saveAccountEmail?(issuer: string, subject: string, tenant: TenantContext, email: string): Promise<void>;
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

  async saveAccountEmail(issuer: string, subject: string, tenant: TenantContext, email: string): Promise<void> {
    await rememberAccountEmail(this.pool, { issuer, subject, tenant }, email);
  }

  async read(session: LawSession): Promise<LawUserProfile> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & LawUserProfile>>(`
      SELECT a.display_name AS displayName, u.display_name AS unitName, u.time_zone AS unitTimeZone, i.cpf_last_four AS cpfLastFour
      FROM law_user_unit_assignments AS a
      INNER JOIN law_units AS u ON u.organization_id = a.organization_id AND u.unit_id = a.unit_id
      INNER JOIN law_user_identity_links AS i ON i.issuer = a.issuer AND i.subject = a.subject
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?
      LIMIT 1
    `, [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId]);
    const lastFour = rows[0]?.cpfLastFour ?? '';
    return { displayName: rows[0]?.displayName ?? null, unitName: rows[0]?.unitName ?? null,
      userIdentifier: `CPF •••• ${lastFour}`, unitTimeZone: safeTimeZone(rows[0]?.unitTimeZone) };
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
