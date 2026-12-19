import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LastAdministratorError } from '../src/authorization-errors.js';
import { AuthorizationService } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { projectionSignature, registerUnitProjectionRoutes, type ProjectedLawRole } from '../src/unit-projection.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1' || process.env.LAW_DATABASE_NAME !== 'fokus_law_test'
  || process.env.LAW_DATABASE_USER !== 'fokus_law_test' || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Unit administrator integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const org = 'admin-rule-org';
const first = 'admin-rule-first';
const second = 'admin-rule-second';
/** Cada caso usa uma unidade nova: a auditoria é só de inserção e referencia a lotação do ator, então nada é apagado. */
let unit = '';
let units = 0;
const session = (subject: string): LawSession => ({ issuer, subject, tenant: { organizationId: org, unitId: unit },
  cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'] });
const secret = 'synthetic-projection-secret-32-characters';

integration('every unit keeps an active administrator in disposable MySQL', { timeout: 60_000 }, () => {
  let pool: Pool;
  let auth: AuthorizationService;
  let nonce = 0;

  /** Lotação ativa com os papéis dados; `legacy` grava só o papel principal, sem linhas de perfil (lotação antiga). */
  const member = async (subject: string, roles: readonly string[], options: { legacy?: boolean } = {}) => {
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status) VALUES (?, ?, ?, ?, 'active')`,
      [issuer, subject, org, unit]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status) VALUES (?, ?, ?, ?, ?, 'active')`,
      [issuer, subject, org, unit, roles[0]]);
    if (options.legacy) return;
    for (const role of roles) {
      await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code) VALUES (?, ?, ?, ?, ?, ?)`,
        [issuer, subject, org, unit, role, role]);
    }
  };
  const state = async (subject: string) => {
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT a.status AS assignment, r.status AS role, r.role_code AS roleCode,
        (SELECT GROUP_CONCAT(p.role_code ORDER BY p.role_code) FROM law_user_unit_role_profiles AS p WHERE p.issuer = r.issuer AND p.subject = r.subject
          AND p.organization_id = r.organization_id AND p.unit_id = r.unit_id) AS profiles
      FROM law_user_unit_roles AS r JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject
        AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id
      WHERE r.issuer = ? AND r.subject = ? AND r.organization_id = ? AND r.unit_id = ?`, [issuer, subject, org, unit]);
    return rows[0] ? { ...rows[0] } : null;
  };
  const project = async (subject: string, roleCode: ProjectedLawRole | null) => {
    const app = Fastify();
    registerUnitProjectionRoutes(app, pool, { secret, issuer, nonces: memoryInternalNonceRegistry() });
    const timestamp = String(Date.now());
    const id = `nonce-sintetico-admin-${String(nonce += 1).padStart(4, '0')}`;
    const request = { issuer, subject, organizationId: org, unitId: unit, roleCode };
    try {
      return await app.inject({ method: 'POST', url: '/internal/unit-projections',
        headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': id, 'x-fokus-signature': projectionSignature(secret, timestamp, id, request) },
        payload: { issuer, subject, organization_id: org, unit_id: unit, role_code: roleCode } });
    } finally { await app.close(); }
  };

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    auth = new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes');
    await pool.execute(`INSERT INTO law_organizations (organization_id, display_name) VALUES (?, 'Organização sintética da regra de administrador')`, [org]);
    await pool.execute(`INSERT INTO law_module_entitlements (organization_id, module_code, status) VALUES (?, 'fokus_law', 'active')`, [org]);
  });
  beforeEach(async () => {
    unit = `admin-rule-unit-${String(units += 1)}`;
    await pool.execute(`INSERT INTO law_units (organization_id, unit_id, display_name) VALUES (?, ?, 'Unidade sintética da regra de administrador')`, [org, unit]);
  });
  afterAll(async () => { await pool?.end(); });

  it('refuses to take the administration away from the only administrator, and allows it once another one exists', async () => {
    await member(first, ['administrator']);
    await expect(auth.setMemberProfiles(session(first), first, ['lead'])).rejects.toBeInstanceOf(LastAdministratorError);
    expect(await state(first)).toMatchObject({ profiles: 'administrator' });

    await member(second, ['server', 'administrator']);
    await auth.setMemberProfiles(session(first), first, ['lead']);
    expect(await state(first)).toMatchObject({ profiles: 'lead' });
    // Agora a segunda é a única: também não sai.
    await expect(auth.setMemberProfiles(session(second), second, ['server'])).rejects.toBeInstanceOf(LastAdministratorError);
  });

  it('refuses to suspend the only administrator', async () => {
    await member(first, ['administrator']);
    await member(second, ['server']);
    await expect(auth.setMemberStatus(session(first), first, 'suspended')).rejects.toBeInstanceOf(LastAdministratorError);
    expect(await state(first)).toMatchObject({ role: 'active' });
    await auth.setMemberStatus(session(first), second, 'suspended');
    expect(await state(second)).toMatchObject({ role: 'suspended' });
  });

  it('does not count an administrator whose assignment is suspended', async () => {
    await member(first, ['administrator']);
    await member(second, ['administrator']);
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'suspended' WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
      [issuer, second, org, unit]);
    await expect(auth.setMemberProfiles(session(first), first, ['lead'])).rejects.toBeInstanceOf(LastAdministratorError);
    await expect(auth.setMemberStatus(session(first), first, 'suspended')).rejects.toBeInstanceOf(LastAdministratorError);
  });

  it('treats a legacy assignment with only the principal administrator role as an administrator', async () => {
    await member(first, ['administrator'], { legacy: true });
    await member(second, ['administrator']);
    // A lotação antiga conta como outra administradora: a segunda pode deixar a administração.
    await auth.setMemberProfiles(session(second), second, ['server']);
    expect(await state(second)).toMatchObject({ profiles: 'server' });
    // E ela própria é protegida como última administradora.
    await expect(auth.setMemberStatus(session(first), first, 'suspended')).rejects.toBeInstanceOf(LastAdministratorError);
  });

  it('refuses a Cloud projection that demotes or suspends the only administrator, and accepts it once another one exists', async () => {
    await member(first, ['administrator']);
    for (const roleCode of ['server', 'lead', null] as const) {
      const response = await project(first, roleCode);
      expect({ roleCode, status: response.statusCode, body: response.json() }).toEqual({ roleCode, status: 409, body: { error: 'last_administrator' } });
      expect(await state(first)).toEqual({ assignment: 'active', role: 'active', roleCode: 'administrator', profiles: 'administrator' });
    }
    // Projeção que mantém a administração passa normalmente.
    expect((await project(first, 'administrator')).statusCode).toBe(200);

    await member(second, ['administrator']);
    expect((await project(first, 'server')).statusCode).toBe(200);
    expect(await state(first)).toMatchObject({ roleCode: 'server', profiles: 'server' });
    expect((await project(second, null)).statusCode).toBe(409);
    expect(await state(second)).toMatchObject({ assignment: 'active', role: 'active' });
  });
});
