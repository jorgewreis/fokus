import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionAnswerLockedError, ExpeditionRuleLimitError, ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';
import { TemplateDraftConflictError, TemplateDraftService } from '../src/template-drafts.js';
import { WorkListingService } from '../src/work-listing.js';
import { TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Expedition sequence integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'expedition-sequence-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('expedition tasks run in sequence', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService;
  const cnj = syntheticCnj('9700091');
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
      VALUES (?, ?, ?, 'expedition-sequence', 'Expedition sequence', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da sequência', confidentialityLevel: 0 });
  }, 60_000);
  afterAll(async () => pool?.end());
  const loose = async () => (await models.list(lead, space)).find((model) => model.name === 'Incluída')?.id
    ?? (await models.create(lead, space, { ...base, name: 'Incluída', maximumDays: 2 })).id;
  const bare = (title: string) => title.replace(/^TAR\d+ - /, '');
  const create = (templateId: string, more: { answers?: number[]; includedPositions?: number[]; priority?: 'low' | 'medium' | 'high' } = {}) =>
    expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Audiência', priority: 'medium', templateId, ...more });
  const read = async (id: string) => (await expeditions.get(lead, 'lead', space, id))!;
  const shape = async (id: string) => { const item = await read(id); return { tasks: item.tasks.map((task) => bare(task.title)), upcoming: item.upcoming!.map((task) => task.title), stage: item.stage }; };
  const finish = async (id: string, title: string) => {
    const task = (await read(id)).tasks.find((item) => bare(item.title) === title && item.stage !== 'completed')!;
    await expeditions.transitionTask(lead, 'lead', space, task.id, 'completed');
  };
  const days = (title: string, more: object = {}) => ({ title, dueInDays: 2, ...more });

  it('releases the next step only when the current one ends, counts its deadline from there, and concludes after the last', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Assinar ofício', maximumDays: 3, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Expedição de ofício', minimumPriority: 'high', overdueDaysPerLevel: 7,
      tasks: [days('Minutar'), { title: model.name, dueInDays: 3, taskModelId: model.id }, days('Enviar'), days('Comunicar a defesa', { startsWithPrevious: true })] });
    expect(template.versions[0]).toMatchObject({ minimumPriority: 'high', overdueDaysPerLevel: 7 });
    const { id, priority } = await create(template.id);
    expect(priority).toBe('high');
    expect(await shape(id)).toEqual({ tasks: ['Minutar'], upcoming: ['Assinar ofício', 'Enviar', 'Comunicar a defesa'], stage: 'pending' });
    const listed = Object.values(await new WorkListingService(pool).listExpeditions(lead, 'lead', space, {} as never)).find(Array.isArray)!.find((item: { id: string }) => item.id === id);
    expect(listed).toMatchObject({ tasks: 4, completed: 0 });

    const before = Date.now();
    await finish(id, 'Minutar');
    expect(await shape(id)).toEqual({ tasks: ['Minutar', 'Assinar ofício'], upcoming: ['Enviar', 'Comunicar a defesa'], stage: 'in_progress' });
    // Na lista de tarefas, as etapas que ainda não nasceram também contam. As duas últimas começam juntas: são três etapas, e uma está feita.
    const grouped = (await new WorkListingService(pool).listTasks(lead, 'lead', space, {} as never)).groups.find((group) => group.expeditionId === id);
    expect(grouped).toMatchObject({ step: { position: 2, total: 3 }, progress: 33 });
    const signing = await taskRow((await read(id)).tasks[1]!.id);
    expect(signing).toMatchObject({ rule: 'CPC_219', days: 3, modelId: model.id, points: 3 });
    expect(new Date(signing.startedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
    const [tracking] = await pool.execute<RowDataPacket[]>('SELECT base_priority AS base, days_per_level AS days FROM law_task_model_tracking WHERE task_id = ?', [(await read(id)).tasks[1]!.id]);
    expect(tracking[0]).toMatchObject({ base: 'high', days: 7 });

    await finish(id, 'Assinar ofício');
    expect((await shape(id)).tasks.sort()).toEqual(['Assinar ofício', 'Comunicar a defesa', 'Enviar', 'Minutar']);
    // Uma tarefa incluída à mão não segura a sequência, mas a expedição só termina com ela.
    const added = await expeditions.addTask(lead, 'lead', space, id, { taskModelId: await loose(), assigneeSubject: 'server-synthetic' });
    await Promise.all([finish(id, 'Enviar'), finish(id, 'Comunicar a defesa')]);
    expect((await shape(id)).stage).toBe('in_progress');
    await expeditions.cancel(lead, 'lead', space, added.id, 'Não precisa', true);
    expect((await shape(id)).stage).toBe('completed');
    // Concluída, ela só sai da lista de quem pede as ativas.
    const listing = new WorkListingService(pool);
    const ids = async (query: { open?: boolean }) => (await listing.listExpeditions(lead, 'lead', space, query)).items.map((item) => item.id);
    expect(await ids({})).toContain(id);
    expect(await ids({ open: true })).not.toContain(id);
  });

  it('releases the next step once when two tasks end at the same time, and cancelling a task also moves on', async () => {
    const template = await expeditions.createTemplate(lead, space, { name: 'Simultâneas', tasks: [days('A'), days('B', { startsWithPrevious: true }), days('C'), days('D')] });
    for (let round = 0; round < 4; round += 1) {
      const { id } = await create(template.id);
      await Promise.all([finish(id, 'A'), finish(id, 'B')]);
      expect((await shape(id)).tasks.sort()).toEqual(['A', 'B', 'C']);
      const third = (await read(id)).tasks.find((task) => bare(task.title) === 'C')!;
      await expeditions.cancel(lead, 'lead', space, third.id, undefined, true);
      expect((await shape(id)).upcoming).toEqual([]);
      await finish(id, 'D');
      expect((await shape(id)).stage).toBe('completed');
    }
  });

  it('uses free options in the questions, and lets the answer change until the sequence reaches the task that depends on it', async () => {
    const template = await expeditions.createTemplate(lead, space, { name: 'Forma de envio', questions: [{ text: 'Como enviar?', options: ['Pelo sistema', 'Por e-mail', 'Pelos dois'] }, 'Precisa de resposta?'],
      tasks: [days('Expedir'), days('Protocolar', { entry: 'conditional', conditions: [{ question: 1, option: 1 }, { question: 1, option: 3, join: 'or' }] }),
        days('Enviar e-mail', { entry: 'conditional', startsWithPrevious: true, conditions: [{ question: 1, option: 2 }, { question: 1, option: 3, join: 'or' }] }),
        days('Juntar recibo', { entry: 'optional' }), days('Certificar resposta', { entry: 'conditional', question: 2 })] });
    await expect(create(template.id, { answers: [4, 1] })).rejects.toBeInstanceOf(TypeError);
    const { id } = await create(template.id, { answers: [1, 2], includedPositions: [4] });
    expect(await shape(id)).toMatchObject({ tasks: ['Expedir'], upcoming: ['Protocolar', 'Juntar recibo'] });
    expect((await read(id)).questions).toEqual([
      { position: 1, text: 'Como enviar?', options: ['Pelo sistema', 'Por e-mail', 'Pelos dois'], answer: 1, changeable: true },
      { position: 2, text: 'Precisa de resposta?', options: ['Sim', 'Não'], answer: 2, changeable: true }]);
    await expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 3 }]);
    expect((await shape(id)).upcoming).toEqual(['Protocolar', 'Enviar e-mail', 'Juntar recibo']);
    await expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 2 }]);
    await finish(id, 'Expedir');
    expect(await shape(id)).toMatchObject({ tasks: ['Expedir', 'Enviar e-mail'], upcoming: ['Juntar recibo'] });
    await expect(expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 1 }])).rejects.toBeInstanceOf(ExpeditionAnswerLockedError);
    await expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 2, option: 1 }]);
    expect((await shape(id)).upcoming).toEqual(['Juntar recibo', 'Certificar resposta']);
    expect((await read(id)).questions!.map((question) => question.changeable)).toEqual([false, true]);
  });

  it('releases many expeditions at the same time without waiting for a second connection', async () => {
    const template = await expeditions.createTemplate(lead, space, { name: 'Muitas ao mesmo tempo', questions: ['Certifica?'], tasks: [days('A'), days('B'), days('C', { entry: 'conditional', question: 1 })] });
    const ids: string[] = [];
    for (let index = 0; index < 24; index += 1) ids.push((await create(template.id, { answers: [2] })).id);
    await Promise.all(ids.map((id) => expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 1 }])));
    await Promise.all(ids.map((id) => finish(id, 'A')));
    for (const id of ids) expect((await shape(id)).upcoming).toEqual(['C']);
  }, 60_000);

  it('keeps the terms of a task model archived while the expedition is still running', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Etapa arquivada', maximumDays: 4, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Vai perder o modelo', tasks: [days('A'), { title: model.name, dueInDays: 4, taskModelId: model.id }] });
    const { id } = await create(template.id);
    await expeditions.publishTemplateVersion(lead, space, template.id, [days('A')]);
    await models.archive(lead, space, model.id);
    await finish(id, 'A');
    const task = (await read(id)).tasks[1]!;
    expect(task.assigneeSubject).toBe('server-synthetic');
    expect(await taskRow(task.id)).toMatchObject({ modelId: model.id, points: 3, rule: 'CPC_219', days: 4 });
  });

  it('keeps the allocation chosen at creation for a task released later', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Com regra', maximumDays: 2 });
    const tasks = ['A', 'B', 'C'].map((title) => (title === 'A' ? days('A') : { title: model.name, dueInDays: 2, taskModelId: model.id, ...(title === 'C' ? { startsWithPrevious: true } : {}) }));
    const template = await expeditions.createTemplate(lead, space, { name: 'Autoatribuição depois', tasks });
    const { id } = await expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Audiência', priority: 'medium', templateId: template.id, allocationModes: ['self_claim', 'self_claim', null] });
    await finish(id, 'A');
    expect((await read(id)).tasks.slice(1).map((task) => task.assigneeSubject).sort()).toEqual([null, 'server-synthetic'].sort());
  });

  it('locks the answer of a template version that stores the question only in the task', async () => {
    const template = await expeditions.createTemplate(lead, space, { name: 'Pergunta única', questions: ['Certifica?'], tasks: [days('A'), days('B', { entry: 'conditional', question: 1 }), days('C')] });
    await pool.execute('DELETE FROM law_expedition_template_task_conditions WHERE template_id = ?', [template.id]);
    const { id } = await create(template.id, { answers: [1] });
    expect((await read(id)).questions![0]!.changeable).toBe(true);
    await finish(id, 'A');
    expect((await read(id)).questions![0]!.changeable).toBe(false);
  });

  it('releases at once the task an answer brings in when everything before it is already finished', async () => {
    const template = await expeditions.createTemplate(lead, space, { name: 'Resposta tardia', questions: ['Certifica?'],
      tasks: [days('Expedir'), days('Certificar', { entry: 'conditional', question: 1 })] });
    const { id } = await create(template.id, { answers: [2] });
    await expeditions.addTask(lead, 'lead', space, id, { taskModelId: await loose(), assigneeSubject: 'server-synthetic' });
    await finish(id, 'Expedir');
    await expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 1 }]);
    const now = await shape(id);
    expect(now.tasks).toContain('Certificar');
    expect(now).toMatchObject({ upcoming: [], stage: 'in_progress' });
  });

  it('counts by the rule of the model a task that only enters after a newer version was published, and checks the limits on the whole plan', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Certificar em dias úteis', maximumDays: 6, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Versão antiga', questions: ['Certifica?'],
      tasks: [days('Expedir'), { title: model.name, dueInDays: 6, taskModelId: model.id, entry: 'conditional', question: 1 }] });
    const { id } = await create(template.id, { answers: [2] });
    await expeditions.publishTemplateVersion(lead, space, template.id, [days('Outra')]);
    await expeditions.changeAnswers(lead, 'lead', space, id, [{ question: 1, option: 1 }]);
    await finish(id, 'Expedir');
    const row = await taskRow((await read(id)).tasks[1]!.id);
    expect(row.rule).toBe('CPC_219');
    expect(new Date(row.dueAt).getTime() - new Date(row.startedAt).getTime()).toBeGreaterThan(7.5 * 86_400_000);

    const long = await expeditions.createTemplate(lead, space, { name: 'Três passos', tasks: [days('A'), days('B'), days('C')] });
    const limit = (max: number | null) => pool.execute('UPDATE law_work_item_hierarchy_rules SET min_children = 2, max_children = ? WHERE space_id = ?', [max, space]);
    await limit(2);
    await expect(create(long.id)).rejects.toBeInstanceOf(ExpeditionRuleLimitError);
    // A tarefa incluída à mão e as que ainda vão ser liberadas contam para o limite.
    const answered = await expeditions.createTemplate(lead, space, { name: 'Dois lugares', questions: ['Certifica?'], tasks: [days('A'), days('B'), days('C', { entry: 'conditional', question: 1 })] });
    const full = await create(answered.id, { answers: [2] });
    const extra = { taskModelId: await loose(), assigneeSubject: 'server-synthetic' };
    await expect(expeditions.addTask(lead, 'lead', space, full.id, extra)).rejects.toBeInstanceOf(ExpeditionRuleLimitError);
    await limit(3);
    await expeditions.addTask(lead, 'lead', space, full.id, extra);
    await expect(expeditions.changeAnswers(lead, 'lead', space, full.id, [{ question: 1, option: 1 }])).rejects.toBeInstanceOf(ExpeditionRuleLimitError);
    expect((await shape(full.id)).upcoming).toEqual(['B']);
    await limit(null);
    expect((await shape((await create(long.id)).id)).upcoming).toEqual(['B', 'C']);
    await pool.execute('UPDATE law_work_item_hierarchy_rules SET min_children = 1 WHERE space_id = ?', [space]);
  });

  it('keeps one draft per template until it is published, and forecasts the dates step by step', async () => {
    const drafts = new TemplateDraftService(pool);
    const template = await expeditions.createTemplate(lead, space, { name: 'Com rascunho', tasks: [days('Minutar')] });
    const content = { name: 'Com rascunho', tasks: [], questions: [{ text: '', options: ['Sim', ''] }], act: 'Despacho' };
    const first = '10000000-0000-4000-8000-000000000001'; const second = '10000000-0000-4000-8000-000000000002';
    await drafts.save(lead, space, first, template.id, content);
    await drafts.save(lead, space, first, template.id, { ...content, name: 'Mudou' });
    await expect(drafts.save(lead, space, second, template.id, content)).rejects.toBeInstanceOf(TemplateDraftConflictError);
    const other = await expeditions.createTemplate(lead, space, { name: 'Duas abas', tasks: [days('Minutar')] });
    const tabs = ['20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'];
    const saved = await Promise.allSettled(tabs.map((tab) => drafts.save(lead, space, tab, other.id, { ...content, name: tab })));
    expect(saved.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const kept = (await drafts.list(lead, space)).find((draft) => draft.templateId === other.id)!;
    expect(kept.content.name).toBe(kept.id);
    await drafts.discard(lead, space, kept.id);
    await drafts.save(lead, space, second, null, content);
    expect((await drafts.list(lead, space)).map((draft) => [draft.id, draft.templateId, draft.content.name]).sort()).toEqual([[first, template.id, 'Mudou'], [second, null, 'Com rascunho']]);
    await expeditions.publishTemplateVersion(lead, space, template.id, [days('Minutar'), days('Enviar')], [], { draftId: first, name: 'Nome novo' });
    expect((await expeditions.getTemplate(lead, space, template.id))!).toMatchObject({ name: 'Nome novo', currentVersion: 2 });
    await drafts.discard(lead, space, second);
    expect(await drafts.list(lead, space)).toEqual([]);
    // O modelo publicado guarda a sugestão de que partiu, também depois de uma versão nova.
    const fromSuggestion = await expeditions.createTemplate(lead, space, { name: 'De uma sugestão', suggestion: 'jecrim_transacao', tasks: [days('Minutar')] });
    expect(fromSuggestion.suggestion).toBe('jecrim_transacao');
    expect((await expeditions.publishTemplateVersion(lead, space, fromSuggestion.id, [days('Enviar')])).suggestion).toBe('jecrim_transacao');
    expect((await expeditions.getTemplate(lead, space, template.id))!).not.toHaveProperty('suggestion');

    const { dues, rules } = await expeditions.forecast(lead, 'lead', new Date('2027-03-01T15:00:00Z'), [{ dueInDays: 2, deadlineRule: 'CPC_219' }, { dueInDays: 1, deadlineRule: 'CPC_219' },
      { dueInDays: 1, deadlineRule: 'CPC_219', startsWithPrevious: true }, { dueInDays: 5, deadlineRule: 'CPC_219' }]);
    expect(dues.map((due) => due.toISOString().slice(0, 10))).toEqual(['2027-03-03', '2027-03-04', '2027-03-04', '2027-03-11']);
    expect(rules).toEqual(['CPC_219', 'CPC_219', 'CPC_219', 'CPC_219']);
  });
});
