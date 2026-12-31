import type { LawSession } from '@fokus/auth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { ActiveProfileUnavailableError, AuthorizationDeniedError, AuthorizationService, WorkItemClosedError } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessNotFoundError, ProcessService } from '../src/processes.js';
import { MysqlLawProfileStore } from '../src/tenancy.js';
import { AllocationItemNotFoundError, AllocationNotAllowedError, AllocationService, AlreadyAllocatedError, drawByDemand, NoAllocationCandidateError } from '../src/allocation.js';
import { AuditRecordNotFoundError, AuditTrailService } from '../src/audit-trail.js';
import { AllocationRuleConflictError, AllocationRuleService, InvalidAllocationRuleError } from '../src/allocation-rules.js';
import { OrderingWeightsService } from '../src/ordering.js';
import { ListingWorkspaceNotFoundError, WorkListingService } from '../src/work-listing.js';
import {
  InvalidDefaultAssigneeError, TaskCatalogAlreadyInitializedError, TaskCatalogService, TaskTypeNotFoundError,
  WorkSpaceNotFoundError,
} from '../src/task-catalog.js';
import { ExpeditionAssigneeNotFoundError, ExpeditionInvalidStateError, ExpeditionItemNotFoundError, ExpeditionService, ExpeditionTemplateChangedError, ExpeditionTemplateInUseError, ExpeditionChangeNotAllowedError, ExpeditionClosedError, SignatureRequiredError, SignatureNotFoundError, SignatureClosedError } from '../src/expeditions.js';
import { TaskModelService } from '../src/task-models.js';
import { nextTaskCode } from '../src/task-code.js';
import { TaskEscalationService } from '../src/task-escalation.js';
import { TaskStageBoundaryError, TaskStageNotAllowedError, TaskStageService } from '../src/task-stages.js';
import { NotificationService } from '../src/notifications.js';
import { MessagePreviewService } from '../src/messages.js';
import { CourtConsultationRestrictedError, CourtConsultationService, CourtConsultationUnavailableError, CourtProcessNotFoundError, type CourtSource } from '../src/court-consultations.js';
import { earlierSignatureRequest } from './helpers/earlier-signature-request.js';
import { SignatureService, SignerNoLongerEligibleError, SignerNotFoundError } from '../src/signatures.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
// Scenarios that build whole workspaces take longer than the default limit on a loaded machine.
const SCENARIO_TIMEOUT_MS = 30_000;
const issuer = 'https://cloud.synthetic.test';

