import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { createCpfIdentityHash, isValidCpf } from '@fokus/auth';
import { lawSystemSummarySchema, type LawSystemSummary } from '@fokus/contracts';
import { lockOrganizationUnit } from './production-policy-lock.js';

export const LAW_ROLES = ['administrator', 'judge', 'lead', 'server'] as const;
export type LawRole = typeof LAW_ROLES[number];
export const LAW_PERMISSIONS = [
  'work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment',
  'work.catalog.manage', 'process.read', 'process.create', 'person.read', 'person.manage',
  'profiles.read', 'profiles.manage', 'unit.policies.manage', 'substitutes.manage', 'process.inclusions.manage', 'audit.read',
  'agenda.manage', 'absences.manage', 'subscription.read', 'members.invite', 'process.catalog.manage', 'person.delete',
] as const;
export type LawPermission = typeof LAW_PERMISSIONS[number];
export const LAW_MODULE = 'fokus_law';
export type LawRoleProfile = {
  profileCode: string;
  displayName: string;
  baseRole: LawRole;
  custom: boolean;
  permissions: readonly LawPermission[];
};
/** Substituição de chefia (REI-674). `state` é derivado das datas e do status gravado, nunca digitado. */
export type LawUnitSubstitute = {
  leadSubject: string;
  leadName: string | null;
  substituteSubject: string;
  substituteName: string | null;
  validFrom: string;
  validUntil: string | null;
  state: 'scheduled' | 'active' | 'ended' | 'revoked';
};

export type LawUnitMember = {
  subject: string;
  userIdentifier: string;
  cpfLinked: boolean;
  displayName: string | null;
  role: LawRole;
  profileCode: string;
  profileName: string;
  /** Todos os perfis da pessoa na unidade; permissões são a união deles. */
  profiles: Array<{ profileCode: string; profileName: string; role: LawRole }>;
  status: 'active' | 'suspended';
  updatedAt: string;
};

const rolePermissions: Record<LawRole, readonly LawPermission[]> = {
  administrator: LAW_PERMISSIONS.filter((permission) => permission !== 'process.inclusions.manage' && permission !== 'absences.manage' && permission !== 'person.delete'),
  judge: ['work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment', 'work.catalog.manage',
    'process.read', 'process.create', 'person.read', 'person.manage', 'process.inclusions.manage', 'profiles.read', 'substitutes.manage', 'audit.read',
    'agenda.manage', 'absences.manage', 'process.catalog.manage', 'person.delete'],
  lead: ['work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment', 'work.catalog.manage',
    'process.read', 'process.create', 'person.read', 'person.manage', 'process.inclusions.manage', 'profiles.read', 'substitutes.manage', 'audit.read',
    'agenda.manage', 'absences.manage', 'members.invite', 'process.catalog.manage', 'person.delete'],
  server: ['work.read', 'work.create', 'work.update', 'process.read', 'process.create', 'person.read', 'person.manage'],
};
const roleDisplayNames: Record<LawRole, string> = {
  administrator: 'Administrador', judge: 'Magistrada', lead: 'Chefia', server: 'Servidor',
};

export type ProcessAccess = {
  confidentialityLevel: number;
  hasActiveInclusion?: number | boolean;
  hasTimeLimitedInclusion?: number | boolean;
};

/** The magistrate and the lead answer for the whole unit, so they read every grade of secrecy. */
const readsEveryGrade = (role: LawRole): boolean => role === 'judge' || role === 'lead';

export function canReadProcess(process: ProcessAccess, session: LawSession, role: LawRole): boolean {
  if (readsEveryGrade(role) || process.confidentialityLevel === 0) return true;
  if (process.confidentialityLevel === 1) return role === 'server';
  // Inclusion for grades 2–5 is explicit, process-wide, and independent of profile.
  if (!process.hasActiveInclusion) return false;
  return role !== 'administrator' || Boolean(process.hasTimeLimitedInclusion);
}

export async function canReadProcessInScope(database: Pool | PoolConnection, process: ProcessAccess & { processId?: string },
  session: LawSession, role: LawRole): Promise<boolean> {
  if (readsEveryGrade(role) || process.confidentialityLevel < 2) return canReadProcess(process, session, role);
  if (!process.processId) return false;
  const [inclusions] = await database.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_inclusions
    WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND included_issuer = ? AND included_subject = ?
      AND revoked_at IS NULL AND valid_from <= CURRENT_TIMESTAMP(3) AND (valid_until IS NULL OR valid_until > CURRENT_TIMESTAMP(3))
      AND (? <> 'administrator' OR valid_until IS NOT NULL)
    LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, process.processId, session.issuer, session.subject, role]);
  return canReadProcess({ ...process, hasActiveInclusion: inclusions.length > 0,
    hasTimeLimitedInclusion: role === 'administrator' && inclusions.length > 0 }, session, role);
}

/**
 * SQL counterpart of canReadProcess, for queries that must filter before counting or paginating.
 * The alias is an application constant naming the law_processes table.
 */
export function processVisibilitySql(alias: string, session: LawSession, role: LawRole): { sql: string; values: string[] } {
  if (!/^[a-z]{1,20}$/.test(alias)) throw new Error('Process visibility alias is invalid.');
  return {
    sql: `(? IN ('judge', 'lead') OR ${alias}.confidentiality_level = 0 OR (${alias}.confidentiality_level = 1 AND ? = 'server')
      OR (${alias}.confidentiality_level >= 2 AND EXISTS (SELECT 1 FROM law_process_inclusions i
        WHERE i.organization_id = ${alias}.organization_id AND i.unit_id = ${alias}.unit_id AND i.process_id = ${alias}.process_id
          AND i.included_issuer = ? AND i.included_subject = ? AND i.revoked_at IS NULL
          AND i.valid_from <= CURRENT_TIMESTAMP(3) AND (i.valid_until IS NULL OR i.valid_until > CURRENT_TIMESTAMP(3))
          AND (? <> 'administrator' OR i.valid_until IS NOT NULL))))`,
    values: [role, role, session.issuer, session.subject, role],
  };
}

export type AuthorizationSnapshot = {
  /** Papel de leitura: o de maior precedência entre os perfis. */
  role: LawRole;
  /** Todos os papéis dos perfis da pessoa na unidade. */
  roles: readonly LawRole[];
  profileCode?: string;
  profileCodes?: readonly string[];
  profileName?: string;
  /** Só presente para quem tem mais de um perfil na unidade: os perfis que a pessoa pode escolher para atuar. */
  availableProfiles?: ReadonlyArray<{ profileCode: string; profileName: string | null; role: LawRole }>;
  /** Perfil em uso quando a pessoa escolheu atuar com apenas um; nulo quando atua com todos (permissões em união). */
  activeProfileCode?: string | null;
  moduleEnabled: boolean;
  permissions: readonly LawPermission[];
  policies: Readonly<Record<string, boolean>>;
  substitute: boolean;
};

export function hasLawPermission(snapshot: AuthorizationSnapshot, permission: LawPermission): boolean {
  return snapshot.moduleEnabled && snapshot.permissions.includes(permission);
}

/** Precedência para o papel de leitura: quem lê toda a unidade vence, depois os demais. */
export const ROLE_PRECEDENCE: readonly LawRole[] = ['judge', 'lead', 'server', 'administrator'];

export function primaryRole(roles: readonly LawRole[]): LawRole {
  return ROLE_PRECEDENCE.find((role) => roles.includes(role)) ?? roles[0]!;
}

export type ResolvedProfile = {
  profileCode: string;
  role: LawRole;
  roleOverrides?: readonly { permission: LawPermission; effect: 'grant' | 'deny' }[];
};

