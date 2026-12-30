import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';
import { TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Deadline and competence integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const unit = [tenant.organizationId, tenant.unitId];
const space = 'deadline-competence-synthetic';
const session = (subject: string): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
});
const lead = session('lead-synthetic');

integration('the competence of the process decides how the days are counted', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService;
  let saved: RowDataPacket[] = [];
  const [civil, criminal, undefinedOne, secret] = ['9700201', '9700202', '9700203', '9700204'].map(syntheticCnj) as [string, string, string, string];
  const activate = (code: string) => pool.execute(`INSERT INTO law_unit_competences (organization_id, unit_id, competence_code) VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE status = 'active'`, [...unit, code]);
  const ruleOf = async (id: string) => (await pool.execute<RowDataPacket[]>('SELECT deadline_rule AS rule FROM law_work_items WHERE work_item_id = ?', [id]))[0][0]!.rule;
  const planOf = async (id: string) => (await pool.execute<RowDataPacket[]>('SELECT deadline_rule AS rule FROM law_expedition_plan_tasks WHERE expedition_id = ? ORDER BY position', [id]))[0].map((row) => row.rule);
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool);
    [saved] = await pool.execute<RowDataPacket[]>('SELECT competence_code AS code, status FROM law_unit_competences WHERE organization_id = ? AND unit_id = ?', unit);
    await pool.execute("UPDATE law_unit_competences SET status = 'removed' WHERE organization_id = ? AND unit_id = ?", unit);
    await activate('criminal'); await activate('civel');
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'deadline-competence', 'Deadline competence', 'active')`, [...unit, space]);
    await expeditions.initializeCatalog(lead, space);
    const processes = new ProcessService(pool);
    await processes.createOrReuse(lead, 'lead', { cnj: civil, confidentialityLevel: 0, competence: 'civel' });
    await processes.createOrReuse(lead, 'lead', { cnj: criminal, confidentialityLevel: 0, competence: 'criminal' });
    await processes.createOrReuse(lead, 'lead', { cnj: undefinedOne, confidentialityLevel: 0 });
    await processes.createOrReuse(lead, 'lead', { cnj: secret, confidentialityLevel: 5, competence: 'civel' });
  }, 60_000);
  afterAll(async () => {
    // A unidade sintética é de todas as suítes: volta às competências que tinha.
    await pool?.execute('DELETE FROM law_unit_competences WHERE organization_id = ? AND unit_id = ?', unit);
    for (const row of saved) await pool.execute('INSERT INTO law_unit_competences (organization_id, unit_id, competence_code, status) VALUES (?, ?, ?, ?)', [...unit, row.code, row.status]);
    await pool?.end();
  });

  it('stores the concrete rule in the task and in the plan, and keeps the open ones when the competence changes', async () => {
    const base = { points: 1, minimumPriority: 'low' as const, maximumDays: 5, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
    const model = await models.create(lead, space, { ...base, name: 'Pela competência', deadlineRule: 'COMPETENCE' });
    const fixed = await models.create(lead, space, { ...base, name: 'Sempre corridos' });
    const listed = await models.list(lead, space);
    expect(listed.map((item) => [item.name, item.versions[0]!.deadlineRule]).sort()).toEqual([['Pela competência', 'COMPETENCE'], ['Sempre corridos', 'CPP_798']]);
    const template = await expeditions.createTemplate(lead, space, { name: 'Pela competência do processo', tasks: [model, fixed, model].map((item) => ({ title: item.name, dueInDays: 5, taskModelId: item.id })) });
    const create = (processCnj: string) => expeditions.createFromTemplate(lead, 'lead', space, { processCnj, origin: 'Despacho', priority: 'medium', templateId: template.id });

    const ofCivil = await create(civil);
    expect(await ruleOf(ofCivil.tasks[0]!.id)).toBe('CPC_219');
    expect(await planOf(ofCivil.id)).toEqual(['CPC_219', 'CPP_798', 'CPC_219']);
    const ofCriminal = await create(criminal);
    expect(await planOf(ofCriminal.id)).toEqual(['CPP_798', 'CPP_798', 'CPP_798']);
    // Competência ainda por definir em unidade com regras diferentes: dias corridos, que vencem antes.
    expect(await planOf((await create(undefinedOne)).id)).toEqual(['CPP_798', 'CPP_798', 'CPP_798']);

    const loose = await expeditions.createStandaloneTask(lead, 'lead', space, { processCnj: civil, taskModelId: model.id });
    expect(await ruleOf(loose.id)).toBe('CPC_219');
    const added = await expeditions.addTask(lead, 'lead', space, ofCivil.id, { taskModelId: model.id });
    expect(await ruleOf(added.id)).toBe('CPC_219');

    // O que a previsão diz é o que a criação grava; número que a pessoa não pode ler responde como o que não existe.
    const rules = async (who: LawSession, role: 'lead' | 'server', cnj?: string) => (await expeditions.forecast(who, role, new Date(), [{ dueInDays: 5, deadlineRule: 'COMPETENCE' }], cnj)).rules[0];
    expect(await rules(lead, 'lead', civil)).toBe('CPC_219');
    expect(await rules(lead, 'lead', secret)).toBe('CPC_219');
    expect(await rules(session('server-synthetic'), 'server', secret)).toBe('CPP_798');
    expect(await rules(lead, 'lead')).toBe('CPP_798');

    // Corrigir a competência vale para o que for criado depois; o plano já aberto continua como nasceu.
    await new ProcessService(pool).update(lead, 'lead', civil, { competence: 'criminal' });
    expect(await planOf(ofCivil.id)).toEqual(['CPC_219', 'CPP_798', 'CPC_219']);
    expect(await planOf((await create(civil)).id)).toEqual(['CPP_798', 'CPP_798', 'CPP_798']);

    // Unidade só com competências de dias úteis: sem processo definido, dias úteis.
    await pool.execute("UPDATE law_unit_competences SET status = 'removed' WHERE organization_id = ? AND unit_id = ? AND competence_code = 'criminal'", unit);
    expect(await rules(lead, 'lead')).toBe('CPC_219');
  });
});
