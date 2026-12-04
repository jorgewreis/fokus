import type { LawSession } from '@fokus/auth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { AuthorizationDeniedError, AuthorizationService, WorkItemNotFoundError } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessNotFoundError, ProcessService } from '../src/processes.js';
import { MysqlLawProfileStore } from '../src/tenancy.js';
import {
  InvalidDefaultAssigneeError, TaskCatalogAlreadyInitializedError, TaskCatalogService, TaskTypeNotFoundError,
  WorkSpaceNotFoundError,
} from '../src/task-catalog.js';
import {
  ExpeditionInvalidStateError, ExpeditionItemNotFoundError, ExpeditionService, ExpeditionTemplateInUseError,
} from '../src/expeditions.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer,
  subject,
  issuedAt: Date.now(),
  authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'],
  tenant: { organizationId: 'synthetic-org', unitId },
});

integration('isolated MySQL security regression checks', () => {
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
    authorization = new AuthorizationService(pool);
  });

  afterAll(async () => pool?.end());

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
    await profiles.saveDisplayName(issuer, server.subject, server.tenant, 'Pessoa Sintética');
    expect(await profiles.read(server)).toEqual({ displayName: 'Pessoa Sintética', unitName: 'Synthetic Unit One' });
    expect(await profiles.read(sessionFor('server-synthetic', 'other-unit')))
      .toEqual({ displayName: null, unitName: 'Synthetic Unit Two' });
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

    const [events] = await pool.execute<Array<RowDataPacket & { action_code: string; event_data: { confidentialityLevel: number } }>>(`
      SELECT action_code, event_data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'process' AND resource_id = ?
      ORDER BY occurred_at
    `, [server.tenant.organizationId, server.tenant.unitId, created.process.id]);
    expect(events.map((event) => event.action_code)).toEqual(['process.created', 'process.reused']);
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
    expect(result.workflow?.stages.map((stage) => stage.code)).toEqual(['pending', 'in_progress', 'completed', 'cancelled']);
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
    expect(await service.get(lead, 'lead', spaceId, expedition.id)).toBeNull();
    await expect(service.transitionTask(lead, 'lead', spaceId, expedition.tasks[0]!.id, 'completed'))
      .rejects.toBeInstanceOf(ExpeditionItemNotFoundError);
    await expect(authorization.changeWorkAssignment(lead, expedition.tasks[0]!.id, 'lead-synthetic', true))
      .rejects.toBeInstanceOf(WorkItemNotFoundError);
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
    await authorization.changeWorkAssignment(lead, expedition.tasks[0]!.id, 'lead-synthetic', true);
    expect((await service.get(lead, 'lead', spaceId, expedition.id))?.tasks[0]?.assigneeSubject).toBe('lead-synthetic');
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
      name: 'Intimação de testemunha', tasks: [{ title: 'Preparar intimação', dueInDays: 3 }],
    });
    expect(templateV1).toMatchObject({ currentVersion: 1, versions: [{ number: 1, tasks: [{ dueInDays: 3 }] }] });
    const expedition = await service.createFromTemplate(server, 'server', spaceId, {
      processCnj: '0000832-36.1997.8.19.0001', origin: 'Audiência', priority: 'medium',
      determinationTitle: 'Cumprir determinação', templateId: templateV1.id,
      startAt: '2027-01-01T12:00:00.000Z', assigneeSubjects: ['server-synthetic'],
    });
    expect(expedition.tasks[0]?.dueAt).toBe('2027-01-04T12:00:00.000Z');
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
      { number: 1, tasks: [{ title: 'Preparar intimação', dueInDays: 3 }] },
      { number: 2, tasks: [{ title: 'Preparar intimação revisada' }, { title: 'Confirmar recebimento' }] },
    ] });
    await service.migrateExpedition(server, 'server', spaceId, expedition.id, templateV1.id);
    const afterMigration = await service.get(server, 'server', spaceId, expedition.id);
    expect(afterMigration?.tasks).toHaveLength(2);
    expect(afterMigration?.tasks[0]?.stage).toBe('completed');
    expect(afterMigration?.tasks[0]?.title).toBe('Preparar intimação');
    expect(afterMigration?.tasks[1]).toMatchObject({ title: 'Confirmar recebimento', stage: 'pending' });
    const [snapshots] = await pool.execute<Array<RowDataPacket & { template_version_number: number; due_in_days: number }>>(`SELECT
      template_version_number, due_in_days FROM law_expedition_task_snapshots WHERE organization_id = ? AND unit_id = ? AND expedition_id = ?
      ORDER BY template_version_number, template_position`, ['synthetic-org', 'synthetic-unit', expedition.id]);
    expect(snapshots.map((snapshot) => Number(snapshot.template_version_number))).toEqual([1, 2, 2]);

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
    const lead = sessionFor('lead-synthetic');
    expect(await service.taskStageHistory(lead, 'lead', spaceId, task.id)).toBeNull();
    await expect(service.transitionTask(lead, 'lead', spaceId, task.id, 'completed')).rejects.toBeInstanceOf(ExpeditionItemNotFoundError);
    await pool.execute(`UPDATE law_processes SET confidentiality_level = 0
      WHERE organization_id = ? AND unit_id = ? AND process_id = ?`, ['synthetic-org', 'synthetic-unit', task.processId]);
  });

  it('propagates task progress to the expedition and its determination with history', async () => {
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
    const taskId = (title: string) => expedition.tasks.find((item) => item.title === title)!.id;
    const read = () => service.get(server, 'server', spaceId, expedition.id);

    await service.transitionTask(server, 'server', spaceId, taskId('Primeira'), 'cancelled');
    expect(await read()).toMatchObject({ stage: 'pending', determination: { stage: 'pending' } });
    await service.transitionTask(server, 'server', spaceId, taskId('Segunda'), 'completed');
    expect(await read()).toMatchObject({ stage: 'in_progress', determination: { stage: 'in_progress' } });
    await service.transitionTask(server, 'server', spaceId, taskId('Terceira'), 'cancelled');
    expect(await read()).toMatchObject({ stage: 'completed', determination: { stage: 'completed' } });

    const [history] = await pool.execute<Array<RowDataPacket & { work_item_id: string; count: number }>>(`SELECT work_item_id, COUNT(*) AS count
      FROM law_work_item_stage_history WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND work_item_id IN (?, ?)
      GROUP BY work_item_id`, ['synthetic-org', 'synthetic-unit', spaceId, expedition.id, expedition.determination.id]);
    expect(history.map((row) => Number(row.count))).toEqual([2, 2]);
  });
});