export function resolveLawAuthorization(input: {
  profiles?: readonly ResolvedProfile[];
  /** Forma de um único perfil, mantida para quem lê apenas um papel. */
  role?: LawRole | null;
  roleOverrides?: readonly { permission: LawPermission; effect: 'grant' | 'deny' }[];
  entitlementActive: boolean;
  overrides: readonly { permission: LawPermission; effect: 'grant' | 'deny' }[];
  policies: Readonly<Record<string, boolean>>;
  substitute: boolean;
}): AuthorizationSnapshot | null {
  const profiles: readonly ResolvedProfile[] = input.profiles
    ?? (input.role ? [{ profileCode: input.role, role: input.role, roleOverrides: input.roleOverrides }] : []);
  if (!profiles.length) return null;
  const roles = [...new Set(profiles.map((profile) => profile.role))];
  // Permissões efetivas são a união dos perfis; cada perfil aplica os próprios ajustes antes da união.
  const permissions = new Set<LawPermission>();
  for (const profile of profiles) {
    const own = new Set<LawPermission>(rolePermissions[profile.role]);
    for (const override of profile.roleOverrides ?? []) {
      if (override.effect === 'grant') own.add(override.permission);
      else own.delete(override.permission);
    }
    for (const permission of own) permissions.add(permission);
  }
  for (const override of input.overrides) {
    if (override.effect === 'grant') permissions.add(override.permission);
    else permissions.delete(override.permission);
  }
  if (input.substitute) {
    for (const permission of ['work.assign', 'work.confirm_assignment'] as const) {
      if (!input.overrides.some((override) => override.permission === permission && override.effect === 'deny')) permissions.add(permission);
    }
  }
  // Capacidades de alto impacto ficam presas aos perfis que as devem ter, mesmo com ajustes na união.
  if (!roles.some((role) => ['judge', 'lead'].includes(role))) {
    permissions.delete('process.inclusions.manage');
    // O motivo de um afastamento é dado sensível: só a magistrada e a chefia o gerenciam (REI-715).
    permissions.delete('absences.manage');
  }
  // Convidar e cadastrar pessoas (REI-727) é da chefia e do administrador; o magistrado e o servidor não herdam.
  if (!roles.some((role) => ['administrator', 'lead'].includes(role))) permissions.delete('members.invite');
  if (!roles.includes('administrator')) {
    permissions.delete('profiles.manage');
    permissions.delete('unit.policies.manage');
    // A assinatura da unidade (plano, validade, módulos) é consulta só do administrador (REI-721).
    permissions.delete('subscription.read');
  } else {
    permissions.add('profiles.manage');
  }
  const role = primaryRole(roles);
  return {
    role,
    roles,
    profileCode: profiles.find((profile) => profile.role === role)?.profileCode ?? profiles[0]!.profileCode,
    profileCodes: profiles.map((profile) => profile.profileCode),
    moduleEnabled: input.entitlementActive,
    permissions: [...permissions],
    policies: input.policies,
    substitute: input.substitute,
  };
}

type AuthorizationRow = RowDataPacket & {
  role: LawRole; profileCode: string | null; profileName: string | null; profileBaseRole: LawRole | null;
  profileStatus: 'active' | 'inactive' | null; moduleEnabled: number;
};
type OverrideRow = RowDataPacket & { permission: LawPermission; effect: 'grant' | 'deny' };
type PolicyRow = RowDataPacket & { policyCode: string; enabled: number };
type RoleProfileOverrideRow = OverrideRow;
type ProcessInclusionRow = RowDataPacket & {
  includedSubject: string; validFrom: Date | string; validUntil: Date | string | null;
  grantedBySubject: string; revokedAt: Date | string | null;
};

export class SubstituteNotFoundError extends Error {}

export class AuthorizationService {
  constructor(private readonly pool: Pool, private readonly cpfIdentitySecret: string) {}

