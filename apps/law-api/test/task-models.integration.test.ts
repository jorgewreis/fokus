import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { TaskModelNameTakenError, TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Task model integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const unit = 'synthetic-unit';
const space = 'task-models-synthetic';
const session: LawSession = {
  issuer, subject: 'server-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: org, unitId: unit },
};

integration('task models in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let models: TaskModelService;
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'task-models', 'Task models', 'active')`, [org, unit, space]);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('publishes versions without changing the earlier one and keeps ordered rules', async () => {
    const created = await models.create(session, space, {
      name: 'Expedir', points: 3, minimumPriority: 'high', maximumDays: 5,
      rules: [{ criterion: 'role', role: 'server', conditions: { actClasses: ['Mandado de citação'] } }, { criterion: 'least_loaded' }],
    });
    expect(created).toMatchObject({ name: 'Expedir', status: 'active', currentVersion: 1 });
    expect(created.versions[0]?.rules.map((rule) => rule.criterion)).toEqual(['role', 'least_loaded']);
    expect(created.versions[0]?.rules[0]?.conditions).toEqual({ actClasses: ['Mandado de citação'] });

    const next = await models.publishVersion(session, space, created.id, {
      name: 'Expedir', points: 4, minimumPriority: 'urgent', maximumDays: 3, overdueDaysPerLevel: 3, rules: [],
      stages: [{ name: 'Em minuta', maximumDays: 2, notify: 'assignee' }, { name: 'Em revisão', maximumDays: 1, notify: 'both' }],
    });
    expect(next.currentVersion).toBe(2);
    expect(next.versions.map((version) => [version.number, version.points, version.rules.length])).toEqual([[1, 3, 2], [2, 4, 0]]);
    expect(next.versions[1]).toMatchObject({ minimumPriority: 'urgent', maximumDays: 3, overdueDaysPerLevel: 3 });
    expect(next.versions[0]?.stages).toEqual([]);
    expect(next.versions[1]?.stages).toEqual([
      { position: 1, name: 'Em minuta', maximumDays: 2, notify: 'assignee', nature: 'common', transitions: [2] },
      { position: 2, name: 'Em revisão', maximumDays: 1, notify: 'both', nature: 'common', transitions: [0, 1] },
    ]);
  });

  it('refuses a second model in use with the same name', async () => {
    const input = { name: 'Certificar', points: 1, minimumPriority: 'low' as const, maximumDays: 2, rules: [] };
    const first = await models.create(session, space, input);
    await expect(models.create(session, space, input)).rejects.toBeInstanceOf(TaskModelNameTakenError);
    await models.archive(session, space, first.id);
    await expect(models.create(session, space, input)).resolves.toMatchObject({ name: 'Certificar', status: 'active' });
  });

  it('migrates the current expedition template tasks once, pending review', async () => {
    await new ExpeditionService(pool).createTemplate(session, space, {
      name: 'Citação', tasks: [{ title: 'Minutar mandado', dueInDays: 2 }, { title: 'Registrar envio', dueInDays: 5 }],
    });
    expect(await models.migrateFromExpeditionTemplates(session, space)).toEqual({ created: 2, existing: 0 });
    expect(await models.migrateFromExpeditionTemplates(session, space)).toEqual({ created: 0, existing: 2 });
    const migrated = (await models.list(session, space)).filter((model) => model.status === 'pending_review');
    expect(migrated.map((model) => [model.name, model.versions[0]?.maximumDays, model.versions[0]?.points, model.versions[0]?.minimumPriority]))
      .toEqual([['Minutar mandado', 2, 1, 'low'], ['Registrar envio', 5, 1, 'low']]);
  });

  it('archives a model', async () => {
    const created = await models.create(session, space, { name: 'Arquivável', points: 2, minimumPriority: 'medium', maximumDays: 7, rules: [] });
    await models.archive(session, space, created.id);
    expect((await models.list(session, space)).find((model) => model.id === created.id)?.status).toBe('archived');
  });
});