/** Mantém o perfil principal em law_user_unit_role_profiles, como a aplicação faz ao gravar a lotação. */
async function mirrorProfile(pool: Pool, issuer: string, subject: string, organizationId: string, unitId: string, role: string): Promise<void> {
  await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code)
    VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE role_code = VALUES(role_code)`, [issuer, subject, organizationId, unitId, role, role]);
}
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer,
  subject,
  cpfHash: 'a'.repeat(64),
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId },
});

/** Tira o código TAR… do começo do nome da tarefa. */
const bare = (title: string) => title.replace(/^[A-Z]{3}\d{16} - /, '');

const syntheticCnj = (sequence: string) => {
  const check = String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0');
  return `${sequence}-${check}.2026.8.05.0001`;
};

integration('isolated MySQL security regression checks', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let pool: Pool;
  let authorization: AuthorizationService;

  beforeAll(() => {
    pool = createLawDatabase({
      host: process.env.LAW_DATABASE_HOST!,
      port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!,
      user: process.env.LAW_DATABASE_USER!,
      password: process.env.LAW_DATABASE_PASSWORD!,
    });
    authorization = new AuthorizationService(pool, 'integration-secret-that-is-at-least-32-bytes');
  });

  afterAll(async () => pool?.end());

  /** Expedição anterior à sequência: sem plano, com todas as tarefas abertas desde a criação. */
  const beforeSequence = async (expeditionId: string) => {
    await pool.execute('DELETE FROM law_expedition_plan_tasks WHERE expedition_id = ?', [expeditionId]);
  };

  it('persists unit profiles, enforces server permissions, and audits changes atomically', async () => {
    const admin = sessionFor('profile-admin-synthetic');
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, ?, ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'`,
    [issuer, admin.subject, admin.tenant.organizationId, admin.tenant.unitId]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
      VALUES (?, ?, ?, ?, 'administrator', 'active') ON DUPLICATE KEY UPDATE role_code = 'administrator', status = 'active'`,
    [issuer, admin.subject, admin.tenant.organizationId, admin.tenant.unitId]);
    await mirrorProfile(pool, issuer, admin.subject, admin.tenant.organizationId, admin.tenant.unitId, 'administrator');

    let profileCode: string | undefined;
    try {
      profileCode = await authorization.createRoleProfile(admin, {
        displayName: `Perfil sintético ${Date.now()}`, baseRole: 'server',
        permissions: ['work.read', 'work.create', 'process.read', 'process.create'],
      });
      await authorization.assignMemberProfile(admin, 'server-synthetic', profileCode);
      expect(await authorization.resolve(sessionFor('server-synthetic'))).toMatchObject({
        role: 'server', profileCode, permissions: ['work.read', 'work.create', 'process.read', 'process.create'],
      });

      await authorization.updateRoleProfile(admin, profileCode, ['work.read']);
      expect(await authorization.resolve(sessionFor('server-synthetic'))).toMatchObject({
        role: 'server', profileCode, permissions: ['work.read'],
      });

      // Últimas alterações: a frase vem pronta, com o nome da pessoa e do perfil, nunca com o código.
      const changes = (await authorization.listProfileAudit(admin)).slice(0, 3).map((entry) => entry.text);
      expect(changes[0]).toMatch(/alterou as permissões de Perfil sintético \d+, que passou a ter 1 permissão\.$/);
      expect(changes.join(' ')).not.toMatch(/custom-|server-synthetic|authorization/);

      await authorization.setMemberStatus(admin, 'server-synthetic', 'suspended');
      await expect(authorization.resolve(sessionFor('server-synthetic'))).resolves.toBeNull();
      await expect(authorization.setMemberStatus(admin, admin.subject, 'suspended')).rejects.toThrow();

      const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; actor_subject: string }>>(`
        SELECT action_code, actor_subject FROM law_audit_events
        WHERE organization_id = ? AND unit_id = ? AND resource_id IN (?, 'server-synthetic')
        ORDER BY occurred_at`, [admin.tenant.organizationId, admin.tenant.unitId, profileCode]);
      expect(events.map((event) => event.action_code)).toEqual(expect.arrayContaining([
        'authorization.profile.created', 'authorization.member.profile.changed',
        'authorization.profile.permissions.updated', 'authorization.member.suspended',
      ]));
      expect(events.every((event) => event.actor_subject === admin.subject)).toBe(true);
    } finally {
      await pool.execute(`UPDATE law_user_unit_roles SET role_code = 'server', profile_code = NULL, status = 'active'
        WHERE issuer = ? AND subject = 'server-synthetic' AND organization_id = ? AND unit_id = ?`,
      [issuer, admin.tenant.organizationId, admin.tenant.unitId]);
      await pool.execute(`DELETE FROM law_user_unit_role_profiles WHERE issuer = ? AND subject = 'server-synthetic' AND organization_id = ? AND unit_id = ?`,
        [issuer, admin.tenant.organizationId, admin.tenant.unitId]);
      await mirrorProfile(pool, issuer, 'server-synthetic', admin.tenant.organizationId, admin.tenant.unitId, 'server');
      if (profileCode) {
        await pool.execute(`DELETE FROM law_unit_role_profiles WHERE organization_id = ? AND unit_id = ? AND profile_code = ?`,
          [admin.tenant.organizationId, admin.tenant.unitId, profileCode]);
      }
      // The audit trail cannot be erased, so the synthetic administrator it names stays, suspended.
      await pool.execute(`UPDATE law_user_unit_roles SET status = 'suspended'
        WHERE issuer = ? AND subject = ? AND organization_id = ? AND unit_id = ?`,
        [issuer, admin.subject, admin.tenant.organizationId, admin.tenant.unitId]);
    }
    expect(await authorization.resolve(sessionFor('server-synthetic'))).toMatchObject({ role: 'server', profileCode: 'server' });
  });

  it('lets a person with several profiles act as only one of them, and audits the switch', async () => {
    const session = sessionFor('server-synthetic');
    await mirrorProfile(pool, issuer, 'server-synthetic', 'synthetic-org', 'synthetic-unit', 'lead');
    try {
      const all = (await authorization.resolve(session))!;
      expect(all.availableProfiles?.map((profile) => profile.profileCode).sort()).toEqual(['lead', 'server']);
      expect(all.activeProfileCode).toBeNull();
      expect(all.roles).toEqual(expect.arrayContaining(['lead', 'server']));

      const asServer = await authorization.setActiveProfile(session, 'server');
      expect(asServer).toMatchObject({ activeProfileCode: 'server', role: 'server', profileCode: 'server', roles: ['server'] });
      expect(asServer.permissions.length).toBeLessThan(all.permissions.length);
      expect(asServer.availableProfiles).toHaveLength(2);

      await expect(authorization.setActiveProfile(session, 'administrator')).rejects.toBeInstanceOf(ActiveProfileUnavailableError);
      expect((await authorization.resolve(session))!.activeProfileCode).toBe('server');

      const back = await authorization.setActiveProfile(session, null);
      expect(back.activeProfileCode).toBeNull();
      expect(back.permissions).toEqual(all.permissions);

      const [events] = await pool.execute<Array<RowDataPacket & { data: unknown }>>(`SELECT event_data AS data FROM law_audit_events
        WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit' AND actor_subject = 'server-synthetic'
          AND action_code = 'authorization.active_profile.changed' ORDER BY occurred_at DESC LIMIT 2`);
      expect(events).toHaveLength(2);
    } finally {
      await pool.execute(`DELETE FROM law_user_active_profile WHERE issuer = ? AND subject = 'server-synthetic'`, [issuer]);
      await pool.execute(`DELETE FROM law_user_unit_role_profiles WHERE issuer = ? AND subject = 'server-synthetic'
        AND organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit' AND profile_key = 'lead'`, [issuer]);
    }
    expect((await authorization.resolve(session))?.availableProfiles).toBeUndefined();
  });

  it('keeps the audit trail append-only and records what was there before', async () => {
    const [changes] = await pool.execute<Array<RowDataPacket & { data: unknown }>>(`SELECT event_data AS data FROM law_audit_events
      WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit'
        AND action_code = 'authorization.profile.permissions.updated' ORDER BY occurred_at DESC LIMIT 1`);
    const data = typeof changes[0]!.data === 'string' ? JSON.parse(changes[0]!.data) : changes[0]!.data;
    expect(data).toMatchObject({ permissions: ['work.read'],
      previousPermissions: ['process.create', 'process.read', 'work.create', 'work.read'] });
    await expect(pool.execute(`UPDATE law_audit_events SET action_code = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(pool.execute(`DELETE FROM law_audit_events`)).rejects.toThrow(/append-only/);
  });

  it('denies assignment changes for a server profile and writes no privileged audit event', async () => {
    const server = sessionFor('server-synthetic');
    await expect(authorization.changeWorkAssignment(server, 'work-synthetic', 'lead-synthetic', true))
      .rejects.toBeInstanceOf(AuthorizationDeniedError);
    const [items] = await pool.execute<Array<RowDataPacket & { assignee_subject: string }>>(`
      SELECT assignee_subject FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [server.tenant.organizationId, server.tenant.unitId, 'work-synthetic']);
    const [events] = await pool.execute<Array<RowDataPacket & { count: number }>>(`
      SELECT COUNT(*) AS count FROM law_audit_events WHERE resource_id = ?`, ['work-synthetic']);
    expect(items[0]?.assignee_subject).toBe('server-synthetic');
    expect(Number(events[0]?.count)).toBe(0);
  });

  it('confirms an assignment and writes an actor- and unit-scoped audit event atomically', async () => {
    const lead = sessionFor('lead-synthetic');
    await authorization.changeWorkAssignment(lead, 'work-synthetic', 'server-synthetic', true);
    const [items] = await pool.execute<Array<RowDataPacket & { assignee_subject: string; assignment_confirmed_by_subject: string | null }>>(`
      SELECT assignee_subject, assignment_confirmed_by_subject FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; actor_subject: string; event_data: { confirmed: boolean } }>>(`
      SELECT action_code, actor_subject, event_data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    expect(items[0]?.assignee_subject).toBe('server-synthetic');
    expect(items[0]?.assignment_confirmed_by_subject).toBe('lead-synthetic');
    expect(events).toHaveLength(1);
    expect(events[0]?.action_code).toBe('work.assignment.confirmed');
    expect(events[0]?.actor_subject).toBe('lead-synthetic');
    expect(events[0]?.event_data).toMatchObject({ assigneeSubject: 'server-synthetic', confirmed: true });
  });

  it('keeps confidentiality labels within the tenant scope and rejects levels outside zero to five', async () => {
    const lead = sessionFor('lead-synthetic');
    const [visible] = await pool.execute<Array<RowDataPacket & { unit_id: string; confidentiality_level: number }>>(`
      SELECT unit_id, confidentiality_level FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic']);
    const [otherUnit] = await pool.execute<Array<RowDataPacket & { unit_id: string; confidentiality_level: number }>>(`
      SELECT unit_id, confidentiality_level FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, 'other-unit', 'work-synthetic']);
    expect(visible).toEqual([{ unit_id: 'synthetic-unit', confidentiality_level: 3 }]);
    expect(otherUnit).toEqual([{ unit_id: 'other-unit', confidentiality_level: 5 }]);
    await expect(pool.execute(`UPDATE law_work_items SET confidentiality_level = 6
      WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    [lead.tenant.organizationId, lead.tenant.unitId, 'work-synthetic'])).rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
  });

  it('keeps the display name per unit assignment', async () => {
    const profiles = new MysqlLawProfileStore(pool);
    const server = sessionFor('server-synthetic');
    await pool.execute(`INSERT INTO law_user_identity_links
      (issuer, subject, cpf_hash, cpf_last_four, organization_id, unit_id, linked_by_issuer, linked_by_subject)
      VALUES (?, ?, ?, '4725', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE cpf_hash = VALUES(cpf_hash)`,
    [issuer, server.subject, server.cpfHash, server.tenant.organizationId, server.tenant.unitId, issuer, server.subject]);
    await profiles.saveDisplayName(issuer, server.subject, server.tenant, 'Pessoa Sintética');
    expect(await profiles.read(server)).toEqual({ displayName: 'Pessoa Sintética', unitName: 'Synthetic Unit One', unitTimeZone: 'America/Bahia', userIdentifier: 'CPF •••• 4725' });
    expect(await profiles.read(sessionFor('server-synthetic', 'other-unit')))
      .toEqual({ displayName: null, unitName: 'Synthetic Unit Two', unitTimeZone: 'America/Bahia', userIdentifier: 'CPF •••• 4725' });
  });

  it('registers a CNJ once per unit, reuses it without overwriting, and fails closed for restricted secrecy', async () => {
    const processes = new ProcessService(pool);
    const cnj = '0000832-36.1997.8.19.0001';
    const server = sessionFor('server-synthetic');
    const created = await processes.createOrReuse(server, 'server', {
      cnj, defendantName: 'Réu sintético de integração', confidentialityLevel: 3,
    });
    const otherUnit = await processes.createOrReuse(sessionFor('server-synthetic', 'other-unit'), 'server', {
      cnj, defendantName: 'Réu de outra unidade', confidentialityLevel: 0,
    });
    const reused = await processes.createOrReuse(server, 'server', {
      cnj, defendantName: 'Nome alternativo ignorado', confidentialityLevel: 0,
    });
    expect(created.reused).toBe(false);
    expect(reused.reused).toBe(true);
    expect(reused.process).toEqual(created.process);
    expect(otherUnit.reused).toBe(false);
    expect(otherUnit.process.id).not.toBe(created.process.id);
    expect(await processes.findByCnj(server, 'server', cnj)).toEqual(created.process);
    expect(await processes.findByCnj(sessionFor('server-synthetic'), 'server', cnj)).toEqual(created.process);
    await expect(processes.findByCnj({ ...server, subject: 'other-server' }, 'server', cnj))
      .resolves.toBeNull();
    await expect(processes.createOrReuse({ ...server, subject: 'other-server' }, 'server', {
      cnj, defendantName: 'Acesso não autorizado', confidentialityLevel: 0,
    })).rejects.toBeInstanceOf(ProcessNotFoundError);

    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, 'other-server', ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'`, [issuer, server.tenant.organizationId, server.tenant.unitId]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
      VALUES (?, 'other-server', ?, ?, 'server', 'active') ON DUPLICATE KEY UPDATE role_code = 'server', status = 'active'`, [issuer, server.tenant.organizationId, server.tenant.unitId]);
    await mirrorProfile(pool, issuer, 'other-server', server.tenant.organizationId, server.tenant.unitId, 'server');
    const lead = sessionFor('lead-synthetic');
    await authorization.grantProcessInclusion(lead, created.process.id, 'other-server', null);
    expect(await processes.findByCnj({ ...server, subject: 'other-server' }, 'server', cnj)).not.toBeNull();
    await authorization.revokeProcessInclusion(lead, created.process.id, 'other-server');
    expect(await processes.findByCnj({ ...server, subject: 'other-server' }, 'server', cnj)).toBeNull();

    const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; event_data: { confidentialityLevel: number } }>>(`
      SELECT action_code, event_data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'process' AND resource_id = ?
      ORDER BY occurred_at
    `, [server.tenant.organizationId, server.tenant.unitId, created.process.id]);
    expect(events.map((event) => event.action_code)).toEqual(expect.arrayContaining([
      'process.inclusion.autogranted', 'process.created', 'process.content.accessed', 'process.reused',
      'process.content.accessed', 'process.inclusion.granted', 'process.inclusion.revoked',
    ]));
    expect(JSON.stringify(events)).not.toContain(cnj);
    expect(JSON.stringify(events)).not.toContain('Réu sintético de integração');
  });

  it('persists class, subjects and the five legal priorities with unit weights', async () => {
    const processes = new ProcessService(pool);
    const server = sessionFor('server-synthetic');
    const cnj = '0000001-34.2020.8.26.0050';
    const codes = ['child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence'] as const;
    for (const [index, code] of codes.entries()) {
      await pool.execute(`INSERT INTO law_legal_priority_weights (organization_id, unit_id, priority_code, weight)
        VALUES (?, ?, ?, ?)`, [server.tenant.organizationId, server.tenant.unitId, code, (index + 1) * 10]);
    }
    const { process: created } = await processes.createOrReuse(server, 'server', {
      cnj, defendantName: 'Réu sintético com prioridades', confidentialityLevel: 0,
      className: 'Classe sintética', subjects: ['Assunto B', 'Assunto A'], legalPriorities: [...codes],
    });
    expect(await processes.findByCnj(server, 'server', cnj)).toEqual(created);
    expect(created).toMatchObject({
      className: 'Classe sintética', subjects: ['Assunto B', 'Assunto A'],
      legalPriorities: codes.map((code, index) => ({ code, weight: (index + 1) * 10 })),
    });
    await expect(pool.execute(`INSERT INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
      VALUES (?, ?, ?, 'unknown')`, [server.tenant.organizationId, server.tenant.unitId, created.id]))
      .rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
  });

  it('initializes a task workflow only through the explicit action and keeps it unit scoped', async () => {
    const spaceId = 'empty-task-catalog-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'empty-task-catalog', 'Empty Task Catalog']);
    const catalog = new TaskCatalogService(pool);
    const lead = sessionFor('lead-synthetic');

    await catalog.initialize(lead, spaceId);
    const result = await catalog.read(lead, spaceId);
    expect(result.workflow?.stages.map((stage) => stage.code)).toEqual(['pending', 'in_progress', 'awaiting_signature', 'completed', 'cancelled']);
    expect(result.taskTypes).toMatchObject([{ code: 'task', defaultAssignmentMode: 'rule', defaultAssigneeSubject: null }]);
    const typeId = result.taskTypes[0]!.id;
    await catalog.setDefaultAssignee(lead, spaceId, typeId, 'server-synthetic');
    expect((await catalog.read(lead, spaceId)).taskTypes[0]?.defaultAssigneeSubject).toBe('server-synthetic');
    await expect(catalog.setDefaultAssignee(lead, spaceId, typeId, 'outsider-synthetic'))
      .rejects.toBeInstanceOf(InvalidDefaultAssigneeError);
    await expect(catalog.setDefaultAssignee(sessionFor('lead-synthetic', 'other-unit'), spaceId, typeId, null))
      .rejects.toBeInstanceOf(TaskTypeNotFoundError);
    const setStatus = (status: string) => pool.execute(`UPDATE law_user_unit_roles SET status = ?
      WHERE subject = 'server-synthetic' AND organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit'`, [status]);
    await setStatus('suspended');
    expect((await catalog.read(lead, spaceId)).taskTypes[0]?.defaultAssigneeSubject).toBeNull();
    await setStatus('active');
    await catalog.setDefaultAssignee(lead, spaceId, typeId, null);
    expect((await catalog.read(lead, spaceId)).taskTypes[0]?.defaultAssigneeSubject).toBeNull();
    await expect(catalog.initialize(lead, spaceId)).rejects.toBeInstanceOf(TaskCatalogAlreadyInitializedError);
    await expect(catalog.read(sessionFor('lead-synthetic', 'other-unit'), spaceId)).rejects.toBeInstanceOf(WorkSpaceNotFoundError);
  });

  it('registers and tracks a process expedition atomically and concludes it after every task is terminal', async () => {
    const spaceId = 'expedition-lifecycle-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'expedition-lifecycle', 'Expedition lifecycle']);
    const service = new ExpeditionService(pool);
    const server = sessionFor('server-synthetic');
    await service.initializeCatalog(server, spaceId);

    const expedition = await service.create(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', origin: 'Audiência', priority: 'high',
      determinationTitle: 'Intimar testemunha sintética',
      tasks: [{ title: 'Preparar intimação sintética', assigneeSubject: 'server-synthetic', dueAt: '2027-01-15T12:00:00.000Z' }],
    });
    expect(expedition).toMatchObject({ origin: 'Audiência', priority: 'high', stage: 'pending', tasks: [{ stage: 'pending' }] });
    expect(await service.list(server, 'server', spaceId)).toHaveLength(1);
    const lead = sessionFor('lead-synthetic');
    const colleague = sessionFor('other-server');
    expect(await service.get(colleague, 'server', spaceId, expedition.id)).toBeNull();
    await expect(service.transitionTask(colleague, 'server', spaceId, expedition.tasks[0]!.id, 'completed'))
      .rejects.toBeInstanceOf(ExpeditionItemNotFoundError);
    expect(await service.get(lead, 'lead', spaceId, expedition.id)).not.toBeNull();
    const setLevel = (level: number) => pool.execute(`UPDATE law_processes SET confidentiality_level = ?
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, [level, 'synthetic-org', 'synthetic-unit', expedition.processId]);
    await setLevel(1);
    expect(await service.get(server, 'administrator', spaceId, expedition.id)).toBeNull();
    expect(await service.list(server, 'administrator', spaceId)).toHaveLength(0);
    await setLevel(3);
    await service.transitionTask(server, 'server', spaceId, expedition.tasks[0]!.id, 'in_progress');
    expect(await service.get(server, 'server', spaceId, expedition.id))
      .toMatchObject({ stage: 'in_progress', determination: { stage: 'in_progress' } });
    await service.transitionTask(server, 'server', spaceId, expedition.tasks[0]!.id, 'completed');
    const completed = await service.get(server, 'server', spaceId, expedition.id);
    expect(completed?.stage).toBe('completed');
    expect(completed?.determination.stage).toBe('completed');
    expect(completed?.tasks[0]?.stage).toBe('completed');

    const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; actor_subject: string; event_data: unknown }>>(`
      SELECT action_code, actor_subject, event_data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_id IN (?, ?)
      ORDER BY occurred_at, event_id`, ['synthetic-org', 'synthetic-unit', expedition.id, expedition.tasks[0]!.id]);
    expect(events.map((event) => event.action_code)).toContain('work.expedition.created');
    expect(events.map((event) => event.action_code)).toContain('work.task.stage_changed');
    expect(events.map((event) => event.action_code)).toContain('work.expedition.completed');
    expect(events.every((event) => event.actor_subject === 'server-synthetic')).toBe(true);
    expect(JSON.stringify(events)).not.toContain('0000832-36.1997.8.19.0001');

    await setLevel(1);
    await expect(authorization.changeWorkAssignment(lead, expedition.tasks[0]!.id, 'lead-synthetic', true))
      .rejects.toBeInstanceOf(WorkItemClosedError);
    await setLevel(3);
  });

  it('publishes immutable template versions, snapshots expeditions, migrates explicitly, and creates standalone tasks', async () => {
    const spaceId = 'versioned-template-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'versioned-template', 'Versioned Template']);
    const service = new ExpeditionService(pool);
    const server = sessionFor('server-synthetic');
    await service.initializeCatalog(server, spaceId);
    const templateV1 = await service.createTemplate(server, spaceId, {
      name: 'Intimação de testemunha', tasks: [{ title: 'Preparar intimação', dueInDays: 3 }, { title: 'Aguardar devolução', dueInDays: 4, startsWithPrevious: true }],
    });
    expect(templateV1).toMatchObject({ currentVersion: 1, versions: [{ number: 1, tasks: [{ dueInDays: 3 }, { dueInDays: 4 }] }] });
    const expedition = await service.createFromTemplate(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', origin: 'Audiência', priority: 'medium',
      determinationTitle: 'Cumprir determinação', templateId: templateV1.id,
      assigneeSubjects: ['server-synthetic', 'server-synthetic'],
    });
    // The days count from the creation: three calendar days after the instant of the call.
    const createdMs = Date.now();
    // Se o vencimento cair em fim de semana, passa para a segunda-feira (REI-717): de zero a dois dias inteiros depois.
    const drift = Date.parse(expedition.tasks[0]!.dueAt) - (createdMs + 3 * 86_400_000);
    const shiftedDays = Math.round(drift / 86_400_000);
    expect(shiftedDays).toBeGreaterThanOrEqual(0);
    expect(shiftedDays).toBeLessThanOrEqual(2);
    expect(Math.abs(drift - shiftedDays * 86_400_000)).toBeLessThan(60_000);
    const [root] = await pool.execute<Array<RowDataPacket & { source_template_id: string; source_template_version: number }>>(`SELECT
      source_template_id, source_template_version FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
    ['synthetic-org', 'synthetic-unit', expedition.id]);
    expect(root[0]).toMatchObject({ source_template_id: templateV1.id, source_template_version: 1 });
    await service.transitionTask(server, 'server', spaceId, expedition.tasks[0]!.id, 'in_progress');
    await service.transitionTask(server, 'server', spaceId, expedition.tasks[0]!.id, 'completed');
    const templateV2 = await service.publishTemplateVersion(server, spaceId, templateV1.id, [
      { title: 'Preparar intimação revisada', dueInDays: 5 }, { title: 'Confirmar recebimento', dueInDays: 8 },
    ]);
    expect(templateV2).toMatchObject({ currentVersion: 2, versions: [
      { number: 1, tasks: [{ title: 'Preparar intimação', dueInDays: 3 }, { title: 'Aguardar devolução' }] },
      { number: 2, tasks: [{ title: 'Preparar intimação revisada' }, { title: 'Confirmar recebimento' }] },
    ] });
    // Em sequência, ela continua como nasceu; a migração serve às expedições anteriores.
    expect(await service.openExpeditionsOnOlderVersion(server, 'server', spaceId, templateV1.id)).toEqual([]);
    await expect(service.migrateExpedition(server, 'server', spaceId, expedition.id, templateV1.id)).rejects.toBeInstanceOf(ExpeditionInvalidStateError);
    await beforeSequence(expedition.id);
    const pending = await service.openExpeditionsOnOlderVersion(server, 'server', spaceId, templateV1.id);
    expect(pending).toEqual([{ id: expedition.id, processCnj: '0000832-36.1997.8.19.0001', version: 1, tasks: [
      { position: 1, title: 'Preparar intimação', dueInDays: 3, done: true },
      { position: 2, title: 'Aguardar devolução', dueInDays: 4, done: false },
    ] }]);
    await service.migrateExpedition(server, 'server', spaceId, expedition.id, templateV1.id);
    expect(await service.openExpeditionsOnOlderVersion(server, 'server', spaceId, templateV1.id)).toEqual([]);
    expect(await service.openExpeditionsOnOlderVersion(server, 'server', spaceId, '00000000-0000-4000-8000-000000000000')).toBeNull();
    const afterMigration = await service.get(server, 'server', spaceId, expedition.id);
    expect(afterMigration?.tasks).toHaveLength(2);
    expect(afterMigration?.tasks[0]?.stage).toBe('completed');
    expect(bare(afterMigration!.tasks[0]!.title)).toBe('Preparar intimação');
    expect(afterMigration?.tasks[0]?.title).toMatch(/^TAR\d{16} - /);
    expect(afterMigration?.tasks[1]).toMatchObject({ title: expect.stringMatching(/^TAR\d{16} - Confirmar recebimento$/), stage: 'pending' });
    const [snapshots] = await pool.execute<Array<RowDataPacket & { template_version_number: number; due_in_days: number }>>(`SELECT
      template_version_number, due_in_days FROM law_expedition_task_snapshots WHERE organization_id = ? AND unit_id = ? AND expedition_id = ?
      ORDER BY template_version_number, template_position`, ['synthetic-org', 'synthetic-unit', expedition.id]);
    expect(snapshots.map((snapshot) => Number(snapshot.template_version_number))).toEqual([1, 1, 2, 2]);
    await service.transitionTask(server, 'server', spaceId, afterMigration!.tasks[1]!.id, 'completed');
    await service.migrateExpedition(server, 'server', spaceId, expedition.id, templateV1.id);
    await service.publishTemplateVersion(server, spaceId, templateV1.id, [{ title: 'Tarefa posterior', dueInDays: 1 }]);
    await expect(service.migrateExpedition(server, 'server', spaceId, expedition.id, templateV1.id)).rejects.toBeInstanceOf(ExpeditionClosedError);

    const standalone = await service.createStandaloneTask(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', title: 'Tarefa avulsa', assigneeSubject: 'server-synthetic', dueAt: '2027-02-01T12:00:00.000Z',
    });
    expect(standalone).toMatchObject({ expeditionId: null, title: 'Tarefa avulsa', stage: 'pending' });
    const [row] = await pool.execute<Array<RowDataPacket & { parent_item_id: string | null }>>(`SELECT parent_item_id FROM law_work_items
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id = ?`,
    ['synthetic-org', 'synthetic-unit', spaceId, standalone.id]);
    expect(row[0]?.parent_item_id).toBeNull();

    await expect(service.archiveOrDeleteTemplate(server, spaceId, templateV1.id, true)).rejects.toBeInstanceOf(ExpeditionTemplateInUseError);
    expect((await service.getTemplate(server, spaceId, templateV1.id))?.status).toBe('archived');
  });

  it('advances standalone tasks sequentially with actor history and enforces process visibility', async () => {
    const spaceId = 'standalone-task-stages-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'standalone-task-stages', 'Standalone Task Stages']);
    const service = new ExpeditionService(pool);
    const server = sessionFor('server-synthetic');
    await service.initializeCatalog(server, spaceId);
    const task = await service.createStandaloneTask(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', title: 'Tarefa sequencial', assigneeSubject: 'server-synthetic', dueAt: '2027-03-01T12:00:00.000Z',
    });
    await service.transitionTask(server, 'server', spaceId, task.id, 'in_progress');
    await expect(service.transitionTask(server, 'server', spaceId, task.id, 'pending')).rejects.toBeInstanceOf(ExpeditionInvalidStateError);
    await service.transitionTask(server, 'server', spaceId, task.id, 'completed');
    expect(await service.taskStageHistory(server, 'server', spaceId, task.id)).toMatchObject([
      { fromStage: 'pending', toStage: 'in_progress', actorSubject: 'server-synthetic' },
      { fromStage: 'in_progress', toStage: 'completed', actorSubject: 'server-synthetic' },
    ]);
    await pool.execute(`UPDATE law_processes SET confidentiality_level = 3
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, ['synthetic-org', 'synthetic-unit', task.processId]);
    const colleague = sessionFor('other-server');
    expect(await service.taskStageHistory(colleague, 'server', spaceId, task.id)).toBeNull();
    await expect(service.transitionTask(colleague, 'server', spaceId, task.id, 'completed')).rejects.toBeInstanceOf(ExpeditionItemNotFoundError);
    expect(await service.taskStageHistory(sessionFor('lead-synthetic'), 'lead', spaceId, task.id)).toHaveLength(2);
    await pool.execute(`UPDATE law_processes SET confidentiality_level = 0
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, ['synthetic-org', 'synthetic-unit', task.processId]);
  });

  it('propagates task progress to the expedition with history', async () => {
    const spaceId = 'expedition-propagation-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'expedition-propagation', 'Expedition Propagation']);
    const service = new ExpeditionService(pool);
    const server = sessionFor('server-synthetic');
    await service.initializeCatalog(server, spaceId);
    const task = { assigneeSubject: 'server-synthetic', dueAt: '2027-04-01T12:00:00.000Z' };
    const expedition = await service.create(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', origin: 'Audiência', priority: 'low', determinationTitle: 'Cumprir em partes',
      tasks: [{ ...task, title: 'Primeira' }, { ...task, title: 'Segunda' }, { ...task, title: 'Terceira' }],
    });
    const taskId = (title: string) => expedition.tasks.find((item) => bare(item.title) === title)!.id;
    const read = () => service.get(server, 'server', spaceId, expedition.id);

    await service.cancel(server, 'server', spaceId, taskId('Primeira'), 'Duplicada', false);
    expect(await read()).toMatchObject({ stage: 'pending', determination: { stage: 'pending' } });
    await service.transitionTask(server, 'server', spaceId, taskId('Segunda'), 'completed');
    expect(await read()).toMatchObject({ stage: 'in_progress', determination: { stage: 'in_progress' } });
    await service.cancel(server, 'server', spaceId, taskId('Terceira'), 'Sem objeto', false);
    expect(await read()).toMatchObject({ stage: 'completed', determination: { stage: 'completed' } });

    const [history] = await pool.execute<Array<RowDataPacket & { work_item_id: string; count: number }>>(`SELECT work_item_id, COUNT(*) AS count
      FROM law_work_item_stage_history WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id IN (?, ?)
      GROUP BY work_item_id`, ['synthetic-org', 'synthetic-unit', spaceId, expedition.id, expedition.determination.id]);
    expect(history.map((row) => Number(row.count))).toEqual([2]);
  });

  it('lists tasks without leaking hidden ones into rows, search, totals, counters, progress or pages', async () => {
    const spaceId = 'task-listing-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'task-listing', 'Task Listing']);
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, 'admin-synthetic', 'synthetic-org', 'synthetic-unit', 'active')`, [issuer]);
    await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
      VALUES (?, 'admin-synthetic', 'synthetic-org', 'synthetic-unit', 'administrator', 'active')`, [issuer]);
    await mirrorProfile(pool, issuer, 'admin-synthetic', 'synthetic-org', 'synthetic-unit', 'administrator');
    const server = sessionFor('server-synthetic');
    const lead = sessionFor('lead-synthetic');
    const colleague = sessionFor('other-server');
    const admin = sessionFor('admin-synthetic');
    const processes = new ProcessService(pool);
    const [openCnj, reservedCnj, secretCnj] = ['9000001', '9000002', '9000003'].map(syntheticCnj) as [string, string, string];
    for (const [cnj, level] of [[openCnj, 0], [reservedCnj, 1], [secretCnj, 3]] as const) {
      await processes.createOrReuse(server, 'server', {
        cnj, defendantName: 'Réu sintético da listagem', confidentialityLevel: level, legalPriorities: level === 0 ? ['elderly'] : [],
      });
    }
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(server, spaceId);
    const past = '2020-01-10T12:00:00.000Z';
    const future = '2099-01-10T12:00:00.000Z';
    const open = await expeditions.create(server, 'server', spaceId, {
      processCnj: openCnj, origin: 'Audiência', priority: 'high', determinationTitle: 'Determinação aberta',
      tasks: [
        { title: 'Aberta vencida', assigneeSubject: 'server-synthetic', dueAt: past },
        { title: 'Aberta futura 100%', assigneeSubject: 'lead-synthetic', dueAt: future },
      ],
    }, undefined, { type: 'Intimação', number: '118/2026', recipient: 'Testemunha Sintética', fulfillmentSector: 'Cartório', plannedSendDate: '2026-12-12' });
    await expeditions.create(server, 'server', spaceId, {
      processCnj: secretCnj, origin: 'Audiência', priority: 'low', determinationTitle: 'Determinação sigilosa',
      tasks: [{ title: 'Sigilosa vencida', assigneeSubject: 'server-synthetic', dueAt: past }],
    });
    await expeditions.createStandaloneTask(server, 'server', spaceId, {
      processCnj: reservedCnj, title: 'Avulsa reservada', assigneeSubject: 'server-synthetic', dueAt: future,
    });
    await new MysqlLawProfileStore(pool).saveDisplayName(issuer, 'lead-synthetic', lead.tenant, 'Chefia Sintética');
    const listing = new WorkListingService(pool);

    const forServer = await listing.listTasks(server, 'server', spaceId, {});
    expect(forServer.total).toBe(4);
    // Groups follow their highest score: the overdue ones come before the standalone task due in the future.
    expect(forServer.items.map((item) => bare(item.title))).toEqual(['Aberta vencida', 'Aberta futura 100%', 'Sigilosa vencida', 'Avulsa reservada']);
    expect(forServer.items[3]).toMatchObject({ expeditionId: null, confidentialityLevel: 1 });
    expect(forServer.quickCounts).toEqual({ mine: 3, overdue: 2, dueToday: 0, pendingConfirmation: 0 });

    const forColleague = await listing.listTasks(colleague, 'server', spaceId, {});
    expect(forColleague.items.map((item) => bare(item.title))).toEqual(['Aberta vencida', 'Aberta futura 100%', 'Avulsa reservada']);
    expect(forColleague).toMatchObject({ total: 3, visibleTotal: 3, quickCounts: { mine: 0, overdue: 1, dueToday: 0 } });
    expect(forColleague.groups).toMatchObject([
      { expeditionId: open.id, title: 'Determinação aberta', total: 2, overdue: 1, progress: 0 },
      { expeditionId: null, total: 1, overdue: 0 },
    ]);
    expect(forColleague.items[0]).toMatchObject({
      cnj: openCnj, priority: 'high', legalPriorities: ['elderly'], dueStatus: 'overdue',
      stage: { code: 'pending' }, nextStages: [{ code: 'in_progress' }, { code: 'completed' }],
    });

    // The lead reads every grade.
    expect((await listing.listTasks(lead, 'lead', spaceId, {})).total).toBe(4);

    const forAdmin = await listing.listTasks(admin, 'administrator', spaceId, {});
    expect(forAdmin.items.map((item) => bare(item.title))).toEqual(['Aberta vencida', 'Aberta futura 100%']);

    // The expedition view hides the same processes and shows where the delays are.
    const expeditionsForServer = await listing.listExpeditions(server, 'server', spaceId, {});
    expect(expeditionsForServer.items.map((item) => bare(item.title))).toEqual(['Determinação aberta', 'Determinação sigilosa']);
    const expeditionsForLead = await listing.listExpeditions(colleague, 'server', spaceId, {});
    expect(expeditionsForLead).toMatchObject({ total: 1, visibleTotal: 1, quickCounts: { mine: 0, overdue: 1, pendingConfirmation: 0 } });
    expect(expeditionsForLead.items[0]).toMatchObject({
      id: open.id, cnj: openCnj, origin: 'Audiência', priority: 'high', tasks: 2, completed: 0, overdue: 1, progress: 0, nextDueAt: past,
    });
    expect(await listing.listExpeditions(colleague, 'server', spaceId, { q: 'sigilosa' })).toMatchObject({ total: 0, items: [] });
    // REI-680: o documento emitido aparece na lista e no detalhe, e a busca o encontra.
    const documentRow = { type: 'Intimação', number: '118/2026', recipient: 'Testemunha Sintética', fulfillmentSector: 'Cartório', plannedSendDate: '2026-12-12' };
    expect(expeditionsForServer.items.find((item) => item.id === open.id)?.document).toEqual(documentRow);
    expect(expeditionsForServer.items.filter((item) => item.id !== open.id).every((item) => item.document === null)).toBe(true);
    expect(await expeditions.get(server, 'server', spaceId, open.id)).toMatchObject({ document: documentRow });
    expect(await listing.listExpeditions(server, 'server', spaceId, { q: 'Testemunha' })).toMatchObject({ total: 1 });
    expect(await listing.listExpeditions(server, 'server', spaceId, { q: '118/2026' })).toMatchObject({ total: 1 });
    expect(await listing.listExpeditions(server, 'server', spaceId, { due: 'overdue', priority: 'low', sort: 'created' }))
      .toMatchObject({ total: 1, items: [{ title: 'Determinação sigilosa' }] });
    expect((await listing.listTasks(colleague, 'server', spaceId, { dueFrom: '2020-01-10', dueTo: '2020-01-10' })).items.map((item) => bare(item.title)))
      .toEqual(['Aberta vencida']);
    expect((await listing.listTasks(server, 'server', spaceId, { sort: 'due' })).items.map((item) => bare(item.title)).slice(0, 2))
      .toEqual(['Aberta vencida', 'Aberta futura 100%']);
    expect(forAdmin).toMatchObject({ total: 2, visibleTotal: 2 });

    for (const hidden of ['Sigilosa', secretCnj, secretCnj.replace(/\D/g, '')]) {
      expect(await listing.listTasks(colleague, 'server', spaceId, { q: hidden })).toMatchObject({ total: 0, items: [], groups: [] });
    }
    expect((await listing.listTasks(colleague, 'server', spaceId, { q: openCnj })).total).toBe(2);
    expect((await listing.listTasks(colleague, 'server', spaceId, { q: 'chefia sint' })).items[0]?.assignee)
      .toEqual({ subject: 'lead-synthetic', displayName: 'Chefia Sintética' });
    // Wildcards in the search are literal text.
    expect((await listing.listTasks(colleague, 'server', spaceId, { q: '100%' })).total).toBe(1);
    expect((await listing.listTasks(colleague, 'server', spaceId, { q: '_' })).total).toBe(0);

    const secondPage = await listing.listTasks(colleague, 'server', spaceId, { page: 2, pageSize: 2 });
    expect(secondPage.items.map((item) => bare(item.title))).toEqual(['Avulsa reservada']);
    expect(secondPage.groups).toMatchObject([{ expeditionId: null, total: 1, overdue: 0 }]);

    await expeditions.transitionTask(server, 'server', spaceId, open.tasks.find((task) => bare(task.title) === 'Aberta vencida')!.id, 'completed');
    const filtered = await listing.listTasks(colleague, 'server', spaceId, { stage: 'pending', priority: 'high' });
    expect(filtered.groups).toMatchObject([{ total: 1, overdue: 0, progress: 50 }]);
    expect((await listing.listTasks(colleague, 'server', spaceId, { mine: true })).total).toBe(0);

    await expect(listing.listTasks(sessionFor('lead-synthetic', 'other-unit'), 'lead', spaceId, {}))
      .rejects.toBeInstanceOf(ListingWorkspaceNotFoundError);
    expect((await listing.listWorkspaces(sessionFor('lead-synthetic', 'other-unit'))).map((space) => space.id))
      .not.toContain(spaceId);
    // Named members come first, in name order; the secrecy regression above also
    // added another active server in this unit, so it remains a listed member.
    expect((await listing.listMembers(lead, spaceId)).map((member) => member.subject))
      .toEqual(['lead-synthetic', 'server-synthetic', 'admin-synthetic', 'other-server']);
  });

  it('orders by the weights of the unit, caps legal priorities and breaks ties by creation', async () => {
    const spaceId = 'task-ordering-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'task-ordering', 'Task Ordering']);
    const lead = sessionFor('lead-synthetic');
    const processes = new ProcessService(pool);
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const cases = [
      ['Sem prioridade', '9100001', []],
      ['Uma prioridade', '9100002', ['elderly']],
      ['Várias prioridades', '9100003', ['elderly', 'detained_defendant']],
      ['Acima do teto', '9100004', ['child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence']],
      ['Sem prioridade, mais nova', '9100005', []],
    ] as const;
    for (const [title, sequence, legalPriorities] of cases) {
      const cnj = syntheticCnj(sequence);
      await processes.createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da ordenação', confidentialityLevel: 0, legalPriorities: [...legalPriorities] });
      await expeditions.createStandaloneTask(lead, 'lead', spaceId, {
        processCnj: cnj, title, assigneeSubject: 'server-synthetic', dueAt: '2099-01-10T12:00:00.000Z',
      });
    }
    const weights = new OrderingWeightsService(pool);
    const none = { low: 0, medium: 0, high: 0, urgent: 0, critical: 0 };
    const configured = {
      overdue: 1000, overduePerDay: 10, overdueDaysCap: 60, dueToday: 600, upcoming: 5,
      taskPriority: { ...none, medium: 7 }, expeditionPriority: none, agePerDay: 1, ageDaysCap: 180, legalPriorityCap: 350,
      legalPriorities: { child_or_adolescent: 100, person_with_disability: 100, elderly: 100, detained_defendant: 200, detained_elsewhere: 0, domestic_violence: 100 },
    };
    await weights.save(lead, configured);
    expect(await weights.read(lead)).toEqual(configured);
    expect((await weights.read(sessionFor('lead-synthetic', 'other-unit'))).legalPriorityCap).not.toBe(350);

    const listed = await new WorkListingService(pool).listTasks(lead, 'lead', spaceId, {});
    expect(listed.items.map((item) => [item.title, item.ranking.score])).toEqual([
      ['Acima do teto', 362], ['Várias prioridades', 312], ['Uma prioridade', 112],
      ['Sem prioridade', 12], ['Sem prioridade, mais nova', 12],
    ]);
    expect(listed.items[0]?.ranking.criteria).toEqual([
      { code: 'upcoming', points: 5 },
      { code: 'legal_priorities', points: 350, uncappedPoints: 600, cap: 350 },
      { code: 'task_priority', points: 7, level: 'medium' },
    ]);
    expect(listed.items[3]?.ranking.criteria.map((criterion) => criterion.code)).toEqual(['upcoming', 'task_priority']);

    // Calendar days, both overdue and since creation, are counted by the database in the unit's time zone.
    const overdueId = listed.items[3]!.id;
    await pool.execute(`UPDATE law_work_items SET due_at = ?, created_at = ? WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
      [new Date('2026-12-01T12:00:00.000Z'), new Date('2026-11-28T12:00:00.000Z'), 'synthetic-org', 'synthetic-unit', overdueId]);
    const later = await new WorkListingService(pool, () => new Date('2026-12-04T12:00:00.000Z')).listTasks(lead, 'lead', spaceId, {});
    expect(later.items[0]?.ranking).toEqual({
      score: 1043,
      criteria: [
        { code: 'overdue', points: 1030, days: 3 },
        { code: 'task_priority', points: 7, level: 'medium' },
        { code: 'age', points: 6, days: 6 },
      ],
    });

    const [events] = await pool.execute<Array<RowDataPacket & { actor_subject: string }>>(`SELECT actor_subject FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND action_code = 'work.ordering_weights.changed'`, ['synthetic-org', 'synthetic-unit']);
    expect(events.map((event) => event.actor_subject)).toEqual(['lead-synthetic']);
    const [recorded] = await pool.execute<Array<RowDataPacket & { data: unknown }>>(`SELECT event_data AS data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND action_code = 'work.ordering_weights.changed'`, ['synthetic-org', 'synthetic-unit']);
    const data = typeof recorded[0]!.data === 'string' ? JSON.parse(recorded[0]!.data) : recorded[0]!.data;
    expect(data.previous).toHaveProperty('legalPriorities');
  });

  it('indicates the assignee by rule, waits for the lead and lets the indicated person start', async () => {
    const spaceId = 'rule-allocation-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'rule-allocation', 'Rule Allocation']);
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const cnj = syntheticCnj('9200001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da regra', confidentialityLevel: 0 });
    const task = { processCnj: cnj, dueAt: '2099-01-10T12:00:00.000Z' };
    await expect(expeditions.createStandaloneTask(lead, 'lead', spaceId, { ...task, title: 'Sem regra' }))
      .rejects.toBeInstanceOf(ExpeditionAssigneeNotFoundError);

    const [types] = await pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT item_type_id AS id FROM law_work_item_types
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND code = 'task'`, ['synthetic-org', 'synthetic-unit', spaceId]);
    await new TaskCatalogService(pool).setDefaultAssignee(lead, spaceId, types[0]!.id, 'server-synthetic');
    const indicated = await expeditions.createStandaloneTask(lead, 'lead', spaceId, { ...task, title: 'Pela regra' });
    const manual = await expeditions.createStandaloneTask(lead, 'lead', spaceId, { ...task, title: 'Manual', assigneeSubject: 'server-synthetic' });
    expect(indicated.assigneeSubject).toBe('server-synthetic');

    const listing = new WorkListingService(pool);
    const waiting = await listing.listTasks(server, 'server', spaceId, { pending: true });
    expect(waiting.items.map((item) => [item.id, item.assignmentPending])).toEqual([[indicated.id, true]]);
    expect(waiting.quickCounts.pendingConfirmation).toBe(1);

    // Quem começa a tarefa indicada não precisa mais ser confirmado (Jorge, 24/12/2026).
    const started = await expeditions.createStandaloneTask(lead, 'lead', spaceId, { ...task, title: 'Iniciada' });
    await expeditions.transitionTask(server, 'server', spaceId, started.id, 'in_progress');
    expect((await listing.listTasks(server, 'server', spaceId, { pending: true })).items.map((item) => item.id)).toEqual([indicated.id]);

    const stored = async (id: string) => (await pool.execute<Array<RowDataPacket & { origin: string; pending: number }>>(
      `SELECT assignment_origin AS origin, assignment_pending AS pending FROM law_work_items WHERE organization_id = ? AND unit_id = ? AND work_item_id = ?`,
      ['synthetic-org', 'synthetic-unit', id]))[0][0]!;
    await authorization.changeWorkAssignment(lead, indicated.id, 'server-synthetic', false);
    expect(await stored(indicated.id)).toEqual({ origin: 'rule', pending: 1 });
    await authorization.changeWorkAssignment(lead, indicated.id, 'server-synthetic', true);
    expect(await stored(indicated.id)).toEqual({ origin: 'rule', pending: 0 });
    expect(await stored(manual.id)).toEqual({ origin: 'manual', pending: 0 });

    const replaced = await expeditions.createStandaloneTask(lead, 'lead', spaceId, { ...task, title: 'Substituída' });
    await authorization.changeWorkAssignment(lead, replaced.id, 'lead-synthetic', false);
    expect(await stored(replaced.id)).toEqual({ origin: 'manual', pending: 0 });
    await expect(authorization.changeWorkAssignment(server, indicated.id, 'server-synthetic', true))
      .rejects.toBeInstanceOf(AuthorizationDeniedError);
  });

  it('applies only the active allocation rule and keeps the history of its changes', async () => {
    const spaceId = 'allocation-rules-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'allocation-rules', 'Allocation Rules']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const cnj = syntheticCnj('9300001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético das regras', confidentialityLevel: 0 });
    const rules = new AllocationRuleService(pool);
    const taskTypeId = (await rules.list(lead, spaceId)).taskTypes[0]!.id;
    const create = (title: string) => expeditions.createStandaloneTask(lead, 'lead', spaceId, { processCnj: cnj, title, dueAt: '2099-01-10T12:00:00.000Z' });

    await expect(rules.create(lead, spaceId, { taskTypeId, criterion: 'user', assigneeSubject: 'nobody-synthetic' }))
      .rejects.toBeInstanceOf(InvalidAllocationRuleError);
    const rule = await rules.create(lead, spaceId, { taskTypeId, criterion: 'user', assigneeSubject: 'lead-synthetic' });
    expect((await create('Por pessoa')).assigneeSubject).toBe('lead-synthetic');
    await expect(rules.create(lead, spaceId, { taskTypeId, criterion: 'role', role: 'server' }))
      .rejects.toBeInstanceOf(AllocationRuleConflictError);

    await rules.setActive(lead, spaceId, rule.id, false);
    // The default assignee of the type does not bring back a deactivated rule.
    await new TaskCatalogService(pool).setDefaultAssignee(lead, spaceId, taskTypeId, 'server-synthetic');
    await expect(create('Regra desativada')).rejects.toBeInstanceOf(ExpeditionAssigneeNotFoundError);

    await rules.update(lead, spaceId, rule.id, { taskTypeId, criterion: 'role', role: 'server' });
    await rules.setActive(lead, spaceId, rule.id, true);
    // The allocator selects the member with the lightest open-task queue; other-server is idle here.
    expect((await create('Por função')).assigneeSubject).toBe('other-server');

    expect((await rules.history(lead, spaceId, rule.id)).map((change) => change.action).sort())
      .toEqual(['activated', 'created', 'deactivated', 'updated']);
    expect((await rules.list(sessionFor('lead-synthetic'), spaceId)).rules).toHaveLength(1);
    await expect(rules.list(sessionFor('lead-synthetic', 'other-unit'), spaceId)).rejects.toThrow();
  });

  it('allocates by lottery or on execution, records the draw and never overrides a settled assignee', async () => {
    const spaceId = 'allocation-engine-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'allocation-engine', 'Allocation Engine']);
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const newcomers = ['lottery-a-synthetic', 'lottery-b-synthetic'];
    for (const subject of newcomers) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
        VALUES (?, ?, 'synthetic-org', 'synthetic-unit', 'active')`, [issuer, subject]);
      await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status)
        VALUES (?, ?, 'synthetic-org', 'synthetic-unit', 'server', 'active')`, [issuer, subject]);
      await mirrorProfile(pool, issuer, subject, 'synthetic-org', 'synthetic-unit', 'server');
    }
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processes = new ProcessService(pool);
    const openCnj = syntheticCnj('9400001');
    const secretCnj = syntheticCnj('9400002');
    await processes.createOrReuse(lead, 'lead', { cnj: openCnj, defendantName: 'Réu sintético da alocação', confidentialityLevel: 0 });
    await processes.createOrReuse(lead, 'lead', { cnj: secretCnj, defendantName: 'Réu sintético reservado', confidentialityLevel: 3 });
    const create = (title: string, processCnj: string, allocation: 'rule' | 'lottery' | 'self_claim') =>
      expeditions.createStandaloneTask(lead, 'lead', spaceId, { processCnj, title, dueAt: '2099-01-10T12:00:00.000Z', allocation });
    const allocations = new AllocationService(pool);
    const snapshotOf = async (session: LawSession) => {
      const snapshot = (await authorization.resolve(session))!;
      return { ...snapshot, policies: { ...snapshot.policies, assignment_changes_enabled: true } };
    };
    const leadAccess = await snapshotOf(lead);
    const serverAccess = await snapshotOf(server);
    const stored = async (id: string) => (await pool.execute<RowDataPacket[]>(`SELECT assignee_subject AS subject,
      assignment_origin AS origin, assignment_pending AS pending FROM law_work_items WHERE work_item_id = ?`, [id]))[0][0]!;

    const claimed = await create('Para assumir', openCnj, 'self_claim');
    expect(claimed.assigneeSubject).toBeNull();
    await expect(allocations.allocate(server, serverAccess, spaceId, claimed.id, 'lottery')).rejects.toBeInstanceOf(AllocationNotAllowedError);
    expect(await allocations.allocate(server, serverAccess, spaceId, claimed.id, 'self_claim'))
      .toEqual({ assigneeSubject: 'server-synthetic', origin: 'self_claim', pending: false });
    await expect(allocations.allocate(lead, leadAccess, spaceId, claimed.id, 'self_claim')).rejects.toBeInstanceOf(AlreadyAllocatedError);
    await expect(allocations.allocate(lead, leadAccess, spaceId, claimed.id, 'lottery')).rejects.toBeInstanceOf(AlreadyAllocatedError);

    // REI-671: self_claim pode reclamar responsável alheio só com a política persistida.
    const reclaimable = await expeditions.createStandaloneTask(lead, 'lead', spaceId, {
      processCnj: openCnj, title: 'Reclamável com política', dueAt: '2099-01-10T12:00:00.000Z',
      assigneeSubject: 'server-synthetic', allowSelfClaimWhenAllocated: true,
    });
    expect(await allocations.allocate(lead, leadAccess, spaceId, reclaimable.id, 'self_claim'))
      .toEqual({ assigneeSubject: 'lead-synthetic', origin: 'self_claim', pending: false });
    expect(await stored(reclaimable.id)).toMatchObject({ subject: 'lead-synthetic', origin: 'self_claim', pending: 0 });
    const [listed] = await pool.execute<RowDataPacket[]>(
      `SELECT allow_self_claim_when_allocated AS flag FROM law_work_items WHERE work_item_id = ?`,
      [reclaimable.id],
    );
    expect(Boolean(listed[0]!.flag)).toBe(true);

    // REI-672: pontuação da tarefa persiste em law_work_item_production_values.
    const scored = await expeditions.createStandaloneTask(lead, 'lead', spaceId, {
      processCnj: openCnj, title: 'Com pontuação', dueAt: '2099-01-10T12:00:00.000Z',
      allocation: 'self_claim', taskPoints: 4,
    });
    expect(scored.taskPoints).toBe(4);
    const [points] = await pool.execute<RowDataPacket[]>(
      `SELECT task_points AS taskPoints FROM law_work_item_production_values WHERE work_item_id = ?`,
      [scored.id],
    );
    expect(Number(points[0]!.taskPoints)).toBe(4);
    const defaulted = await expeditions.createStandaloneTask(lead, 'lead', spaceId, {
      processCnj: openCnj, title: 'Pontuação padrão', dueAt: '2099-01-10T12:00:00.000Z', allocation: 'self_claim',
    });
    expect(defaulted.taskPoints).toBe(1);

    const executed = await create('Para executar', openCnj, 'self_claim');
    await expeditions.transitionTask(server, 'server', spaceId, executed.id, 'in_progress', true);
    expect(await stored(executed.id)).toMatchObject({ subject: 'server-synthetic', origin: 'self_claim', pending: 0 });

    const frozen = await create('Com atribuições travadas', openCnj, 'self_claim');
    await expeditions.transitionTask(server, 'server', spaceId, frozen.id, 'in_progress', false);
    expect(await stored(frozen.id)).toMatchObject({ subject: null, origin: null });

    // The two newcomers hold nothing, so they tie ahead of whoever already has work.
    const drawn = await create('Para sortear', openCnj, 'self_claim');
    const result = await allocations.allocate(lead, leadAccess, spaceId, drawn.id, 'lottery');
    expect(newcomers).toContain(result.assigneeSubject);
    expect(result).toMatchObject({ origin: 'lottery', pending: true });
    const [events] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE action_code = 'work.allocation.lottery' AND resource_id = ?`, [drawn.id]);
    const data = (typeof events[0]!.data === 'string' ? JSON.parse(events[0]!.data as string) : events[0]!.data) as {
      draw: { seed: string; candidates: { subject: string; openTasks: number }[] };
    };
    expect(data.draw.candidates.filter((candidate) => candidate.openTasks === 0).map((candidate) => candidate.subject).sort()).toEqual(newcomers);
    expect(drawByDemand(data.draw.candidates, data.draw.seed)).toBe(result.assigneeSubject);

    // At creation the other newcomer is now the only one without work.
    const born = await create('Sorteada ao nascer', openCnj, 'lottery');
    expect(born.assigneeSubject).toBe(newcomers.find((subject) => subject !== result.assigneeSubject));
    expect(await stored(born.id)).toMatchObject({ origin: 'lottery', pending: 1 });

    expect(await allocations.allocate(lead, leadAccess, spaceId, drawn.id, 'open'))
      .toEqual({ assigneeSubject: null, origin: null, pending: false });
    await expect(allocations.allocate(lead, leadAccess, spaceId, drawn.id, 'rule')).rejects.toBeInstanceOf(NoAllocationCandidateError);

    const secret = await create('Reservada', secretCnj, 'self_claim');
    // Grade 2–5 processes take only who was included in them, in the draw as in the request.
    await expect(allocations.allocate(server, serverAccess, spaceId, secret.id, 'self_claim')).rejects.toBeInstanceOf(AllocationItemNotFoundError);
    await expect(allocations.allocate(lead, leadAccess, spaceId, secret.id, 'lottery')).rejects.toBeInstanceOf(NoAllocationCandidateError);
    await expect(create('Reservada ao nascer', secretCnj, 'lottery')).rejects.toBeInstanceOf(ExpeditionAssigneeNotFoundError);
    const [secretProcess] = await pool.execute<Array<RowDataPacket & { id: string }>>(`SELECT process_id AS id FROM law_work_items
      WHERE work_item_id = ?`, [secret.id]);
    const secretRules = new AllocationRuleService(pool);
    const secretType = (await secretRules.list(lead, spaceId)).taskTypes[0]!.id;
    const outsider = await secretRules.create(lead, spaceId, { taskTypeId: secretType, criterion: 'user', assigneeSubject: newcomers[1]! });
    await expect(allocations.allocate(lead, leadAccess, spaceId, secret.id, 'rule')).rejects.toBeInstanceOf(NoAllocationCandidateError);
    await authorization.grantProcessInclusion(lead, secretProcess[0]!.id, newcomers[0]!, null);
    expect(await allocations.allocate(lead, leadAccess, spaceId, secret.id, 'lottery'))
      .toMatchObject({ assigneeSubject: newcomers[0], origin: 'lottery' });
    // By role, whoever has less work but no inclusion is passed over.
    await secretRules.update(lead, spaceId, outsider.id, { taskTypeId: secretType, criterion: 'role', role: 'server' });
    await allocations.allocate(lead, leadAccess, spaceId, secret.id, 'open');
    expect(await allocations.allocate(lead, leadAccess, spaceId, secret.id, 'rule'))
      .toMatchObject({ assigneeSubject: newcomers[0], origin: 'rule' });
    await secretRules.setActive(lead, spaceId, outsider.id, false);

    // A rule that still points to someone suspended indicates nobody.
    await secretRules.update(lead, spaceId, outsider.id, { taskTypeId: secretType, criterion: 'user', assigneeSubject: newcomers[0]! });
    await secretRules.setActive(lead, spaceId, outsider.id, true);
    await pool.execute(`UPDATE law_user_unit_roles SET status = 'suspended' WHERE subject IN (?, ?)`, newcomers);
    await expect(allocations.allocate(lead, leadAccess, spaceId, drawn.id, 'rule')).rejects.toBeInstanceOf(NoAllocationCandidateError);
  });

  it('creates a standalone task from calendar days and a chosen open stage', async () => {
    const spaceId = 'standalone-days-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'standalone-days', 'Standalone Days']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9500001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético do prazo', confidentialityLevel: 0 });
    const create = (extra: Record<string, unknown>) =>
      expeditions.createStandaloneTask(lead, 'lead', spaceId, { processCnj, title: 'Prazo em dias', allocation: 'self_claim', ...extra });

    const before = Date.now();
    const created = await create({ dueInDays: 10, stage: 'in_progress' });
    expect(created.stage).toBe('in_progress');
    const drift = Date.parse(created.dueAt) - before - 10 * 86_400_000;
    const shiftedDays = Math.round(drift / 86_400_000);
    expect(shiftedDays).toBeGreaterThanOrEqual(0);
    expect(shiftedDays).toBeLessThanOrEqual(2);
    const elapsed = drift - shiftedDays * 86_400_000;
    expect(elapsed).toBeGreaterThanOrEqual(0);
    expect(elapsed).toBeLessThan(60_000);
    await expect(create({})).rejects.toBeInstanceOf(TypeError);
    await expect(create({ dueInDays: 1, dueAt: '2099-01-10T12:00:00.000Z' })).rejects.toBeInstanceOf(TypeError);
    await expect(create({ dueInDays: 1, stage: 'completed' })).rejects.toBeInstanceOf(TypeError);
    await expect(create({ dueInDays: 1, taskTypeId: 'unknown-type' })).rejects.toBeInstanceOf(TypeError);
  });

  it('adjusts the days of one expedition without changing the template and refuses a stale version', async () => {
    const spaceId = 'template-days-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-days', 'Template Days']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9600001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético do modelo', confidentialityLevel: 0 });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo ajustável', tasks: [{ title: 'Minutar', dueInDays: 2 }] });
    const input = {
      processCnj, origin: 'Audiência', priority: 'medium' as const, determinationTitle: 'Determinação ajustada',
      templateId: template.id, assigneeSubjects: [null], allocationModes: ['self_claim' as const],
    };

    await expect(expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, templateVersion: 2 }))
      .rejects.toBeInstanceOf(ExpeditionTemplateChangedError);
    await expect(expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, dueInDays: [0] })).rejects.toBeInstanceOf(TypeError);
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, templateVersion: 1, dueInDays: [30] });
    expect(created.tasks[0]).toMatchObject({ assigneeSubject: null });
    // Thirty calendar days from the creation of the expedition, not from a typed date.
    // Se cair em fim de semana, o vencimento passa para a segunda-feira (REI-717).
    const drift = Date.parse(created.tasks[0]!.dueAt) - (Date.now() + 30 * 86_400_000);
    const shiftedDays = Math.round(drift / 86_400_000);
    expect(shiftedDays).toBeGreaterThanOrEqual(0);
    expect(shiftedDays).toBeLessThanOrEqual(2);
    expect(Math.abs(drift - shiftedDays * 86_400_000)).toBeLessThan(60_000);
    const [snapshots] = await pool.execute<RowDataPacket[]>(`SELECT due_in_days AS days, template_version_number AS version
      FROM law_expedition_task_snapshots WHERE expedition_id = ?`, [created.id]);
    expect(snapshots[0]).toMatchObject({ days: 30, version: 1 });
    expect((await expeditions.getTemplate(lead, spaceId, template.id))!.versions[0]!.tasks[0]!.dueInDays).toBe(2);
  });

  it('creates only the tasks that always enter, the optional ones the creator chose and the conditional ones answered yes', async () => {
    const spaceId = 'template-conditional-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-cond', 'Template Conditional']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético condicional', confidentialityLevel: 0 });
    await expect(expeditions.createTemplate(lead, spaceId, { name: 'Sem pergunta', tasks: [
      { title: 'Minutar', dueInDays: 2 }, { title: 'Escolta', dueInDays: 3, entry: 'conditional', question: 1 }] })).rejects.toBeInstanceOf(TypeError);
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo condicional', questions: ['O réu está preso?'], tasks: [
      { title: 'Minutar', dueInDays: 2 }, { title: 'Escolta', dueInDays: 3, entry: 'conditional', question: 1, startsWithPrevious: true },
      { title: 'Certidão', dueInDays: 2, entry: 'optional', startsWithPrevious: true }, { title: 'Expedir', dueInDays: 5, startsWithPrevious: true }] });
    expect(template.versions[0]!.questions).toEqual([{ text: 'O réu está preso?', options: ['Sim', 'Não'] }]);
    expect(template.versions[0]!.tasks.map((task) => [task.entry, task.question ?? null])).toEqual([['always', null], ['conditional', 1], ['optional', null], ['always', null]]);
    const input = {
      processCnj, origin: 'Audiência', priority: 'medium' as const, determinationTitle: 'Determinação condicional', templateId: template.id,
      allocationModes: ['self_claim' as const, 'self_claim' as const, 'self_claim' as const, 'self_claim' as const],
    };

    await expect(expeditions.createFromTemplate(lead, 'lead', spaceId, input)).rejects.toBeInstanceOf(TypeError);
    await expect(expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, answers: [false], includedPositions: [1] })).rejects.toBeInstanceOf(TypeError);
    const without = await expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, answers: [false] });
    expect(without.tasks.map((task) => bare(task.title)).sort()).toEqual(['Expedir', 'Minutar']);
    const full = await expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, determinationTitle: 'Determinação completa', answers: [true], includedPositions: [3] });
    expect(full.tasks.map((task) => bare(task.title)).sort()).toEqual(['Certidão', 'Escolta', 'Expedir', 'Minutar']);
    // The snapshot keeps the position in the template, so a migration still finds the task.
    const [snapshots] = await pool.execute<RowDataPacket[]>(`SELECT title, template_position AS position FROM law_expedition_task_snapshots
      WHERE expedition_id = ? ORDER BY template_position`, [without.id]);
    expect(snapshots.map((row) => [row.title, Number(row.position)])).toEqual([['Minutar', 1], ['Expedir', 4]]);
  });

  it('sends a task of an expedition to the lottery when no allocation rule serves it', async () => {
    const spaceId = 'template-no-rule-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-no-rule', 'Template No Rule']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800006');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético sem regra', confidentialityLevel: 0 });
    // O modelo de tarefa tem uma regra que nunca serve (classe de ato diferente) e a outra tarefa não tem modelo.
    await new TaskModelService(pool).create(lead, spaceId, { name: 'Com regra que não serve', points: 1, minimumPriority: 'low', maximumDays: 10,
      rules: [{ criterion: 'role', role: 'lead', conditions: { actClasses: ['Outra classe'] } }] });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Sem regra', tasks: [
      { title: 'Com regra que não serve', dueInDays: 3 }, { title: 'Sem modelo', dueInDays: 4, startsWithPrevious: true }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'medium', templateId: template.id });
    expect(created.tasks).toHaveLength(2);
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT assignee_subject AS assignee, assignment_origin AS origin
      FROM law_work_items WHERE parent_item_id = ? AND assignment_origin IS NOT NULL`, [created.id]);
    expect(rows.map((row) => row.origin)).toEqual(['lottery', 'lottery']);
    expect(rows.every((row) => typeof row.assignee === 'string' && row.assignee.length > 0)).toBe(true);
  });

  it('issues a task code with date and four random digits and never repeats one already issued', async () => {
    const connection = await pool.getConnection();
    try {
      const now = new Date('2026-12-10T00:05:09Z');
      const rolls = [1234, 1234, 1234, 77];
      const first = await nextTaskCode(connection, 'synthetic-org', 'synthetic-unit', now, () => rolls.shift() ?? 5);
      const second = await nextTaskCode(connection, 'synthetic-org', 'synthetic-unit', now, () => rolls.shift() ?? 5);
      expect(first).toBe('TAR2612092105091234');
      // A segunda emissão encontra 1234 já usado e sorteia de novo.
      expect(second).toBe('TAR2612092105090077');
      expect(rolls).toEqual([]);
    } finally { connection.release(); }
  });

  it('recreates a missing piece of the initial catalog when an expedition is created from a template', async () => {
    const spaceId = 'template-catalog-repair-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-repair', 'Template Repair']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800007');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético catálogo', confidentialityLevel: 0 });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Reparo', tasks: [{ title: 'Minutar', dueInDays: 3 }] });
    // A regra expedição -> determinação some do catálogo.
    await pool.execute(`DELETE hr FROM law_work_item_hierarchy_rules AS hr JOIN law_work_item_types AS child
      ON child.organization_id = hr.organization_id AND child.unit_id = hr.unit_id AND child.space_id = hr.space_id
      AND child.item_type_id = hr.child_item_type_id WHERE hr.space_id = ? AND child.code = 'determination'`, [spaceId]);
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'medium', templateId: template.id });
    expect(created.tasks).toHaveLength(1);
  });

  it('decides a conditional task by several yes or no conditions joined by "e" and "ou"', async () => {
    const spaceId = 'template-conditions-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-conds', 'Template Conditions']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800005');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético condições', confidentialityLevel: 0 });
    await expect(expeditions.createTemplate(lead, spaceId, { name: 'Ligação inválida', questions: ['A?', 'B?'], tasks: [{ title: 'Minutar', dueInDays: 2 },
      { title: 'Escolta', dueInDays: 3, entry: 'conditional', conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no' }] }] })).rejects.toBeInstanceOf(TypeError);
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Condições múltiplas', questions: ['O réu está preso?', 'Há advogado constituído?'], tasks: [
      { title: 'Minutar', dueInDays: 2 },
      { title: 'Escolta', dueInDays: 3, entry: 'conditional', startsWithPrevious: true, conditions: [{ question: 1, answer: 'yes' }, { question: 2, answer: 'no', join: 'and' }] }] });
    expect(template.versions[0]!.tasks[1]!.conditions).toEqual([{ question: 1, option: 1 }, { question: 2, option: 2, join: 'and' }]);
    const input = { processCnj, origin: 'Audiência', priority: 'medium' as const, determinationTitle: 'Determinação com condições', templateId: template.id,
      allocationModes: ['self_claim' as const, 'self_claim' as const] };
    const blocked = await expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, answers: [true, true] });
    expect(blocked.tasks.map((task) => bare(task.title))).toEqual(['Minutar']);
    const entered = await expeditions.createFromTemplate(lead, 'lead', spaceId, { ...input, determinationTitle: 'Determinação que entra', answers: [true, false] });
    expect(entered.tasks.map((task) => bare(task.title)).sort()).toEqual(['Escolta', 'Minutar']);
  });

  it('applies the minimum priority, the points and the allocation rule of the task model when the expedition is created', async () => {
    const spaceId = 'template-model-terms-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-terms', 'Template Terms']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800002');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético piso', confidentialityLevel: 0 });
    await new TaskModelService(pool).create(lead, spaceId, { name: 'Minutar piso', points: 3, minimumPriority: 'high', maximumDays: 10,
      rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo com piso', tasks: [{ title: 'Minutar piso', dueInDays: 5 }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'low', determinationTitle: 'Determinação com piso', templateId: template.id });
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT wi.priority AS priority, wi.assignee_subject AS assignee, wi.assignment_origin AS origin,
      pv.task_points AS points FROM law_work_items AS wi JOIN law_work_item_production_values AS pv ON pv.organization_id = wi.organization_id
        AND pv.unit_id = wi.unit_id AND pv.space_id = wi.space_id AND pv.work_item_id = wi.work_item_id
      WHERE wi.work_item_id = ?`, [created.tasks[0]!.id]);
    expect(rows[0]).toMatchObject({ priority: 'high', assignee: 'server-synthetic', origin: 'rule' });
    expect(Number(rows[0]!.points)).toBe(3);
  });

  it('names a standalone task with a sequential code and the model name, and keeps it with the server who registered it', async () => {
    const spaceId = 'standalone-code-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'standalone-code', 'Standalone Code']);
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800004');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético código', confidentialityLevel: 0 });
    const model = await new TaskModelService(pool).create(lead, spaceId, { name: 'Enviar guia', points: 2, minimumPriority: 'low', maximumDays: 3, rules: [] });
    const first = await expeditions.createStandaloneTask(server, 'server', spaceId, { processCnj, taskModelId: model.id });
    const second = await expeditions.createStandaloneTask(server, 'server', spaceId, { processCnj, taskModelId: model.id, title: 'ignorado' });
    expect(first.title).toMatch(/^TAR\d{16} - Enviar guia$/);
    expect(second.title).toMatch(/^TAR\d{16} - Enviar guia$/);
    expect(second.title.slice(0, 19)).not.toBe(first.title.slice(0, 19));
    expect(first.assigneeSubject).toBe('server-synthetic');
    expect(first.taskPoints).toBe(2);
  });

  it('raises the priority of an overdue task of a model one level per period and records it', async () => {
    const spaceId = 'template-escalation-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-escal', 'Template Escalation']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800003');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético atraso', confidentialityLevel: 0 });
    await new TaskModelService(pool).create(lead, spaceId, { name: 'Minutar atraso', points: 1, minimumPriority: 'low', maximumDays: 10,
      overdueDaysPerLevel: 5, rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo com atraso', tasks: [{ title: 'Minutar atraso', dueInDays: 5 }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'low', determinationTitle: 'Determinação com atraso', templateId: template.id });
    const taskId = created.tasks[0]!.id;
    const now = new Date('2026-12-20T12:00:00Z');
    const escalation = new TaskEscalationService(pool);
    // Not yet due: nothing changes.
    await pool.execute('UPDATE law_work_items SET due_at = ? WHERE work_item_id = ?', [new Date('2026-12-25T12:00:00Z'), taskId]);
    await escalation.runDue(now);
    const [early] = await pool.execute<RowDataPacket[]>('SELECT priority FROM law_work_items WHERE work_item_id = ?', [taskId]);
    expect(early[0]!.priority).toBe('low');
    // Fourteen business days late (the count skips weekends, REI-717) with five days per level: two levels, from low to high.
    await pool.execute('UPDATE law_work_items SET due_at = ? WHERE work_item_id = ?', [new Date('2026-11-30T12:00:00Z'), taskId]);
    // Tasks of other tests may also be late, so only this task is checked; running twice must not raise it again.
    await escalation.runDue(now);
    await escalation.runDue(now);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT priority FROM law_work_items WHERE work_item_id = ?', [taskId]);
    expect(rows[0]!.priority).toBe('high');
    const [history] = await pool.execute<RowDataPacket[]>(`SELECT from_priority AS fromPriority, to_priority AS toPriority, overdue_days AS days
      FROM law_task_priority_history WHERE task_id = ?`, [taskId]);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fromPriority: 'low', toPriority: 'high' });
    expect(Number(history[0]!.days)).toBe(14);
  });

  it('moves a task of a model through its stages one at a time and refuses the ends', async () => {
    const spaceId = 'template-stages-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-stages', 'Template Stages']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800004');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético etapas', confidentialityLevel: 0 });
    await new TaskModelService(pool).create(lead, spaceId, { name: 'Minutar etapas', points: 1, minimumPriority: 'low', maximumDays: 10,
      rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }],
      stages: [{ name: 'Redigir', maximumDays: 3, notify: 'assignee' }, { name: 'Revisar', maximumDays: 2, notify: 'both' }] });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo com etapas', tasks: [{ title: 'Minutar etapas', dueInDays: 5 }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'low', determinationTitle: 'Determinação com etapas', templateId: template.id });
    const taskId = created.tasks[0]!.id;
    const stages = new TaskStageService(pool);
    expect((await stages.get(lead, 'lead', spaceId, taskId)).current).toBe(1);
    await expect(stages.move(lead, 'lead', spaceId, taskId, { direction: 'previous' }, true)).rejects.toBeInstanceOf(TaskStageBoundaryError);
    await expect(stages.move(sessionFor('server-synthetic'), 'server', spaceId, taskId, { direction: 'next' }, false)).resolves.toMatchObject({ current: 2 });
    await expect(stages.move(lead, 'lead', spaceId, taskId, { direction: 'next' }, true)).rejects.toBeInstanceOf(TaskStageBoundaryError);
    await expect(stages.move(lead, 'lead', spaceId, taskId, { direction: 'previous' }, true)).resolves.toMatchObject({ current: 1, overdue: false });
    // A person who is neither the assignee nor allowed to assign cannot move the stage.
    await expect(stages.move(sessionFor('work-synthetic'), 'server', spaceId, taskId, { direction: 'next' }, false)).rejects.toBeInstanceOf(TaskStageNotAllowedError);
  });

  it('follows the flow of the model: skips a stage, refuses a destination it does not list and keeps nature', async () => {
    const spaceId = 'template-flow-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'template-flow', 'Template Flow']);
    const lead = sessionFor('lead-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800005');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético fluxo', confidentialityLevel: 0 });
    const model = await new TaskModelService(pool).create(lead, spaceId, { name: 'Minutar fluxo', points: 1, minimumPriority: 'low', maximumDays: 10,
      rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }],
      stages: [
        { name: 'Redigir', maximumDays: 2, notify: 'assignee', transitions: [3] },
        { name: 'Revisar', maximumDays: 2, notify: 'both' },
        { name: 'Assinar', maximumDays: 2, notify: 'lead', nature: 'signature', transitions: [1, 0] },
      ] });
    expect(model.versions[0]!.stages.map((stage) => [stage.nature, stage.transitions])).toEqual([
      ['common', [3]], ['common', [1, 3]], ['signature', [0, 1]]]);
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo com fluxo', tasks: [{ title: 'Minutar fluxo', dueInDays: 5 }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId,
      { processCnj, origin: 'Audiência', priority: 'low', determinationTitle: 'Determinação com fluxo', templateId: template.id });
    const taskId = created.tasks[0]!.id;
    const stages = new TaskStageService(pool);
    const view = await stages.get(lead, 'lead', spaceId, taskId);
    expect(view.stages.map((stage) => stage.nature)).toEqual(['common', 'common', 'signature']);
    await expect(stages.move(lead, 'lead', spaceId, taskId, { toPosition: 2 }, true)).rejects.toBeInstanceOf(TaskStageBoundaryError);
    await expect(stages.move(lead, 'lead', spaceId, taskId, { direction: 'next' }, true)).resolves.toMatchObject({ current: 3 });
    await expect(stages.move(lead, 'lead', spaceId, taskId, { direction: 'next' }, true)).rejects.toBeInstanceOf(TaskStageBoundaryError);
    await expect(stages.move(lead, 'lead', spaceId, taskId, { toPosition: 1 }, true)).resolves.toMatchObject({ current: 1 });
  });

  it('shows the source version and the allocation trail only for records the profile may see', async () => {
    const spaceId = 'audit-trail-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'audit-trail', 'Audit Trail']);
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processes = new ProcessService(pool);
    const openCnj = syntheticCnj('9700001');
    const secretCnj = syntheticCnj('9700002');
    await processes.createOrReuse(lead, 'lead', { cnj: openCnj, defendantName: 'Réu sintético auditado', confidentialityLevel: 0 });
    await processes.createOrReuse(server, 'server', { cnj: secretCnj, defendantName: 'Réu sintético reservado', confidentialityLevel: 3 });
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo auditado', tasks: [{ title: 'Minutar auditada', dueInDays: 4 }] });
    const created = await expeditions.createFromTemplate(lead, 'lead', spaceId, {
      processCnj: openCnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Determinação auditada',
      templateId: template.id, assigneeSubjects: [null], allocationModes: ['self_claim'],
    });
    const taskId = created.tasks[0]!.id;
    await expeditions.transitionTask(server, 'server', spaceId, taskId, 'in_progress', true);
    await expeditions.publishTemplateVersion(lead, spaceId, template.id, [{ title: 'Outra', dueInDays: 9 }]);
    await expeditions.createStandaloneTask(server, 'server', spaceId, { processCnj: secretCnj, title: 'Auditada reservada', dueInDays: 1, assigneeSubject: 'server-synthetic' });

    const audit = new AuditTrailService(pool);
    const admin = sessionFor('admin-synthetic');
    const found = await audit.search(admin, 'administrator', spaceId, '');
    expect(found.records.map((record) => record.title)).toEqual(['Determinação auditada']);
    expect(found.nextCursor).toBeNull();
    expect((await audit.search(admin, 'administrator', spaceId, openCnj)).records).toHaveLength(1);
    expect((await audit.search(admin, 'administrator', spaceId, secretCnj)).records).toEqual([]);
    expect((await audit.search(lead, 'lead', spaceId, secretCnj)).records).toHaveLength(1);
    const detail = await audit.detail(lead, 'lead', spaceId, created.id);
    expect(detail.templateVersion).toMatchObject({ number: 1, tasks: [{ title: 'Minutar auditada', dueInDays: 4 }] });
    expect(detail.tasks[0]!.trail.map((entry) => [entry.mode, entry.assignee?.subject ?? null]))
      .toEqual([['open', null], ['self_claim', 'server-synthetic']]);
    const [secret] = (await audit.search(server, 'server', spaceId, secretCnj)).records;
    await expect(audit.detail(admin, 'administrator', spaceId, secret!.id)).rejects.toBeInstanceOf(AuditRecordNotFoundError);
    await expect(audit.detail(sessionFor('lead-synthetic', 'other-unit'), 'lead', spaceId, created.id)).rejects.toBeInstanceOf(AuditRecordNotFoundError);

    const accesses = async () => Number((await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_audit_events
      WHERE action_code = 'process.content.accessed' AND actor_subject = 'server-synthetic'
        AND JSON_UNQUOTE(JSON_EXTRACT(event_data, '$.source')) = 'audit.read'`))[0][0]!.total);
    const before = await accesses();
    await audit.detail(server, 'server', spaceId, secret!.id);
    expect(await accesses()).toBe(before + 1);

    await beforeSequence(created.id);
    await expeditions.migrateExpedition(lead, 'lead', spaceId, created.id, template.id);
    const migrated = await audit.detail(lead, 'lead', spaceId, created.id);
    expect(migrated.template).toMatchObject({ version: 1 });
    expect(migrated.templateVersion).toMatchObject({ number: 1, tasks: [{ title: 'Minutar auditada' }] });
    expect(migrated.migratedTemplate).toMatchObject({ version: 2 });
  });

  it('corrects and cancels open records with history, and keeps finished ones closed', async () => {
    const spaceId = 'corrections-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'corrections', 'Corrections']);
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const authorization = new AuthorizationService(pool);
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const processCnj = syntheticCnj('9800001');
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético da correção', confidentialityLevel: 0 });
    const task = { dueAt: '2099-01-10T12:00:00.000Z', allocation: 'self_claim' as const };
    const expedition = await expeditions.create(lead, 'lead', spaceId, {
      processCnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Determinação a corrigir',
      tasks: [{ ...task, title: 'Feita' }, { ...task, title: 'Aberta' }, { ...task, title: 'Outra aberta' }],
    });
    const taskId = (title: string) => expedition.tasks.find((item) => bare(item.title) === title)!.id;
    await expeditions.transitionTask(server, 'server', spaceId, taskId('Feita'), 'completed');

    await expeditions.updateTask(server, 'server', spaceId, taskId('Aberta'), { title: 'Aberta revisada', dueAt: '2099-02-01T12:00:00.000Z' });
    await expeditions.updateExpedition(lead, 'lead', spaceId, expedition.id, { determinationTitle: 'Determinação corrigida', priority: 'high' });
    await expect(expeditions.updateTask(server, 'server', spaceId, taskId('Feita'), { title: 'Tarde demais' })).rejects.toBeInstanceOf(ExpeditionClosedError);
    await expect(expeditions.cancel(server, 'server', spaceId, taskId('Feita'), 'Tarde demais', false)).rejects.toBeInstanceOf(ExpeditionClosedError);
    await expect(authorization.changeWorkAssignment(lead, taskId('Feita'), 'server-synthetic', true)).rejects.toBeInstanceOf(WorkItemClosedError);
    await expect(expeditions.cancel(server, 'server', spaceId, taskId('Aberta'), 'x'.repeat(501), false)).rejects.toBeInstanceOf(TypeError);
    await expect(expeditions.cancel(server, 'server', spaceId, expedition.id, 'Sem permissão', false)).rejects.toBeInstanceOf(ExpeditionChangeNotAllowedError);
    await expect(expeditions.updateTask(sessionFor('server-synthetic', 'other-unit'), 'server', spaceId, taskId('Aberta'), { title: 'Alheia' }))
      .rejects.toBeInstanceOf(ExpeditionItemNotFoundError);

    const loose = async (name: string, maximumDays: number) => ({ allocation: 'self_claim' as const,
      taskModelId: (await new TaskModelService(pool).create(lead, spaceId, { name, points: 1, minimumPriority: 'low', maximumDays, rules: [] })).id });
    const late = await loose('Incluída depois', 5);
    const added = await expeditions.addTask(lead, 'lead', spaceId, expedition.id, late);
    expect((await expeditions.get(lead, 'lead', spaceId, expedition.id))!.tasks.find((item) => item.id === added.id))
      .toMatchObject({ title: expect.stringMatching(/^TAR\d{16} - Incluída depois$/), stage: 'pending', assigneeSubject: null });
    await expect(expeditions.addTask(sessionFor('server-synthetic', 'other-unit'), 'server', spaceId, expedition.id,
      late)).rejects.toBeInstanceOf(TypeError);
    const template = await expeditions.createTemplate(lead, spaceId, { name: 'Modelo com inclusão', tasks: [{ title: 'Do modelo', dueInDays: 3 }] });
    const modelled = await expeditions.createFromTemplate(lead, 'lead', spaceId, {
      processCnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Expedição de modelo',
      templateId: template.id, assigneeSubjects: [null], allocationModes: ['self_claim'],
    });
    await expeditions.addTask(lead, 'lead', spaceId, modelled.id, await loose('Feita à mão', 2));
    await expeditions.publishTemplateVersion(lead, spaceId, template.id, [{ title: 'Do modelo revista', dueInDays: 3 }, { title: 'Nova do modelo', dueInDays: 6 }]);
    await beforeSequence(modelled.id);
    await expeditions.migrateExpedition(lead, 'lead', spaceId, modelled.id, template.id);
    expect((await expeditions.get(lead, 'lead', spaceId, modelled.id))!.tasks.map((item) => bare(item.title)).sort())
      .toEqual(['Do modelo revista', 'Feita à mão', 'Nova do modelo']);
    await expeditions.cancel(lead, 'lead', spaceId, expedition.id, 'Determinação revogada', true);
    await expect(expeditions.addTask(lead, 'lead', spaceId, expedition.id, late))
      .rejects.toBeInstanceOf(ExpeditionClosedError);
    const after = (await expeditions.get(lead, 'lead', spaceId, expedition.id))!;
    expect(after).toMatchObject({ stage: 'cancelled', priority: 'high', determination: { title: 'Determinação corrigida', stage: 'cancelled' } });
    expect(after.tasks.map((item) => [bare(item.title), item.stage]).sort())
      .toEqual([['Aberta revisada', 'cancelled'], ['Feita', 'completed'], ['Incluída depois', 'cancelled'], ['Outra aberta', 'cancelled']]);
    expect((await expeditions.taskStageHistory(lead, 'lead', spaceId, taskId('Aberta')))!.at(-1))
      .toMatchObject({ toStage: 'cancelled', reason: 'Determinação revogada' });
    await expect(expeditions.updateExpedition(lead, 'lead', spaceId, expedition.id, { origin: 'Ofício' })).rejects.toBeInstanceOf(ExpeditionClosedError);
    const [events] = await pool.execute<RowDataPacket[]>(`SELECT action_code AS action FROM law_audit_events
      WHERE resource_id = ?`, [taskId('Aberta')]);
    expect(events.map((event) => event.action)).toEqual(expect.arrayContaining(['work.task.updated', 'work.task.cancelled']));
  });

  it('refuses the signature of an unmarked task, and lets only the signer conclude a request made before that rule', async () => {
    const spaceId = 'signature-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, ?, ?, 'active')`, ['synthetic-org', 'synthetic-unit', spaceId, 'signature', 'Signature']);
    const judge = sessionFor('judge-synthetic');
    await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status)
      VALUES (?, ?, 'synthetic-org', 'synthetic-unit', 'active') ON DUPLICATE KEY UPDATE status = 'active'`, [issuer, judge.subject]);
    const judgeStatus = async (status: string) => {
      await pool.execute(`INSERT INTO law_user_unit_roles
        (issuer, subject, organization_id, unit_id, role_code, status) VALUES (?, ?, 'synthetic-org', 'synthetic-unit', 'judge', ?)
        ON DUPLICATE KEY UPDATE role_code = 'judge', status = VALUES(status)`, [issuer, judge.subject, status]);
      await mirrorProfile(pool, issuer, judge.subject, 'synthetic-org', 'synthetic-unit', 'judge');
    };
    await judgeStatus('suspended');
    const lead = sessionFor('lead-synthetic');
    const server = sessionFor('server-synthetic');
    const expeditions = new ExpeditionService(pool);
    const signatures = new SignatureService(pool);
    await expeditions.initializeCatalog(lead, spaceId);
    const register = async (sequence: string) => {
      const processCnj = syntheticCnj(sequence);
      await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: processCnj, defendantName: 'Réu sintético da assinatura', confidentialityLevel: 0 });
      return expeditions.create(lead, 'lead', spaceId, {
        processCnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Ofício a assinar',
        tasks: [{ title: 'Minutar ofício', dueAt: '2099-01-10T12:00:00.000Z', allocation: 'self_claim' }],
      });
    };
    const open = await register('9810001');
    const taskId = open.tasks[0]!.id;
    const request = (id: string, systemName = 'Sistema externo sintético') =>
      earlierSignatureRequest(pool, server, spaceId, id, { signerSubject: judge.subject, systemName });

    await judgeStatus('active');
    // Só a tarefa marcada "É assinatura" vai para a assinatura (Jorge, 24/12/2026).
    await expect(expeditions.transitionTask(server, 'server', spaceId, taskId, 'awaiting_signature', true)).rejects.toBeInstanceOf(ExpeditionInvalidStateError);
    await expect(expeditions.createStandaloneTask(server, 'server', spaceId, { processCnj: syntheticCnj('9810001'), title: 'Direto na assinatura',
      dueInDays: 2, stage: 'awaiting_signature' })).rejects.toThrow('Unknown initial stage.');

    // Subjects may carry any Unicode text, as in the identity tables.
    const [columns] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS narrow FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name LIKE 'law_signature%' AND column_name LIKE '%subject'
        AND character_set_name <> 'utf8mb4'`);
    expect(Number(columns[0]!.narrow)).toBe(0);

    await expect(signatures.saveSettings(lead, spaceId, { signerSubject: 'server-synthetic', systemName: null }))
      .rejects.toBeInstanceOf(SignerNotFoundError);
    await signatures.saveSettings(lead, spaceId, { signerSubject: judge.subject, systemName: 'Sistema externo sintético' });

    await expeditions.transitionTask(server, 'server', spaceId, taskId, 'in_progress', true);
    await request(taskId);
    expect((await expeditions.get(server, 'server', spaceId, open.id))!)
      .toMatchObject({ stage: 'in_progress', tasks: [{ stage: 'awaiting_signature', assigneeSubject: 'server-synthetic' }] });
    const [first] = await signatures.pending(judge, 'judge', spaceId);
    expect(first).toMatchObject({ workItemId: taskId, title: expect.stringMatching(/Minutar ofício$/), systemName: 'Sistema externo sintético' });
    expect(await signatures.pending(lead, 'lead', spaceId)).toEqual([]);
    // A chefia acompanha o ato da magistrada, sem poder registrar a assinatura dela (REI-896).
    expect(first).toMatchObject({ isDesignatedSigner: true });
    const [followed] = await signatures.pending(lead, 'lead', spaceId, true);
    expect(followed).toMatchObject({ id: first!.id, signerName: first!.signerName, isDesignatedSigner: false });
    expect(await signatures.countPending(lead, 'lead', spaceId, true)).toEqual({ total: 1, scope: 'unit' });
    expect(await signatures.countPending(lead, 'lead', spaceId, false)).toEqual({ total: 0, scope: 'own' });
    expect(await signatures.countPending(judge, 'judge', spaceId, false)).toEqual({ total: 1, scope: 'own' });
    await expect(expeditions.transitionTask(server, 'server', spaceId, taskId, 'completed')).rejects.toBeInstanceOf(SignatureRequiredError);
    await expect(expeditions.completeSignature(lead, 'lead', spaceId, first!.id)).rejects.toBeInstanceOf(SignatureNotFoundError);

    await expeditions.transitionTask(server, 'server', spaceId, taskId, 'in_progress');
    expect(await signatures.pending(judge, 'judge', spaceId)).toEqual([]);
    await expect(expeditions.completeSignature(judge, 'judge', spaceId, first!.id)).rejects.toBeInstanceOf(SignatureClosedError);

    await request(taskId, 'Outro sistema sintético');
    const [second] = await signatures.pending(judge, 'judge', spaceId);
    expect(second).toMatchObject({ systemName: 'Outro sistema sintético' });
    const setRole = async (role: string) => {
      await pool.execute(`UPDATE law_user_unit_roles SET role_code = ?
        WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit' AND subject = ?`, [role, judge.subject]);
      await pool.execute(`DELETE FROM law_user_unit_role_profiles WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit' AND subject = ?`, [judge.subject]);
      await mirrorProfile(pool, issuer, judge.subject, 'synthetic-org', 'synthetic-unit', role);
    };
    await setRole('lead');
    await expect(expeditions.completeSignature(judge, 'lead', spaceId, second!.id)).rejects.toBeInstanceOf(SignerNoLongerEligibleError);
    await setRole('judge');
    await expeditions.completeSignature(judge, 'judge', spaceId, second!.id);
    expect(await expeditions.get(server, 'server', spaceId, open.id)).toMatchObject({ stage: 'completed', tasks: [{ stage: 'completed' }] });
    await expect(expeditions.completeSignature(judge, 'judge', spaceId, second!.id)).rejects.toBeInstanceOf(SignatureClosedError);
    const [events] = await pool.execute<RowDataPacket[]>(`SELECT action_code AS action, actor_subject AS actor FROM law_audit_events
      WHERE resource_id = ? AND action_code LIKE 'work.signature.%' ORDER BY occurred_at, event_id`, [taskId]);
    expect(events.map((event) => event.action).sort())
      .toEqual(['work.signature.completed', 'work.signature.requested', 'work.signature.requested', 'work.signature.withdrawn']);
    expect(events.find((event) => event.action === 'work.signature.completed')!.actor).toBe(judge.subject);

    // Notices follow the current state and each user marks their own.
    const notifications = new NotificationService(pool);
    const another = await register('9810004');
    await expeditions.transitionTask(server, 'server', spaceId, another.tasks[0]!.id, 'in_progress', true);
    await request(another.tasks[0]!.id);
    const mine = await notifications.list(server, 'server', spaceId, false);
    expect(mine.items.map((item) => item.type)).toContain('assignment');
    expect(mine.items.every((item) => !item.read)).toBe(true);
    // The first appearance of a notice is kept, so a later reading does not move it.
    expect(mine.items.every((item) => !Number.isNaN(Date.parse(item.firstSeenAt)))).toBe(true);
    const again = await notifications.list(server, 'server', spaceId, false, new Date(Date.now() + 86_400_000));
    expect(again.items.map((item) => [item.key, item.firstSeenAt]).sort())
      .toEqual(mine.items.map((item) => [item.key, item.firstSeenAt]).sort());
    const messages = new MessagePreviewService(pool);
    const preview = await messages.preview(judge, 'judge', spaceId, false);
    expect(preview.sendingEnabled).toBe(false);
    expect(preview.messages).toHaveLength(1);
    expect(preview.messages[0]!.text).toContain('Réu: Réu sintético da assinatura');
    expect(preview.messages[0]!.text).toContain('Sistema: Sistema externo sintético');
    const theirs = await notifications.list(judge, 'judge', spaceId, false);
    expect(theirs.items).toMatchObject([{ type: 'signature', workItemId: another.tasks[0]!.id, read: false }]);
    await notifications.markRead(judge, 'judge', spaceId, false, [theirs.items[0]!.key, mine.items[0]!.key, 'assignment:made-up:mine']);
    expect(await notifications.list(judge, 'judge', spaceId, false)).toMatchObject({ unread: 0 });
    expect((await notifications.list(server, 'server', spaceId, false)).unread).toBe(mine.unread);
    const [stored] = await pool.execute<RowDataPacket[]>(`SELECT notification_key FROM law_notification_reads WHERE space_id = ?`, [spaceId]);
    expect(stored).toHaveLength(1);
    // A process that becomes secret disappears from the notices of whoever may not read it, never from the magistrate's.
    await pool.execute(`UPDATE law_processes SET confidentiality_level = 3 WHERE process_id = ?`, [another.processId]);
    expect((await notifications.list(server, 'server', spaceId, false)).items.map((item) => item.workItemId)).not.toContain(another.tasks[0]!.id);
    expect((await notifications.list(judge, 'judge', spaceId, false)).items).toMatchObject([{ type: 'signature', workItemId: another.tasks[0]!.id }]);
    await expeditions.cancel(lead, 'lead', spaceId, another.tasks[0]!.id, 'Determinação revogada', false);

    // Cancelling a task that waits for a signature withdraws the request.
    const cancelled = await register('9810003');
    await request(cancelled.tasks[0]!.id);
    await expeditions.cancel(server, 'server', spaceId, cancelled.tasks[0]!.id, 'Determinação revogada', false);
    expect(await signatures.pending(judge, 'judge', spaceId)).toEqual([]);
    await judgeStatus('suspended');
  });

  it('consults external bases in the background with retries, without touching processes or tasks', async () => {
    const lead = sessionFor('lead-synthetic');
    const processes = new ProcessService(pool);
    const cnj = syntheticCnj('9820001');
    const { process: registered } = await processes.createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da consulta', confidentialityLevel: 0 });
    const restricted = syntheticCnj('9820002');
    await processes.createOrReuse(lead, 'lead', { cnj: restricted, defendantName: 'Réu sintético restrito', confidentialityLevel: 1 });
    await expect(new CourtConsultationService(pool).request(lead, 'lead', cnj)).rejects.toBeInstanceOf(CourtConsultationUnavailableError);

    let answer: 'fail' | 'hang' | { date: string | null; title: string }[] = 'fail';
    const source: CourtSource = { code: 'datajud', consult: async () => {
      if (answer === 'fail') throw new Error('synthetic failure');
      if (answer === 'hang') return new Promise(() => {});
      return answer;
    } };
    const service = new CourtConsultationService(pool, [source], { timeoutMs: 50, maxAttempts: 3, retryBaseMs: 1000 });
    await expect(service.request(lead, 'lead', restricted)).rejects.toBeInstanceOf(CourtConsultationRestrictedError);
    await expect(service.list(sessionFor('lead-synthetic', 'other-unit'), 'lead', cnj)).rejects.toBeInstanceOf(CourtProcessNotFoundError);
    const snapshot = async () => (await pool.execute<RowDataPacket[]>(`SELECT
      (SELECT updated_at FROM law_work_items ORDER BY updated_at DESC LIMIT 1) AS items,
      (SELECT COUNT(*) FROM law_work_items) AS total,
      (SELECT defendant_name FROM law_processes WHERE process_id = ?) AS defendant`, [registered.id]))[0][0];
    const before = await snapshot();
    const start = Date.now() + 1000;
    const at = (seconds: number) => new Date(start + seconds * 1000);

    await service.request(lead, 'lead', cnj);
    expect(await service.runDue(10, at(0))).toBe(1);
    expect((await service.list(lead, 'lead', cnj)).consultations).toMatchObject([{ status: 'pending', consultedAt: null }]);
    expect(await service.runDue(10, at(0))).toBe(0);
    answer = 'hang';
    expect(await service.runDue(10, at(2))).toBe(1);
    // The wait before the next attempt counts from the failure, after the time limit ran out.
    const [[retry]] = await pool.execute<RowDataPacket[]>(`SELECT next_attempt_at AS next FROM law_court_consultations
      WHERE process_id = ?`, [registered.id]);
    expect((retry!.next as Date).getTime()).toBeGreaterThanOrEqual(at(2).getTime() + 2000 + 45);
    answer = [];
    expect(await service.runDue(10, at(10))).toBe(1);
    const [empty] = (await service.list(lead, 'lead', cnj)).consultations;
    expect(empty).toMatchObject({ status: 'done', news: false, entries: [] });
    expect(empty!.notice).toContain('não significa');

    answer = [{ date: '2026-12-01', title: 'Movimentação sintética' }];
    await service.request(lead, 'lead', cnj);
    await service.runDue(10, at(60));
    expect((await service.list(lead, 'lead', cnj)).consultations[0]).toMatchObject({ news: true, entries: answer });
    await service.markSeen(lead, 'lead', cnj);

    // After the last attempt it stops, keeping what had been obtained.
    answer = 'fail';
    await service.request(lead, 'lead', cnj);
    for (const seconds of [120, 130, 150]) await service.runDue(10, at(seconds));
    expect((await service.list(lead, 'lead', cnj)).consultations[0])
      .toMatchObject({ status: 'failed', news: false, entries: [{ title: 'Movimentação sintética' }] });
    expect(await snapshot()).toEqual(before);
  });

  it('completes the DataJud worker cycle with source, date, first-result news and no task mutation (REI-621)', async () => {
    const lead = sessionFor('lead-synthetic');
    const processes = new ProcessService(pool);
    const cnj = syntheticCnj('9820010');
    const { process: registered } = await processes.createOrReuse(lead, 'lead', {
      cnj, defendantName: 'Réu sintético do ciclo DataJud', confidentialityLevel: 0,
    });
    const entries = [{ date: '2024-05-10', title: 'Distribuição sintética' }, { date: '2024-06-01', title: 'Conclusão sintética' }];
    const source: CourtSource = { code: 'datajud', consult: async () => entries };
    const service = new CourtConsultationService(pool, [source], { timeoutMs: 200, maxAttempts: 2, retryBaseMs: 500 });
    const snapshot = async () => (await pool.execute<RowDataPacket[]>(`SELECT
      (SELECT COUNT(*) FROM law_work_items WHERE process_id = ?) AS linkedTasks,
      (SELECT COUNT(*) FROM law_work_items) AS totalTasks,
      (SELECT defendant_name FROM law_processes WHERE process_id = ?) AS defendant,
      (SELECT confidentiality_level FROM law_processes WHERE process_id = ?) AS secrecy`,
    [registered.id, registered.id, registered.id]))[0][0];
    const before = await snapshot();

    await service.request(lead, 'lead', cnj);
    expect((await service.list(lead, 'lead', cnj))).toMatchObject({
      available: true,
      consultations: [{ source: 'datajud', status: 'pending', consultedAt: null, news: false, entries: [] }],
    });
    expect(await service.runDue(1, new Date())).toBe(1);
    const listed = await service.list(lead, 'lead', cnj);
    expect(listed.consultations[0]).toMatchObject({
      source: 'datajud', status: 'done', news: true, entries,
    });
    expect(listed.consultations[0]!.consultedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(listed.consultations[0]!.notice).toContain('data indicada');
    const [[row]] = await pool.execute<RowDataPacket[]>(`SELECT has_news AS news FROM law_court_consultations WHERE process_id = ?`,
      [registered.id]);
    expect(Number(row!.news)).toBe(1);
    expect(await snapshot()).toEqual(before);
  });

  it('keeps task list preferences per user and unit', async () => {
    const listing = new WorkListingService(pool);
    const server = sessionFor('server-synthetic');
    const defaults = await listing.readPreferences(server);
    await listing.savePreferences(server, { ...defaults, density: 'comfortable' });
    await listing.savePreferences(server, { ...defaults, theme: 'dark' });
    expect(await listing.readPreferences(server)).toEqual({ ...defaults, theme: 'dark' });
    expect(await listing.readPreferences(sessionFor('lead-synthetic'))).toEqual(defaults);
    expect(await listing.readPreferences(sessionFor('server-synthetic', 'other-unit'))).toEqual(defaults);
  });
});