  private async withAudit<T>(
    session: LawSession,
    actionCode: string,
    resourceType: string,
    resourceId: string,
    eventData: Record<string, unknown>,
    operation: (connection: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await operation(connection);
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        actionCode, resourceType, resourceId, JSON.stringify(eventData),
      ]);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * ADR-0003: a sessão de suporte recebe um conjunto fixo e mínimo de permissões na unidade escolhida.
   * Nunca herda papel nem permissão de unidade, e deixa de valer se a unidade ou a organização forem desativadas.
   */
  private async resolveSupport(session: LawSession, database: Pool | PoolConnection): Promise<AuthorizationSnapshot | null> {
    const [units] = await database.execute<RowDataPacket[]>(`SELECT 1 FROM law_units AS u
      JOIN law_organizations AS o ON o.organization_id = u.organization_id AND o.status = 'active'
      WHERE u.organization_id = ? AND u.unit_id = ? AND u.status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId]);
    if (!units.length) return null;
    return {
      role: 'administrator', roles: ['administrator'], profileCode: 'platform_support', profileCodes: ['platform_support'],
      profileName: 'Suporte da plataforma',
      moduleEnabled: true, permissions: ['work.read', 'work.catalog.manage', 'process.catalog.manage'], policies: {}, substitute: false,
    };
  }

  /** An explicit connection keeps reads in the caller's transaction; writers must share its locks. */
  async resolve(session: LawSession, database: Pool | PoolConnection = this.pool): Promise<AuthorizationSnapshot | null> {
    if (session.support) return this.resolveSupport(session, database);
    const scope = [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId] as const;
    const [roles] = await database.execute<AuthorizationRow[]>(`
      SELECT r.role_code AS role, COALESCE(r.profile_code, r.role_code) AS profileCode,
        p.display_name AS profileName, p.base_role AS profileBaseRole, p.status AS profileStatus,
        EXISTS (
          SELECT 1 FROM law_module_entitlements e
          WHERE e.organization_id = r.organization_id AND e.module_code = ?
            AND e.status = 'active' AND (e.valid_until IS NULL OR e.valid_until > CURRENT_TIMESTAMP(3))
        ) AS moduleEnabled
      FROM law_user_unit_roles r
      LEFT JOIN law_unit_role_profiles p ON p.organization_id = r.organization_id
        AND p.unit_id = r.unit_id AND p.profile_code = COALESCE(r.profile_code, r.role_code)
      WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active'
      LIMIT 1
    `, [LAW_MODULE, ...scope]);
    const membership = roles[0];
    if (!membership || !LAW_ROLES.includes(membership.role)) return null;
    const [profileRows] = await database.execute<Array<RowDataPacket & { profileKey: string; roleCode: LawRole }>>(`
      SELECT profile_key AS profileKey, role_code AS roleCode FROM law_user_unit_role_profiles
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [...scope]);
    // Linhas antigas sem perfis filhos valem pelo perfil principal da lotação.
    const declared = profileRows.length
      ? profileRows.map((row) => ({ profileCode: row.profileKey, role: row.roleCode }))
      : [{ profileCode: membership.profileCode ?? membership.role, role: membership.role }];
    const profileCodes = declared.map((profile) => profile.profileCode);
    const profileMeta = new Map<string, { baseRole: LawRole | null; status: string | null; profileName: string | null }>();
    if (profileCodes.length) {
      const placeholders = profileCodes.map(() => '?').join(', ');
      const [meta] = await database.execute<Array<RowDataPacket & { profileCode: string; baseRole: LawRole; status: string; displayName: string }>>(`
        SELECT profile_code AS profileCode, base_role AS baseRole, status, display_name AS displayName FROM law_unit_role_profiles
        WHERE organization_id = ? AND unit_id = ? AND profile_code IN (${placeholders})`,
      [session.tenant.organizationId, session.tenant.unitId, ...profileCodes]);
      for (const row of meta) profileMeta.set(row.profileCode, { baseRole: row.baseRole, status: row.status, profileName: row.displayName });
    }
    const usable = declared.filter((profile) => {
      const meta = profileMeta.get(profile.profileCode);
      if (!meta) return LAW_ROLES.includes(profile.profileCode as LawRole) && profile.profileCode === profile.role;
      return meta.status === 'active' && meta.baseRole === profile.role;
    });
    if (!usable.length) return null;
    // Perfil em uso (REI-672): quem tem vários perfis pode atuar com apenas um; sem escolha valem todos, em união.
    let selected = usable;
    let activeProfileCode: string | null = null;
    if (usable.length > 1) {
      const [activeRows] = await database.execute<Array<RowDataPacket & { profileKey: string }>>(`
        SELECT profile_key AS profileKey FROM law_user_active_profile
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [...scope]);
      const chosen = usable.find((profile) => profile.profileCode === activeRows[0]?.profileKey);
      if (chosen) {
        selected = [chosen];
        activeProfileCode = chosen.profileCode;
      }
    }
    const [[overrides], [roleOverrides], [policyRows], [substitutes]] = await Promise.all([
      database.execute<OverrideRow[]>(`SELECT permission_code AS permission, effect FROM law_user_permission_overrides
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [...scope]),
      database.execute<Array<RoleProfileOverrideRow & { profileCode: string }>>(`SELECT profile_code AS profileCode, permission_code AS permission, effect
        FROM law_unit_role_profile_permission_overrides WHERE organization_id = ? AND unit_id = ?`,
      [session.tenant.organizationId, session.tenant.unitId]),
      database.execute<PolicyRow[]>(`SELECT policy_code AS policyCode, enabled FROM law_unit_policies
        WHERE organization_id = ? AND unit_id = ?`, [session.tenant.organizationId, session.tenant.unitId]),
      database.execute<RowDataPacket[]>(`SELECT 1 FROM law_unit_substitutes WHERE organization_id = ? AND unit_id = ?
        AND substitute_issuer = ? AND substitute_subject = ? AND status = 'active'
        AND valid_from <= CURRENT_TIMESTAMP(3) AND (valid_until IS NULL OR valid_until > CURRENT_TIMESTAMP(3)) LIMIT 1`,
      [session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject]),
    ]);
    const validOverrides = overrides.filter((item) => LAW_PERMISSIONS.includes(item.permission));
    const policies = {
      assignment_changes_enabled: true,
      assignments_require_confirmation: false,
      substitute_assignment_enabled: true,
      ...Object.fromEntries(policyRows.map((row) => [row.policyCode, Boolean(row.enabled)])),
    };
    const snapshot = resolveLawAuthorization({
      profiles: selected.map((profile) => ({
        profileCode: profile.profileCode,
        role: profile.role,
        roleOverrides: roleOverrides
          .filter((item) => item.profileCode === profile.profileCode && LAW_PERMISSIONS.includes(item.permission)),
      })),
      entitlementActive: Boolean(membership.moduleEnabled),
      overrides: validOverrides,
      policies,
      substitute: substitutes.length > 0,
    });
    if (!snapshot) return null;
    return {
      ...snapshot,
      profileName: profileMeta.get(snapshot.profileCode ?? '')?.profileName ?? undefined,
      ...(usable.length > 1 ? {
        availableProfiles: usable.map((profile) => ({
          profileCode: profile.profileCode, role: profile.role, profileName: profileMeta.get(profile.profileCode)?.profileName ?? null,
        })),
        activeProfileCode,
      } : {}),
    };
  }

  /**
   * Escolhe com qual perfil a própria pessoa atua (REI-672). `null` volta a atuar com todos os perfis. Só vale para os perfis
   * que a pessoa já tem na unidade; a troca fica na auditoria e vale já na próxima requisição.
   */
  async setActiveProfile(session: LawSession, profileCode: string | null): Promise<AuthorizationSnapshot> {
    if (session.support) throw new ActiveProfileUnavailableError();
    const current = await this.resolve(session);
    const available = current?.availableProfiles ?? [];
    if (!current || (profileCode !== null && !available.some((profile) => profile.profileCode === profileCode))) {
      throw new ActiveProfileUnavailableError();
    }
    const scope = [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId] as const;
    await this.withAudit(session, 'authorization.active_profile.changed', 'user_profile', session.subject,
      { from: current.activeProfileCode ?? null, to: profileCode }, async (connection) => {
        if (profileCode === null) {
          await connection.execute(`DELETE FROM law_user_active_profile
            WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [...scope]);
        } else {
          await connection.execute(`INSERT INTO law_user_active_profile (issuer, subject, organization_id, unit_id, profile_key)
            VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE profile_key = VALUES(profile_key)`, [...scope, profileCode]);
        }
      });
    const updated = await this.resolve(session);
    if (!updated) throw new ActiveProfileUnavailableError();
    return updated;
  }

  async listRoleProfiles(session: LawSession): Promise<LawRoleProfile[]> {
    const actor = await this.resolve(session);
    if (!actor || !hasLawPermission(actor, 'profiles.read')) throw new AuthorizationDeniedError();
    const [[rows], [overrides]] = await Promise.all([
      this.pool.execute<Array<RowDataPacket & { profileCode: string; displayName: string; baseRole: LawRole; status: string }>>(
        `SELECT profile_code AS profileCode, display_name AS displayName, base_role AS baseRole, status
         FROM law_unit_role_profiles WHERE organization_id = ? AND unit_id = ? AND status = 'active'`,
        [session.tenant.organizationId, session.tenant.unitId]),
      this.pool.execute<Array<OverrideRow & { profileCode: string }>>(
        `SELECT profile_code AS profileCode, permission_code AS permission, effect
         FROM law_unit_role_profile_permission_overrides WHERE organization_id = ? AND unit_id = ?`,
        [session.tenant.organizationId, session.tenant.unitId]),
    ]);
    const profilesByCode = new Map(rows.map((row) => [row.profileCode, row]));
    const overridesByCode = new Map<string, OverrideRow[]>();
    for (const override of overrides) {
      const list = overridesByCode.get(override.profileCode) ?? [];
      list.push(override);
      overridesByCode.set(override.profileCode, list);
    }
    const codes = new Set<string>([...LAW_ROLES, ...rows.map((row) => row.profileCode)]);
    return [...codes].map((profileCode) => {
      const row = profilesByCode.get(profileCode);
      const baseRole = row?.baseRole ?? (LAW_ROLES.includes(profileCode as LawRole) ? profileCode as LawRole : 'server');
      const snapshot = resolveLawAuthorization({
        profiles: [{ profileCode, role: baseRole, roleOverrides: overridesByCode.get(profileCode) ?? [] }],
        entitlementActive: true, overrides: [], policies: {}, substitute: false,
      })!;
      return {
        profileCode,
        displayName: row?.displayName ?? roleDisplayNames[baseRole],
        baseRole,
        custom: !LAW_ROLES.includes(profileCode as LawRole),
        permissions: snapshot.permissions,
      };
    }).sort((left, right) => Number(left.custom) - Number(right.custom) || left.displayName.localeCompare(right.displayName, 'pt-BR'));
  }

  /**
   * Números da Gestão do Sistema para o Painel geral. Cada grupo só é calculado para quem tem a permissão que o protege
   * (usuários e perfis: profiles.read; alterações de acesso: audit.read), e os demais voltam nulos.
   */
  async summary(session: LawSession, now: Date = new Date()): Promise<LawSystemSummary> {
    const actor = await this.resolve(session);
    const canProfiles = Boolean(actor && hasLawPermission(actor, 'profiles.read'));
    const canAudit = Boolean(actor && hasLawPermission(actor, 'audit.read'));
    if (!canProfiles && !canAudit) throw new AuthorizationDeniedError();
    const scope = [session.tenant.organizationId, session.tenant.unitId];
    const members = canProfiles ? this.pool.execute<Array<RowDataPacket & { active: number | string | null; suspended: number | string | null; withoutCpf: number | string | null }>>(
      `SELECT SUM(r.status = 'active') AS active, SUM(r.status = 'suspended') AS suspended,
          SUM(r.status = 'active' AND i.cpf_last_four IS NULL) AS withoutCpf
        FROM law_user_unit_assignments AS a
        JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
          AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
        LEFT JOIN law_user_identity_links AS i ON i.issuer = a.issuer AND i.subject = a.subject
        WHERE a.organization_id = ? AND a.unit_id = ? AND a.status = 'active'`, scope) : null;
    const customProfiles = canProfiles ? this.pool.execute<Array<RowDataPacket & { total: number | string }>>(
      `SELECT COUNT(*) AS total FROM law_unit_role_profiles WHERE organization_id = ? AND unit_id = ? AND status = 'active'
        AND profile_code NOT IN (${LAW_ROLES.map(() => '?').join(', ')})`, [...scope, ...LAW_ROLES]) : null;
    const changes = canAudit ? this.pool.execute<Array<RowDataPacket & { total: number | string }>>(
      `SELECT COUNT(*) AS total FROM law_audit_events WHERE organization_id = ? AND unit_id = ?
        AND action_code LIKE 'authorization.%' AND occurred_at >= ?`,
      [...scope, new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)]) : null;
    const [memberRows, profileRows, changeRows] = await Promise.all([members, customProfiles, changes]);
    const count = (value: number | string | null | undefined) => Number(value ?? 0);
    const member = memberRows?.[0][0];
    return {
      members: member ? count(member.active) : null,
      suspended: member ? count(member.suspended) : null,
      withoutCpf: member ? count(member.withoutCpf) : null,
      profiles: profileRows ? LAW_ROLES.length + count(profileRows[0][0]?.total) : null,
      accessChanges: changeRows ? count(changeRows[0][0]?.total) : null,
      generatedAt: now.toISOString(),
    };
  }

  async listUnitMembers(session: LawSession): Promise<LawUnitMember[]> {
    const actor = await this.resolve(session);
    if (!actor || !hasLawPermission(actor, 'profiles.read')) throw new AuthorizationDeniedError();
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      subject: string; displayName: string | null; role: LawRole; profileCode: string | null;
      profileName: string | null; status: 'active' | 'suspended'; updatedAt: Date | string; cpfLastFour: string | null;
    }>>(`SELECT a.subject, a.display_name AS displayName, r.role_code AS role, r.profile_code AS profileCode,
        p.display_name AS profileName, r.status, r.updated_at AS updatedAt, i.cpf_last_four AS cpfLastFour
      FROM law_user_unit_assignments AS a
      JOIN law_user_unit_roles AS r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
      LEFT JOIN law_unit_role_profiles AS p ON p.organization_id = r.organization_id AND p.unit_id = r.unit_id
        AND p.profile_code = COALESCE(r.profile_code, r.role_code)
      LEFT JOIN law_user_identity_links AS i ON i.issuer = a.issuer AND i.subject = a.subject
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.status = 'active'
      ORDER BY a.display_name IS NULL, a.display_name, a.subject`,
    [session.tenant.organizationId, session.tenant.unitId]);
    const [profileRows] = await this.pool.execute<Array<RowDataPacket & { subject: string; profileCode: string; role: LawRole; profileName: string | null }>>(`
      SELECT p.subject, p.profile_key AS profileCode, p.role_code AS role, lp.display_name AS profileName
      FROM law_user_unit_role_profiles AS p
      JOIN law_user_unit_assignments AS a ON a.issuer = p.issuer AND a.subject = p.subject
        AND a.organization_id = p.organization_id AND a.unit_id = p.unit_id AND a.status = 'active'
      LEFT JOIN law_unit_role_profiles AS lp ON lp.organization_id = p.organization_id AND lp.unit_id = p.unit_id
        AND lp.profile_code = p.profile_key
      WHERE p.organization_id = ? AND p.unit_id = ?
      ORDER BY p.subject, p.profile_key`, [session.tenant.organizationId, session.tenant.unitId]);
    const profilesBySubject = new Map<string, Array<{ profileCode: string; profileName: string; role: LawRole }>>();
    for (const row of profileRows) {
      const list = profilesBySubject.get(row.subject) ?? [];
      list.push({ profileCode: row.profileCode, role: row.role,
        profileName: row.profileName ?? roleDisplayNames[row.role] });
      profilesBySubject.set(row.subject, list);
    }
    return rows.filter((row) => LAW_ROLES.includes(row.role)).map((row) => ({
      subject: row.subject,
      profiles: profilesBySubject.get(row.subject) ?? [{ profileCode: row.profileCode ?? row.role, role: row.role,
        profileName: row.profileName ?? roleDisplayNames[row.role] }],
      userIdentifier: row.cpfLastFour ? `CPF •••• ${row.cpfLastFour}` : 'CPF não vinculado',
      cpfLinked: row.cpfLastFour !== null && row.cpfLastFour !== '',
      displayName: row.displayName,
      role: row.role,
      profileCode: row.profileCode ?? row.role,
      profileName: row.profileName ?? roleDisplayNames[row.role],
      status: row.status,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date(row.updatedAt).toISOString(),
    }));
  }

  async linkMemberCpf(session: LawSession, subject: string, inputCpf: string): Promise<void> {
    await this.requireProfileManager(session);
    if (!/^\d{11}$|^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(inputCpf)) throw new InvalidMemberCpfError();
    const cpf = inputCpf.replace(/\D/g, '');
    if (!isValidCpf(cpf)) throw new InvalidMemberCpfError();
    const cpfHash = createCpfIdentityHash(cpf, this.cpfIdentitySecret);
    try {
      await this.withAudit(session, 'authorization.member.identity.linked', 'law_user_identity_link', subject,
        { source: 'administrator' }, async (connection) => {
          const [members] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments a
            JOIN law_user_unit_roles r ON r.issuer = a.issuer AND r.subject = a.subject
              AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
            WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?
              AND a.status = 'active' AND r.status = 'active' LIMIT 1 FOR UPDATE`,
          [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
          if (!members.length) throw new UnitMemberNotFoundError();
          const [holders] = await connection.execute<RowDataPacket[]>(`SELECT subject FROM law_user_identity_links
            WHERE issuer = ? AND cpf_hash = ? AND subject <> ? LIMIT 1 FOR UPDATE`, [session.issuer, cpfHash, subject]);
          if (holders.length) throw new MemberCpfAlreadyLinkedError();
          await connection.execute('DELETE FROM law_sessions WHERE issuer = ? AND subject = ?', [session.issuer, subject]);
          await connection.execute(`INSERT INTO law_user_identity_links
            (issuer, subject, cpf_hash, cpf_last_four, organization_id, unit_id, linked_by_issuer, linked_by_subject)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE cpf_hash = VALUES(cpf_hash), cpf_last_four = VALUES(cpf_last_four),
              linked_by_issuer = VALUES(linked_by_issuer), linked_by_subject = VALUES(linked_by_subject), linked_at = CURRENT_TIMESTAMP(3)`,
          [session.issuer, subject, cpfHash, cpf.slice(-4), session.tenant.organizationId, session.tenant.unitId,
            session.issuer, session.subject]);
        });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') {
        throw new MemberCpfAlreadyLinkedError();
      }
      throw error;
    }
  }

  async listProfileAudit(session: LawSession): Promise<Array<{
    occurredAt: string; action: string; resourceId: string; actorSubject: string; eventData: Readonly<Record<string, unknown>>;
  }>> {
    const actor = await this.resolve(session);
    if (!actor || !hasLawPermission(actor, 'profiles.read')) throw new AuthorizationDeniedError();
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      occurredAt: Date | string; action: string; resourceId: string; actorSubject: string; eventData: unknown;
    }>>(`SELECT occurred_at AS occurredAt, action_code AS action, resource_id AS resourceId,
        actor_subject AS actorSubject, event_data AS eventData
      FROM law_audit_events WHERE organization_id = ? AND unit_id = ?
        AND (action_code LIKE 'authorization.profile.%' OR action_code LIKE 'authorization.member.%')
      ORDER BY occurred_at DESC LIMIT 20`, [session.tenant.organizationId, session.tenant.unitId,
      ]);
    return rows.map((row) => {
      let eventData: unknown = row.eventData;
      if (typeof eventData === 'string') {
        try { eventData = JSON.parse(eventData); } catch { eventData = {}; }
      }
      return {
        occurredAt: row.occurredAt instanceof Date ? row.occurredAt.toISOString() : new Date(row.occurredAt).toISOString(),
        action: row.action,
        resourceId: row.resourceId,
        actorSubject: row.actorSubject,
        eventData: eventData && typeof eventData === 'object' && !Array.isArray(eventData) ? eventData as Record<string, unknown> : {},
      };
    });
  }

  async createRoleProfile(session: LawSession, input: { displayName: string; baseRole: LawRole; permissions: readonly LawPermission[] }): Promise<string> {
    await this.requireProfileManager(session);
    const displayName = input.displayName.trim();
    if (!displayName || displayName.length > 80 || !LAW_ROLES.includes(input.baseRole)
        || Object.values(roleDisplayNames).some((name) => name.localeCompare(displayName, 'pt-BR', { sensitivity: 'base' }) === 0)
        || !this.validProfilePermissions(input.baseRole, input.permissions)) throw new InvalidRoleProfileError();
    const profileCode = `custom-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    try {
      await this.withAudit(session, 'authorization.profile.created', 'role_profile', profileCode,
        { baseRole: input.baseRole, permissionCount: input.permissions.length, permissions: [...input.permissions].sort() }, async (connection) => {
          await this.requireProfileManagerLocked(session, connection);
          const [duplicate] = await connection.execute<RowDataPacket[]>(`SELECT profile_code FROM law_unit_role_profiles
            WHERE organization_id = ? AND unit_id = ? AND LOWER(display_name) = LOWER(?) LIMIT 1`,
          [session.tenant.organizationId, session.tenant.unitId, displayName]);
          if (duplicate.length) throw new InvalidRoleProfileError();
          await connection.execute(`INSERT INTO law_unit_role_profiles
            (organization_id, unit_id, profile_code, display_name, base_role, created_by_issuer, created_by_subject)
            VALUES (?, ?, ?, ?, ?, ?, ?)`, [session.tenant.organizationId, session.tenant.unitId, profileCode,
            displayName, input.baseRole, session.issuer, session.subject]);
          await this.writeProfilePermissionOverrides(connection, session, profileCode, input.baseRole, input.permissions);
        });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') {
        throw new InvalidRoleProfileError();
      }
      throw error;
    }
    return profileCode;
  }

  async updateRoleProfile(session: LawSession, profileCode: string, permissions: readonly LawPermission[]): Promise<void> {
    await this.requireProfileManager(session);
    const isBuiltIn = LAW_ROLES.includes(profileCode as LawRole);
    const change: Record<string, unknown> = { permissionCount: permissions.length, permissions: [...permissions].sort() };
    await this.withAudit(session, 'authorization.profile.permissions.updated', 'role_profile', profileCode,
      change, async (connection) => {
        await this.requireProfileManagerLocked(session, connection);
        const [rows] = await connection.execute<Array<RowDataPacket & { baseRole: LawRole; displayName: string }>>(
          `SELECT base_role AS baseRole, display_name AS displayName FROM law_unit_role_profiles
           WHERE organization_id = ? AND unit_id = ? AND profile_code = ? AND status = 'active' LIMIT 1 FOR UPDATE`,
          [session.tenant.organizationId, session.tenant.unitId, profileCode]);
        const existing = rows[0];
        if (!existing && !isBuiltIn) throw new RoleProfileNotFoundError();
        const baseRole = existing?.baseRole ?? profileCode as LawRole;
        if (!this.validProfilePermissions(baseRole, permissions)) throw new InvalidRoleProfileError();
        const displayName = existing?.displayName ?? roleDisplayNames[baseRole];
        change.baseRole = baseRole;
        change.previousPermissions = await this.readProfilePermissions(connection, session, profileCode, baseRole);
        await connection.execute(`INSERT INTO law_unit_role_profiles
          (organization_id, unit_id, profile_code, display_name, base_role, created_by_issuer, created_by_subject)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE status = 'active'`, [session.tenant.organizationId, session.tenant.unitId,
          profileCode, displayName, baseRole, session.issuer, session.subject]);
        await this.writeProfilePermissionOverrides(connection, session, profileCode, baseRole, permissions);
      });
  }

  /** Mantém o comportamento anterior: o perfil informado passa a ser o único da pessoa. */
  async assignMemberProfile(session: LawSession, subject: string, profileCode: string): Promise<void> {
    await this.setMemberProfiles(session, subject, [profileCode]);
  }

  /** Substitui o conjunto de perfis da pessoa na unidade. Permissões efetivas são a união deles. */
  async setMemberProfiles(session: LawSession, subject: string, profileCodes: readonly string[]): Promise<void> {
    await this.requireProfileManager(session);
    const codes = [...new Set(profileCodes)];
    if (!codes.length || codes.length !== profileCodes.length || codes.length > 8) throw new InvalidRoleProfileError();
    const change: Record<string, unknown> = { profileCodes: codes };
    await this.withAudit(session, 'authorization.member.profile.changed', 'law_user_unit_role', subject,
      change, async (connection) => {
        await this.requireProfileManagerLocked(session, connection);
        const resolved = new Map<string, LawRole>();
        for (const profileCode of codes) {
          const [profiles] = await connection.execute<Array<RowDataPacket & { baseRole: LawRole }>>(
            `SELECT base_role AS baseRole FROM law_unit_role_profiles WHERE organization_id = ? AND unit_id = ?
             AND profile_code = ? AND status = 'active' LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, profileCode]);
          const baseRole = profiles[0]?.baseRole ?? (LAW_ROLES.includes(profileCode as LawRole) ? profileCode as LawRole : null);
          if (!baseRole) throw new RoleProfileNotFoundError();
          resolved.set(profileCode, baseRole);
        }
        const [members] = await connection.execute<Array<RowDataPacket & { roleCode: LawRole; status: string; profileCode: string | null }>>(
          `SELECT role_code AS roleCode, status, profile_code AS profileCode FROM law_user_unit_roles WHERE issuer = ? AND subject = ?
           AND organization_id = ? AND unit_id = ? LIMIT 1 FOR UPDATE`,
          [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
        if (!members.length) throw new UnitMemberNotFoundError();
        const [current] = await connection.execute<Array<RowDataPacket & { profileKey: string; roleCode: LawRole }>>(
          `SELECT profile_key AS profileKey, role_code AS roleCode FROM law_user_unit_role_profiles
           WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
          [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
        const targetRoles = [...resolved.values()];
        const currentlyAdmin = members[0]!.status === 'active' && current.some((row) => row.roleCode === 'administrator');
        if (currentlyAdmin && !targetRoles.includes('administrator')) {
          const [admins] = await connection.execute<RowDataPacket[]>(`SELECT r.subject FROM law_user_unit_roles AS r
            WHERE r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' AND r.subject <> ? AND EXISTS (
              SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
                AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'administrator')
            LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, subject]);
          if (!admins.length) throw new LastAdministratorError();
        }
        const principal = primaryRole(targetRoles);
        const principalCode = [...resolved.entries()].find(([, role]) => role === principal)![0];
        change.previousProfileCodes = current.map((row) => row.profileKey);
        change.baseRole = principal;
        await connection.execute(`DELETE FROM law_user_unit_role_profiles WHERE issuer = ? AND subject = ?
          AND organization_id = ? AND unit_id = ?`, [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
        for (const [profileCode, role] of resolved) {
          await connection.execute(`INSERT INTO law_user_unit_role_profiles
            (issuer, subject, organization_id, unit_id, profile_key, role_code) VALUES (?, ?, ?, ?, ?, ?)`,
          [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId, profileCode, role]);
        }
        await connection.execute(`UPDATE law_user_unit_roles SET role_code = ?, profile_code = ?
          WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`, [principal,
          principalCode === principal ? null : principalCode, session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
      });
  }

  async setMemberStatus(session: LawSession, subject: string, status: 'active' | 'suspended'): Promise<void> {
    await this.requireProfileManager(session);
    const change: Record<string, unknown> = { status };
    await this.withAudit(session, status === 'active' ? 'authorization.member.activated' : 'authorization.member.suspended',
      'law_user_unit_role', subject, change, async (connection) => {
        await this.requireProfileManagerLocked(session, connection);
        const [members] = await connection.execute<Array<RowDataPacket & { roleCode: LawRole; status: string; isAdmin: number }>>(
          `SELECT r.role_code AS roleCode, r.status, EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p
            WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id
              AND p.unit_id = r.unit_id AND p.role_code = 'administrator') AS isAdmin
           FROM law_user_unit_roles AS r WHERE r.issuer = ? AND r.subject = ?
           AND r.organization_id = ? AND r.unit_id = ? LIMIT 1 FOR UPDATE`,
          [session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
        if (!members.length) throw new UnitMemberNotFoundError();
        if (status === 'suspended' && members[0]!.isAdmin && members[0]!.status === 'active') {
          const [admins] = await connection.execute<RowDataPacket[]>(`SELECT r.subject FROM law_user_unit_roles AS r
            WHERE r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' AND r.subject <> ? AND EXISTS (
              SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
                AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'administrator')
            LIMIT 1 FOR UPDATE`, [session.tenant.organizationId, session.tenant.unitId, subject]);
          if (!admins.length) throw new LastAdministratorError();
        }
        change.previousStatus = members[0]!.status;
        await connection.execute(`UPDATE law_user_unit_roles SET status = ? WHERE issuer = ? AND subject = ?
          AND organization_id = ? AND unit_id = ?`, [status, session.issuer, subject, session.tenant.organizationId, session.tenant.unitId]);
      });
  }

  private async requireProfileManagerLocked(session: LawSession, connection: PoolConnection): Promise<void> {
    if (!await lockOrganizationUnit(connection, session.tenant.organizationId, session.tenant.unitId)) throw new AuthorizationDeniedError();
    const [activeScope] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_organizations o
      JOIN law_units u ON u.organization_id = o.organization_id
      WHERE o.organization_id = ? AND u.unit_id = ? AND o.status = 'active' AND u.status = 'active' LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId]);
    if (activeScope.length !== 1) throw new AuthorizationDeniedError();
    const [members] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_assignments a
      JOIN law_user_unit_roles r ON r.issuer = a.issuer AND r.subject = a.subject
        AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id
      WHERE a.issuer = ? AND a.subject = ? AND a.organization_id = ? AND a.unit_id = ?
        AND a.status = 'active' AND r.status = 'active' LIMIT 1 FOR UPDATE`,
    [session.issuer, session.subject, session.tenant.organizationId, session.tenant.unitId]);
    if (members.length !== 1) throw new AuthorizationDeniedError();
    await this.requireProfileManager(session, connection);
  }

  private async requireProfileManager(session: LawSession, database: Pool | PoolConnection = this.pool): Promise<AuthorizationSnapshot> {
    const snapshot = await this.resolve(session, database);
    if (!snapshot || !snapshot.roles.includes('administrator') || !hasLawPermission(snapshot, 'profiles.manage')) {
      throw new AuthorizationDeniedError();
    }
    return snapshot;
  }

  private validProfilePermissions(baseRole: LawRole, permissions: readonly LawPermission[]): boolean {
    if (!Array.isArray(permissions) || permissions.some((permission) => !LAW_PERMISSIONS.includes(permission))) return false;
    const values = new Set(permissions);
    if (values.size !== permissions.length) return false;
    if (!['judge', 'lead'].includes(baseRole) && (values.has('process.inclusions.manage') || values.has('absences.manage'))) return false;
    if (!['administrator', 'lead'].includes(baseRole) && values.has('members.invite')) return false;
    if (baseRole !== 'administrator' && (values.has('profiles.manage') || values.has('unit.policies.manage') || values.has('subscription.read'))) return false;
    if (baseRole === 'administrator' && !values.has('profiles.manage')) return false;
    return true;
  }

  private async readProfilePermissions(connection: PoolConnection, session: LawSession, profileCode: string,
    baseRole: LawRole): Promise<LawPermission[]> {
    const [rows] = await connection.execute<Array<RowDataPacket & { permission: LawPermission; effect: 'grant' | 'deny' }>>(
      `SELECT permission_code AS permission, effect FROM law_unit_role_profile_permission_overrides
       WHERE organization_id = ? AND unit_id = ? AND profile_code = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, profileCode]);
    const permissions = new Set<LawPermission>(rolePermissions[baseRole]);
    for (const row of rows) {
      if (row.effect === 'grant') permissions.add(row.permission);
      else permissions.delete(row.permission);
    }
    return [...permissions].sort();
  }

  private async writeProfilePermissionOverrides(connection: PoolConnection, session: LawSession, profileCode: string,
    baseRole: LawRole, permissions: readonly LawPermission[]): Promise<void> {
    await connection.execute(`DELETE FROM law_unit_role_profile_permission_overrides
      WHERE organization_id = ? AND unit_id = ? AND profile_code = ?`,
    [session.tenant.organizationId, session.tenant.unitId, profileCode]);
    const enabled = new Set(permissions);
    for (const permission of LAW_PERMISSIONS) {
      const inherited = rolePermissions[baseRole].includes(permission);
      if (enabled.has(permission) === inherited) continue;
      await connection.execute(`INSERT INTO law_unit_role_profile_permission_overrides
        (organization_id, unit_id, profile_code, permission_code, effect) VALUES (?, ?, ?, ?, ?)`,
      [session.tenant.organizationId, session.tenant.unitId, profileCode, permission, enabled.has(permission) ? 'grant' : 'deny']);
    }
  }

  async grantProcessInclusion(session: LawSession, processId: string, includedSubject: string, validUntil: string | null): Promise<void> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'process.inclusions.manage') || !snapshot.roles.some((role) => ['judge', 'lead'].includes(role))) {
      throw new AuthorizationDeniedError();
    }
    if (validUntil !== null && (!Number.isFinite(Date.parse(validUntil)) || Date.parse(validUntil) <= Date.now())) {
      throw new InvalidAssignmentError();
    }
    const [targets] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_roles
      WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 1`,
    [session.issuer, includedSubject, session.tenant.organizationId, session.tenant.unitId]);
    if (targets.length !== 1) throw new InvalidAssignmentError();
    const [administrators] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_user_unit_roles AS r
      WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active' AND EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'administrator') LIMIT 1`,
    [session.issuer, includedSubject, session.tenant.organizationId, session.tenant.unitId]);
    if (administrators.length && !validUntil) throw new InvalidAssignmentError();
    const granted: Record<string, unknown> = { includedIssuer: session.issuer, includedSubject, validUntil };
    await this.withAudit(session, 'process.inclusion.granted', 'process', processId,
      granted, async (connection) => {
        const [processes] = await connection.execute<RowDataPacket[]>(`SELECT process_id FROM law_processes
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND confidentiality_level BETWEEN 2 AND 5 LIMIT 1 FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, processId]);
        if (!processes.length) throw new ProcessInclusionTargetNotFoundError();
        granted.previous = await this.readOpenInclusion(connection, session, processId, includedSubject);
        await connection.execute(`UPDATE law_process_inclusions SET revoked_at = CURRENT_TIMESTAMP(3)
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND included_issuer = ? AND included_subject = ? AND revoked_at IS NULL`,
        [session.tenant.organizationId, session.tenant.unitId, processId, session.issuer, includedSubject]);
        await connection.execute(`INSERT INTO law_process_inclusions
          (inclusion_id, organization_id, unit_id, process_id, included_issuer, included_subject,
           granted_by_issuer, granted_by_subject, valid_until)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [randomUUID(), session.tenant.organizationId, session.tenant.unitId,
          processId, session.issuer, includedSubject, session.issuer, session.subject, validUntil]);
      });
  }

  private async readOpenInclusion(connection: PoolConnection, session: LawSession, processId: string,
    includedSubject: string): Promise<{ validFrom: string; validUntil: string | null; grantedBySubject: string } | null> {
    const [rows] = await connection.execute<ProcessInclusionRow[]>(`SELECT valid_from AS validFrom, valid_until AS validUntil,
      granted_by_subject AS grantedBySubject FROM law_process_inclusions WHERE organization_id = ? AND unit_id = ?
      AND process_id = ? AND included_issuer = ? AND included_subject = ? AND revoked_at IS NULL LIMIT 1 FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, processId, session.issuer, includedSubject]);
    const row = rows[0];
    return row ? { validFrom: new Date(row.validFrom).toISOString(),
      validUntil: row.validUntil === null ? null : new Date(row.validUntil).toISOString(),
      grantedBySubject: row.grantedBySubject } : null;
  }

  async listProcessInclusions(session: LawSession, processId: string): Promise<Array<{
    includedSubject: string; validFrom: string; validUntil: string | null; grantedBySubject: string; revokedAt: string | null;
  }>> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'process.inclusions.manage') || !snapshot.roles.some((role) => ['judge', 'lead'].includes(role))) {
      throw new AuthorizationDeniedError();
    }
    const [processes] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND confidentiality_level BETWEEN 2 AND 5 LIMIT 1`,
    [session.tenant.organizationId, session.tenant.unitId, processId]);
    if (!processes.length) throw new ProcessInclusionTargetNotFoundError();
    const [rows] = await this.pool.execute<ProcessInclusionRow[]>(`SELECT included_subject AS includedSubject,
      valid_from AS validFrom, valid_until AS validUntil, granted_by_subject AS grantedBySubject, revoked_at AS revokedAt
      FROM law_process_inclusions WHERE organization_id = ? AND unit_id = ? AND process_id = ?
      ORDER BY created_at DESC, inclusion_id`, [session.tenant.organizationId, session.tenant.unitId, processId]);
    const toIso = (value: Date | string | null): string | null => value === null ? null : value instanceof Date ? value.toISOString() : new Date(value).toISOString();
    return rows.map((row) => ({ includedSubject: row.includedSubject, validFrom: toIso(row.validFrom)!,
      validUntil: toIso(row.validUntil), grantedBySubject: row.grantedBySubject, revokedAt: toIso(row.revokedAt) }));
  }

  async revokeProcessInclusion(session: LawSession, processId: string, includedSubject: string): Promise<void> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'process.inclusions.manage') || !snapshot.roles.some((role) => ['judge', 'lead'].includes(role))) {
      throw new AuthorizationDeniedError();
    }
    const revoked: Record<string, unknown> = { includedIssuer: session.issuer, includedSubject };
    await this.withAudit(session, 'process.inclusion.revoked', 'process', processId,
      revoked, async (connection) => {
        const [processes] = await connection.execute<RowDataPacket[]>(`SELECT process_id FROM law_processes
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND confidentiality_level BETWEEN 2 AND 5 LIMIT 1 FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, processId]);
        if (!processes.length) throw new ProcessInclusionTargetNotFoundError();
        revoked.previous = await this.readOpenInclusion(connection, session, processId, includedSubject);
        const [result] = await connection.execute<ResultSetHeader>(`UPDATE law_process_inclusions SET revoked_at = CURRENT_TIMESTAMP(3)
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND included_issuer = ? AND included_subject = ? AND revoked_at IS NULL`,
        [session.tenant.organizationId, session.tenant.unitId, processId, session.issuer, includedSubject]);
        if (!result.affectedRows) throw new ProcessInclusionTargetNotFoundError();
      });
  }

  async assignSubstitute(session: LawSession, leadSubject: string, substituteSubject: string, validFrom: string, validUntil: string | null,
    absenceId: string | null = null): Promise<void> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'substitutes.manage')) throw new AuthorizationDeniedError();
    if (!snapshot.roles.includes('administrator') && leadSubject !== session.subject) throw new AuthorizationDeniedError();
    if (!snapshot.policies.substitute_assignment_enabled) throw new UnitPolicyDeniedError();
    if (leadSubject === substituteSubject) throw new InvalidAssignmentError();
    const [members] = await this.pool.execute<Array<RowDataPacket & { subject: string; isLead: number; isServer: number }>>(`
      SELECT r.subject,
        EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
          AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'lead') AS isLead,
        EXISTS (SELECT 1 FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
          AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id AND p.role_code = 'server') AS isServer
      FROM law_user_unit_roles AS r
      WHERE r.issuer = ? AND r.subject IN (?, ?) AND r.organization_id = ? AND r.unit_id = ? AND r.status = 'active'
    `, [session.issuer, leadSubject, substituteSubject, session.tenant.organizationId, session.tenant.unitId]);
    const lead = members.find((member) => member.subject === leadSubject);
    const substitute = members.find((member) => member.subject === substituteSubject);
    if (!lead || !lead.isLead || !substitute || !substitute.isServer) throw new InvalidAssignmentError();
    const assigned: Record<string, unknown> = { substituteSubject, validFrom, validUntil, ...(absenceId ? { absenceId } : {}) };
    await this.withAudit(session, 'authorization.substitute.assigned', 'unit_substitute', leadSubject, assigned, async (connection) => {
      const [current] = await connection.execute<Array<RowDataPacket & {
        substituteSubject: string; validFrom: Date; validUntil: Date | null; status: string;
      }>>(`SELECT substitute_subject AS substituteSubject, valid_from AS validFrom, valid_until AS validUntil, status
        FROM law_unit_substitutes WHERE organization_id = ? AND unit_id = ? AND lead_issuer = ? AND lead_subject = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, session.issuer, leadSubject]);
      if (absenceId) {
        // O afastamento indicado tem de ser da própria chefia (REI-718).
        const [owned] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_staff_absences WHERE organization_id = ? AND unit_id = ?
          AND absence_id = ? AND subject_issuer = ? AND subject = ? LIMIT 1`,
        [session.tenant.organizationId, session.tenant.unitId, absenceId, session.issuer, leadSubject]);
        if (!owned.length) throw new InvalidAssignmentError();
      }
      assigned.previous = current[0] ? { substituteSubject: current[0].substituteSubject,
        validFrom: new Date(current[0].validFrom).toISOString(),
        validUntil: current[0].validUntil === null ? null : new Date(current[0].validUntil).toISOString(),
        status: current[0].status } : null;
      await connection.execute(`INSERT INTO law_unit_substitutes
        (organization_id, unit_id, lead_issuer, lead_subject, substitute_issuer, substitute_subject, valid_from, valid_until, status, absence_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        ON DUPLICATE KEY UPDATE substitute_issuer = VALUES(substitute_issuer), substitute_subject = VALUES(substitute_subject),
          valid_from = VALUES(valid_from), valid_until = VALUES(valid_until), status = 'active', absence_id = VALUES(absence_id)`,
      [session.tenant.organizationId, session.tenant.unitId, session.issuer, leadSubject, session.issuer, substituteSubject, validFrom, validUntil, absenceId]);
    });
  }

  /** Chefia vê só a própria substituição; o administrador da unidade vê todas. */
  async listSubstitutes(session: LawSession): Promise<LawUnitSubstitute[]> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'substitutes.manage')) throw new AuthorizationDeniedError();
    const sees = snapshot.roles.includes('administrator') ? null : session.subject;
    const [rows] = await this.pool.execute<Array<RowDataPacket & {
      leadSubject: string; leadName: string | null; substituteSubject: string; substituteName: string | null;
      validFrom: Date | string; validUntil: Date | string | null; status: 'active' | 'revoked'; now: Date | string;
    }>>(`SELECT s.lead_subject AS leadSubject, la.display_name AS leadName,
        s.substitute_subject AS substituteSubject, sa.display_name AS substituteName,
        s.valid_from AS validFrom, s.valid_until AS validUntil, s.status, CURRENT_TIMESTAMP(3) AS now
      FROM law_unit_substitutes AS s
      LEFT JOIN law_user_unit_assignments AS la ON la.issuer = s.lead_issuer AND la.subject = s.lead_subject
        AND la.organization_id = s.organization_id AND la.unit_id = s.unit_id
      LEFT JOIN law_user_unit_assignments AS sa ON sa.issuer = s.substitute_issuer AND sa.subject = s.substitute_subject
        AND sa.organization_id = s.organization_id AND sa.unit_id = s.unit_id
      WHERE s.organization_id = ? AND s.unit_id = ? AND s.lead_issuer = ? AND (? IS NULL OR s.lead_subject = ?)
      ORDER BY s.valid_from DESC, s.lead_subject`,
    [session.tenant.organizationId, session.tenant.unitId, session.issuer, sees, sees]);
    return rows.map((row) => {
      const from = new Date(row.validFrom).getTime();
      const until = row.validUntil === null ? null : new Date(row.validUntil).getTime();
      const now = new Date(row.now).getTime();
      const state = row.status === 'revoked' ? 'revoked' : from > now ? 'scheduled' : until !== null && until <= now ? 'ended' : 'active';
      return {
        leadSubject: row.leadSubject, leadName: row.leadName, substituteSubject: row.substituteSubject, substituteName: row.substituteName,
        validFrom: new Date(row.validFrom).toISOString(), validUntil: until === null ? null : new Date(until).toISOString(), state,
      };
    });
  }

  /** Encerra antes do prazo: a linha fica como revogada e o histórico permanece na auditoria. */
  async endSubstitute(session: LawSession, leadSubject: string): Promise<void> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'substitutes.manage')) throw new AuthorizationDeniedError();
    if (!snapshot.roles.includes('administrator') && leadSubject !== session.subject) throw new AuthorizationDeniedError();
    const ended: Record<string, unknown> = {};
    await this.withAudit(session, 'authorization.substitute.revoked', 'unit_substitute', leadSubject, ended, async (connection) => {
      const [current] = await connection.execute<Array<RowDataPacket & { substituteSubject: string }>>(
        `SELECT substitute_subject AS substituteSubject FROM law_unit_substitutes
        WHERE organization_id = ? AND unit_id = ? AND lead_issuer = ? AND lead_subject = ? AND status = 'active' FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, session.issuer, leadSubject]);
      if (!current[0]) throw new SubstituteNotFoundError();
      ended.substituteSubject = current[0].substituteSubject;
      await connection.execute(`UPDATE law_unit_substitutes SET status = 'revoked'
        WHERE organization_id = ? AND unit_id = ? AND lead_issuer = ? AND lead_subject = ?`,
      [session.tenant.organizationId, session.tenant.unitId, session.issuer, leadSubject]);
    });
  }

  async changeWorkAssignment(session: LawSession, workItemId: string, assigneeSubject: string, confirm: boolean): Promise<void> {
    const snapshot = await this.resolve(session);
    if (!snapshot || !hasLawPermission(snapshot, 'work.assign')) throw new AuthorizationDeniedError();
    if (confirm && !hasLawPermission(snapshot, 'work.confirm_assignment')) throw new AuthorizationDeniedError();
    if (!snapshot.policies.assignment_changes_enabled) throw new UnitPolicyDeniedError();
    if (snapshot.policies.assignments_require_confirmation && !confirm) throw new UnitPolicyDeniedError();
    const [targets] = await this.pool.execute<Array<RowDataPacket & { issuer: string; subject: string; role: LawRole }>>(`SELECT issuer, subject, role_code AS role FROM law_user_unit_roles
      WHERE subject = ? AND organization_id = ? AND unit_id = ? AND status = 'active' LIMIT 2`,
    [assigneeSubject, session.tenant.organizationId, session.tenant.unitId]);
    if (targets.length !== 1) throw new InvalidAssignmentError();
    const target = targets[0]!;
    if (snapshot.substitute && !snapshot.policies.substitute_assignment_enabled) throw new UnitPolicyDeniedError();
    const assignment: Record<string, unknown> = { assigneeSubject: target.subject, confirmed: confirm };
    await this.withAudit(session, confirm ? 'work.assignment.confirmed' : 'work.assignment.changed', 'work_item', workItemId,
      assignment, async (connection) => {
      const [items] = await connection.execute<Array<RowDataPacket & {
        terminal: number; assigneeSubject: string | null; pending: number;
      }>>(`SELECT state.is_terminal AS terminal, wi.assignee_subject AS assigneeSubject, wi.assignment_pending AS pending
        FROM law_work_items AS wi
        JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id
          AND state.space_id = wi.space_id AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.work_item_id = ? FOR UPDATE`,
      [session.tenant.organizationId, session.tenant.unitId, workItemId]);
      if (items.length !== 1) throw new WorkItemNotFoundError();
      // Expedition items inherit the secrecy of the process linked to their root.
      const [processes] = await connection.execute<Array<RowDataPacket & ProcessAccess>>(`SELECT
        p.process_id AS processId, p.confidentiality_level AS confidentialityLevel,
        p.created_by_issuer AS createdByIssuer, p.created_by_subject AS createdBySubject
        FROM law_work_items AS wi
        LEFT JOIN law_work_items AS root ON root.organization_id = wi.organization_id AND root.unit_id = wi.unit_id
          AND root.space_id = wi.space_id AND root.work_item_id = wi.parent_item_id
        JOIN law_processes AS p ON p.organization_id = wi.organization_id AND p.unit_id = wi.unit_id
          AND p.process_id = COALESCE(wi.process_id, root.process_id)
        WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.work_item_id = ?`,
      [session.tenant.organizationId, session.tenant.unitId, workItemId]);
      if (processes[0] && !await canReadProcessInScope(connection, processes[0], session, snapshot.role)) throw new WorkItemNotFoundError();
      // A pessoa indicada precisa poder ler o processo; senão receberia uma tarefa que não consegue ver.
      if (processes[0] && !await canReadProcessInScope(connection, processes[0],
        { ...session, issuer: target.issuer, subject: target.subject }, target.role)) throw new InvalidAssignmentError();
      // Only after the secrecy check: a hidden item does not reveal whether it is finished.
      if (items[0]!.terminal) throw new WorkItemClosedError();
      assignment.previousAssigneeSubject = items[0]!.assigneeSubject;
      assignment.previousPending = Boolean(items[0]!.pending);
      // Confirming or replacing the indicated person ends the wait. Keeping it without confirming does not.
      // The columns that compare with the previous assignee come first: MySQL assigns from left to right.
      await connection.execute(`UPDATE law_work_items SET
        assignment_pending = IF(? OR NOT (assignee_issuer <=> ? AND assignee_subject <=> ?), FALSE, assignment_pending),
        assignment_origin = IF(assignee_issuer <=> ? AND assignee_subject <=> ?, COALESCE(assignment_origin, 'manual'), 'manual'),
        assignee_issuer = ?, assignee_subject = ?,
        assignment_confirmed_at = ?, assignment_confirmed_by_issuer = ?, assignment_confirmed_by_subject = ?
        WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`, [
        confirm, target.issuer, target.subject, target.issuer, target.subject,
        target.issuer, target.subject, confirm ? new Date() : null,
        confirm ? session.issuer : null, confirm ? session.subject : null,
        session.tenant.organizationId, session.tenant.unitId, workItemId,
      ]);
    });
  }
}

