import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { DeadlineEngine } from '../src/deadline-engine.js';
import { ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';
import { TaskModelInUseError, TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Template task model integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'template-links-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('expedition templates follow their task models', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService;
  const cnj = syntheticCnj('9700001');
  const base = { points: 3, minimumPriority: 'low' as const, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
  const taskRow = async (id: string) => (await pool.execute<RowDataPacket[]>(`SELECT wi.title, wi.due_at AS dueAt, wi.deadline_rule AS rule,
    wi.deadline_started_at AS startedAt, wi.deadline_days AS days, tr.model_id AS modelId, pv.task_points AS points FROM law_work_items AS wi
    LEFT JOIN law_task_model_tracking AS tr ON tr.task_id = wi.work_item_id LEFT JOIN law_work_item_production_values AS pv ON pv.work_item_id = wi.work_item_id
    WHERE wi.work_item_id = ?`, [id]))[0][0]!;
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'template-links', 'Template links', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético prazos', confidentialityLevel: 0 });
  }, 60_000);
  afterAll(async () => pool?.end());
  const create = (templateId: string) => expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Audiência', priority: 'medium', templateId });

  it('counts business days in an expedition as in a standalone task, and keeps the origin of the count', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Expedir em dias úteis', maximumDays: 7, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Dias úteis', tasks: [{ title: model.name, dueInDays: 7, taskModelId: model.id }] });
    const created = await create(template.id);
    const row = await taskRow(created.tasks[0]!.id);
    expect(row).toMatchObject({ rule: 'CPC_219', days: 7, modelId: model.id, points: 3 });
    expect(new Date(row.dueAt).getTime()).toBe((await new DeadlineEngine(pool).count(tenant, new Date(row.startedAt), 7, 'CPC_219')).getTime());
    // Sete dias úteis passam sempre de um fim de semana.
    expect(new Date(row.dueAt).getTime() - new Date(row.startedAt).getTime()).toBeGreaterThan(8.5 * 86_400_000);
  });

  it('takes the current name and deadline of the task model, even linked only by name before the rename', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Enviar ofício', maximumDays: 5 });
    const template = await expeditions.createTemplate(lead, space, { name: 'Ligada pelo nome', tasks: [{ title: 'Enviar ofício', dueInDays: 5 }] });
    await models.publishVersion(lead, space, model.id, { ...base, name: 'Enviar ofício expedido', maximumDays: 2 });
    const read = await expeditions.getTemplate(lead, space, template.id);
    expect(read!.versions[0]!.tasks[0]).toMatchObject({ title: 'Enviar ofício expedido', dueInDays: 2, taskModelId: model.id });
    const row = await taskRow((await create(template.id)).tasks[0]!.id);
    expect(row.title).toMatch(/ - Enviar ofício expedido$/);
    expect(row).toMatchObject({ days: 2, modelId: model.id, points: 3 });
  });

  it('refuses to archive a task model that an active template uses, and accepts it after the template is archived', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Certificar', maximumDays: 3 });
    const template = await expeditions.createTemplate(lead, space, { name: 'Usa o modelo', tasks: [{ title: 'Certificar', dueInDays: 3 }] });
    await expect(models.archive(lead, space, model.id)).rejects.toBeInstanceOf(TaskModelInUseError);
    await expeditions.archiveOrDeleteTemplate(lead, space, template.id, false);
    await models.archive(lead, space, model.id);
    await expect(expeditions.createTemplate(lead, space, { name: 'Modelo arquivado', tasks: [{ title: 'Certificar', dueInDays: 3, taskModelId: model.id }] }))
      .rejects.toBeInstanceOf(TypeError);
  });

  it('migrates an open expedition counting from its start, and the task it adds follows its model', async () => {
    const first = await models.create(lead, space, { ...base, name: 'Minutar mandado', maximumDays: 2, deadlineRule: 'CPC_219' });
    const second = await models.create(lead, space, { ...base, name: 'Remeter à central', maximumDays: 4, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Mandado', tasks: [{ title: first.name, dueInDays: 2, taskModelId: first.id }] });
    const created = await create(template.id);
    const before = await taskRow(created.tasks[0]!.id);
    // A troca do prazo à mão apaga o início guardado na tarefa; a migração usa o da expedição.
    await expeditions.updateTask(lead, 'lead', space, created.tasks[0]!.id, { dueAt: new Date(Date.now() + 40 * 86_400_000).toISOString() });
    expect((await taskRow(created.tasks[0]!.id)).startedAt).toBeNull();
    await expeditions.publishTemplateVersion(lead, space, template.id, [{ title: first.name, dueInDays: 2, taskModelId: first.id }, { title: second.name, dueInDays: 4, taskModelId: second.id }]);
    // Anterior à sequência: sem plano.
    await pool.execute('DELETE FROM law_expedition_plan_tasks WHERE expedition_id = ?', [created.id]);
    await expeditions.migrateExpedition(lead, 'lead', space, created.id, template.id);
    const after = await expeditions.get(lead, 'lead', space, created.id);
    expect(after!.tasks).toHaveLength(2);
    expect((await taskRow(created.tasks[0]!.id)).dueAt).toEqual(before.dueAt);
    const added = await taskRow(after!.tasks.find((task) => task.id !== created.tasks[0]!.id)!.id);
    expect(added).toMatchObject({ rule: 'CPC_219', days: 4, modelId: second.id, points: 3 });
    expect(added.startedAt).toEqual(before.startedAt);
  });
});