export class AuthorizationDeniedError extends Error {}
export class UnitPolicyDeniedError extends Error {}
export class InvalidAssignmentError extends Error {}
export class WorkItemNotFoundError extends Error {}
export class WorkItemClosedError extends Error {}
export class ProcessInclusionTargetNotFoundError extends Error {}
export class InvalidRoleProfileError extends Error {}
export class RoleProfileNotFoundError extends Error {}
export class UnitMemberNotFoundError extends Error {}
export class ActiveProfileUnavailableError extends Error {}
export class LastAdministratorError extends Error {}
export class InvalidMemberCpfError extends Error {}
export class MemberCpfAlreadyLinkedError extends Error {}

declare module 'fastify' {
  interface FastifyInstance { authorizationService: AuthorizationService; }
}

export function registerAuthorization(app: FastifyInstance, pool: Pool, cpfIdentitySecret: string): void {
  const service = new AuthorizationService(pool, cpfIdentitySecret);
  app.decorate('authorizationService', service);

  app.get('/auth/authorization', async (request, reply) => {
    const snapshot = await service.resolve((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    reply.header('Cache-Control', 'no-store');
    if (!snapshot) return reply.code(403).send({ error: 'profile_unavailable' });
    return snapshot;
  });

  app.put<{ Body: { profileCode: string | null } }>('/authorization/active-profile', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    } } },
  }, async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.setActiveProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession, request.body.profileCode);
    } catch (error) {
      if (error instanceof ActiveProfileUnavailableError) return reply.code(422).send({ error: 'profile_not_available' });
      throw error;
    }
  });

  app.get('/authorization/profiles', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listRoleProfiles((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/members', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listUnitMembers((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/summary', {
    schema: { response: { 200: lawSystemSummarySchema, 403: { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } } },
  }, async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.summary((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.get('/authorization/audit', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listProfileAudit((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.put<{ Params: { subject: string }; Body: { cpf: string } }>('/authorization/members/:subject/identity', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['cpf'], properties: {
      cpf: { type: 'string', minLength: 11, maxLength: 14, pattern: '^(?:\\d{11}|\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2})$' },
    } } },
  }, async (request, reply) => {
    try {
      await service.linkMemberCpf((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.cpf);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'member_not_found' });
      if (error instanceof InvalidMemberCpfError) return reply.code(422).send({ error: 'invalid_cpf' });
      if (error instanceof MemberCpfAlreadyLinkedError) return reply.code(409).send({ error: 'cpf_already_linked' });
      throw error;
    }
  });

  app.post<{ Body: { displayName: string; baseRole: LawRole; permissions: LawPermission[] } }>('/authorization/profiles', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['displayName', 'baseRole', 'permissions'], properties: {
      displayName: { type: 'string', minLength: 1, maxLength: 80 },
      baseRole: { type: 'string', enum: [...LAW_ROLES] },
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
  }, async (request, reply) => {
    try {
      const profileCode = await service.createRoleProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession, request.body);
      return reply.code(201).header('Cache-Control', 'no-store').send({ profileCode });
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profile' });
      throw error;
    }
  });

  app.put<{ Params: { profileCode: string }; Body: { permissions: LawPermission[] } }>('/authorization/profiles/:profileCode', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } }, body: { type: 'object', additionalProperties: false, required: ['permissions'], properties: {
      permissions: { type: 'array', uniqueItems: true, items: { type: 'string', enum: [...LAW_PERMISSIONS] } },
    } } },
  }, async (request, reply) => {
    try {
      await service.updateRoleProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.profileCode, request.body.permissions);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError) return reply.code(404).send({ error: 'profile_not_found' });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profile' });
      throw error;
    }
  });

  app.put<{ Params: { subject: string }; Body: { profileCodes: string[] } }>('/authorization/members/:subject/profiles', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['profileCodes'], properties: {
      profileCodes: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true,
        items: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' } },
    } } },
  }, async (request, reply) => {
    try {
      await service.setMemberProfiles((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.profileCodes);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError || error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'profile_or_member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      if (error instanceof InvalidRoleProfileError) return reply.code(422).send({ error: 'invalid_profiles' });
      throw error;
    }
  });

  app.patch<{ Params: { subject: string }; Body: { profileCode: string } }>('/authorization/members/:subject/profile', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['profileCode'], properties: {
      profileCode: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' },
    } } },
  }, async (request, reply) => {
    try {
      await service.assignMemberProfile((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.profileCode);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof RoleProfileNotFoundError || error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'profile_or_member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      throw error;
    }
  });

  app.patch<{ Params: { subject: string }; Body: { status: 'active' | 'suspended' } }>('/authorization/members/:subject/status', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['subject'], properties: {
      subject: { type: 'string', minLength: 1, maxLength: 255 },
    } }, body: { type: 'object', additionalProperties: false, required: ['status'], properties: {
      status: { type: 'string', enum: ['active', 'suspended'] },
    } } },
  }, async (request, reply) => {
    try {
      await service.setMemberStatus((request as FastifyRequest & { lawSession: LawSession }).lawSession,
        request.params.subject, request.body.status);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitMemberNotFoundError) return reply.code(404).send({ error: 'member_not_found' });
      if (error instanceof LastAdministratorError) return reply.code(409).send({ error: 'last_administrator' });
      throw error;
    }
  });

  app.post<{ Params: { processId: string }; Body: { includedSubject: string; validUntil?: string | null } }>('/processes/:processId/inclusions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, body: { type: 'object', additionalProperties: false, required: ['includedSubject'], properties: {
      includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.grantProcessInclusion(session, request.params.processId, request.body.includedSubject, request.body.validUntil ?? null);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_inclusion' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      throw error;
    }
  });

  app.get<{ Params: { processId: string } }>('/processes/:processId/inclusions', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 },
    } }, response: { 200: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['includedSubject', 'validFrom', 'validUntil', 'grantedBySubject', 'revokedAt'], properties: {
        includedSubject: { type: 'string' }, validFrom: { type: 'string', format: 'date-time' },
        validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
        grantedBySubject: { type: 'string' }, revokedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      } } } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listProcessInclusions(session, request.params.processId);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'process_not_found' });
      throw error;
    }
  });

  app.delete<{ Params: { processId: string; includedSubject: string } }>('/processes/:processId/inclusions/:includedSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['processId', 'includedSubject'], properties: {
      processId: { type: 'string', minLength: 1, maxLength: 64 }, includedSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.revokeProcessInclusion(session, request.params.processId, request.params.includedSubject);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof ProcessInclusionTargetNotFoundError) return reply.code(404).send({ error: 'inclusion_not_found' });
      throw error;
    }
  });

  app.post<{ Body: { leadSubject: string; substituteSubject: string; validFrom: string; validUntil?: string | null; absenceId?: string } }>('/authorization/substitutes', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['leadSubject', 'substituteSubject', 'validFrom'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 }, substituteSubject: { type: 'string', minLength: 1, maxLength: 255 },
      validFrom: { type: 'string', format: 'date-time' }, validUntil: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
      absenceId: { type: 'string', format: 'uuid' },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.assignSubstitute(session, request.body.leadSubject, request.body.substituteSubject, request.body.validFrom, request.body.validUntil ?? null, request.body.absenceId ?? null);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitPolicyDeniedError) return reply.code(403).send({ error: 'unit_policy_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_substitute' });
      throw error;
    }
  });

  app.get('/authorization/substitutes', async (request, reply) => {
    try {
      reply.header('Cache-Control', 'no-store');
      return await service.listSubstitutes((request as FastifyRequest & { lawSession: LawSession }).lawSession);
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      throw error;
    }
  });

  app.delete<{ Params: { leadSubject: string } }>('/authorization/substitutes/:leadSubject', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['leadSubject'], properties: {
      leadSubject: { type: 'string', minLength: 1, maxLength: 255 },
    } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.endSubstitute(session, request.params.leadSubject);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof SubstituteNotFoundError) return reply.code(404).send({ error: 'substitute_not_found' });
      throw error;
    }
  });

  app.patch<{ Params: { workItemId: string }; Body: { assigneeSubject: string; confirm: boolean } }>('/work-items/:workItemId/assignment', {
    schema: { params: { type: 'object', required: ['workItemId'], properties: { workItemId: { type: 'string', minLength: 1, maxLength: 64 } } },
      body: { type: 'object', additionalProperties: false, required: ['assigneeSubject', 'confirm'], properties: {
        assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 }, confirm: { type: 'boolean' },
      } } },
  }, async (request, reply) => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    try {
      await service.changeWorkAssignment(session, request.params.workItemId, request.body.assigneeSubject, request.body.confirm);
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) return reply.code(403).send({ error: 'permission_denied' });
      if (error instanceof UnitPolicyDeniedError) return reply.code(403).send({ error: 'unit_policy_denied' });
      if (error instanceof InvalidAssignmentError) return reply.code(422).send({ error: 'invalid_assignee' });
      if (error instanceof WorkItemNotFoundError) return reply.code(404).send({ error: 'work_item_not_found' });
      if (error instanceof WorkItemClosedError) return reply.code(409).send({ error: 'work_item_closed' });
      throw error;
    }
  });
}
