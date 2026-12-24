import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionRuleLimitError, ExpeditionService, ExpeditionInvalidStateError, SignatureClosedError, SignatureRequiredError } from '../src/expeditions.js';
import { AuthorizationService } from '../src/authorization.js';
import { DocumentNumberService } from '../src/document-numbers.js';
import { SignatureService } from '../src/signatures.js';
import { WorkListingService } from '../src/work-listing.js';
import { ProcessService } from '../src/processes.js';
import { SectorService } from '../src/sectors.js';
import { TaskModelInvalidError, TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Task performer integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'task-performer-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('who receives and who signs a task', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService; let sectorId: string; let officeId: string;
  const cnj = syntheticCnj('9700093');
  const as = (subject: string): LawSession => ({ ...lead, subject });
  const [ana, bruno, carla] = ['ana-performer', 'bruno-performer', 'carla-performer'];
  const base = { points: 2, minimumPriority: 'low' as const, maximumDays: 2, rules: [] };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool);
    for (const subject of [ana!, bruno!, carla!]) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status) VALUES (?, ?, ?, ?, 'active')`, [lead.issuer, subject, tenant.organizationId, tenant.unitId]);
      await pool.execute(`INSERT INTO law_user_unit_roles (issuer, subject, organization_id, unit_id, role_code, status) VALUES (?, ?, ?, ?, 'server', 'active')`, [lead.issuer, subject, tenant.organizationId, tenant.unitId]);
      await pool.execute(`INSERT INTO law_user_unit_role_profiles (issuer, subject, organization_id, unit_id, profile_key, role_code) VALUES (?, ?, ?, ?, 'server', 'server')`, [lead.issuer, subject, tenant.organizationId, tenant.unitId]);
    }
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'task-performer', 'Task performer', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da distribuição', confidentialityLevel: 0 });
    const service = new SectorService(pool);
    sectorId = (await service.create(lead, space, { name: 'Secretaria', headTitle: null, responsibleSubject: null, deputySubject: null, queue: [ana!, bruno!, carla!] })).id;
    officeId = (await service.list(lead, space)).find((sector) => sector.name === 'Gabinete')!.id;
  }, 60_000);
  afterAll(async () => pool?.end());
  const bare = (title: string) => title.replace(/^TAR\d+ - /, '');
  const model = (name: string, more: object = {}) => models.create(lead, space, { ...base, name, ...more });
  const template = async (name: string, tasks: Array<{ id: string; name: string }>, more: object[] = []) => (await expeditions.createTemplate(lead, space, { name,
    tasks: tasks.map((task, index) => ({ title: task.name, dueInDays: 2, taskModelId: task.id, ...more[index] })) })).id;
  const create = async (templateId: string) => (await expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Ofício', priority: 'medium', templateId })).id;
  const read = async (id: string) => (await expeditions.get(lead, 'lead', space, id))!;
  const tasksOf = async (id: string) => (await read(id)).tasks.map((task) => [bare(task.title), task.stage, task.assigneeSubject]);
  const current = async (id: string, name: string) => (await read(id)).tasks.find((task) => bare(task.title) === name && !['completed', 'cancelled'].includes(task.stage))!;
  const signaturesOf = (subject: string) => new SignatureService(pool).pending(as(subject), 'server', space);
  const absence = (subject: string, startsAgo: number, endsAgo: number) => pool.execute(`INSERT INTO law_staff_absences
    (organization_id, unit_id, absence_id, subject_issuer, subject, starts_on, ends_on, kind, created_by) VALUES (?, ?, UUID(), ?, ?, DATE_SUB(CURRENT_DATE, INTERVAL ? DAY), DATE_SUB(CURRENT_DATE, INTERVAL ? DAY), 'vacation', 'lead-synthetic')`,
  [tenant.organizationId, tenant.unitId, lead.issuer, subject, startsAgo, endsAgo]);

  it('gives the task of a sector to whoever received fewest points in 30 days, concluded or not, and skips who is away', async () => {
    const small = await model('Juntar', { sectorId }); const big = await model('Minutar', { sectorId, points: 5 });
    const one = await template('Pequena', [small]); const other = await template('Grande', [big]);
    const receive = async (templateId: string) => (await read(await create(templateId))).tasks[0]!;
    const first = await receive(other);
    expect(first.assigneeSubject).toBe(ana);
    // Concluir rápido não traz mais trabalho: os 5 pontos continuam contando.
    await expeditions.transitionTask(as(ana!), 'server', space, first.id, 'completed');
    expect([(await receive(one)).assigneeSubject, (await receive(one)).assigneeSubject, (await receive(one)).assigneeSubject]).toEqual([bruno, carla, bruno]);
    // Ana 5, Bruno 4, Carla 2. Carla de férias hoje: Bruno recebe.
    await absence(carla!, 3, -3);
    expect((await receive(one)).assigneeSubject).toBe(bruno);
    await pool.execute('DELETE FROM law_staff_absences WHERE subject = ?', [carla]);
    // Ana 5, Bruno 6, Carla 2 pontos, mas Carla só esteve presente 6 dos 30 dias.
    await absence(carla!, 25, 2);
    expect((await receive(one)).assigneeSubject).toBe(ana);
    // Tarefa de mais de 30 dias e tarefa cancelada não pesam.
    await pool.execute('UPDATE law_work_items SET created_at = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 31 DAY) WHERE assignee_subject = ?', [bruno]);
    expect((await receive(one)).assigneeSubject).toBe(bruno);
    await pool.execute('DELETE FROM law_staff_absences WHERE subject = ?', [carla]);
    await expect(model('Com setor e regra', { sectorId, rules: [{ criterion: 'least_loaded' }] })).rejects.toBeInstanceOf(TaskModelInvalidError);
    await expect(model('Setor inexistente', { sectorId: '30000000-0000-4000-8000-000000000001' })).rejects.toBeInstanceOf(TaskModelInvalidError);
  });

  it('leaves the task waiting for someone when nobody of the sector can receive it, and takes a later task only from a model', async () => {
    const empty = await model('Do gabinete', { sectorId: officeId });
    const id = await create(await template('Setor vazio', [empty]));
    expect(await tasksOf(id)).toEqual([['Do gabinete', 'pending', null]]);
    const loose = (session: LawSession, role: 'lead' | 'server') => expeditions.createStandaloneTask(session, role, space, { processCnj: cnj, taskModelId: empty.id });
    expect((await loose(lead, 'lead')).assigneeSubject).toBeNull();
    expect((await loose(as(ana!), 'server')).assigneeSubject).toBeNull();
    const extra = await model('Certificar', { sectorId, points: 4 });
    const added = await expeditions.addTask(lead, 'lead', space, id, { taskModelId: extra.id });
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT v.task_points AS points, wi.deadline_days AS days, wi.assignee_subject AS assignee FROM law_work_items AS wi JOIN law_work_item_production_values AS v ON v.work_item_id = wi.work_item_id WHERE wi.work_item_id = ?', [added.id]);
    expect(rows[0]).toMatchObject({ points: 4, days: 2 });
    expect([ana, bruno, carla]).toContain(rows[0]!.assignee);
    await expect(expeditions.addTask(lead, 'lead', space, id, { taskModelId: '30000000-0000-4000-8000-000000000002' })).rejects.toBeInstanceOf(TypeError);
  });

  it('shares the tasks released at the same time in different expeditions', async () => {
    const first = await model('Abrir', { rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] }); const shared = await model('Dividir', { sectorId, points: 5 });
    const templateId = await template('Ao mesmo tempo', [first, shared]);
    // Todos começam do zero: só contam os pontos desta rodada.
    await pool.execute('UPDATE law_work_items SET created_at = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 40 DAY) WHERE assignee_subject IN (?, ?, ?)', [ana, bruno, carla]);
    const ids: string[] = [];
    for (let index = 0; index < 12; index += 1) ids.push(await create(templateId));
    await Promise.all(ids.map(async (id) => expeditions.transitionTask(lead, 'lead', space, (await current(id, 'Abrir')).id, 'completed')));
    const received = await Promise.all(ids.map(async (id) => (await current(id, 'Dividir')).assigneeSubject));
    expect([ana, bruno, carla].map((subject) => received.filter((item) => item === subject).length)).toEqual([4, 4, 4]);
  });

  it('returns two parallel signatures to the same task before them', async () => {
    const start = await model('Autuar', { sectorId }); const draft = await model('Preparar', { sectorId });
    const rules = [{ criterion: 'user', assigneeSubject: 'server-synthetic' }];
    const one = await model('Assina um', { isSignature: true, rules }); const two = await model('Assina dois', { isSignature: true, rules });
    const id = await create(await template('Duas assinaturas', [start, draft, one, two], [{}, {}, {}, { startsWithPrevious: true }]));
    for (const name of ['Autuar', 'Preparar']) await expeditions.transitionTask(lead, 'lead', space, (await current(id, name)).id, 'completed');
    for (const name of ['Assina um', 'Assina dois']) {
      const [request] = (await signaturesOf('server-synthetic')).filter((item) => item.title.endsWith(name));
      await expeditions.returnSignature(as('server-synthetic'), 'server', space, request!.id, undefined);
    }
    expect((await tasksOf(id)).map(([name, stage]) => [name, stage]).slice(0, 2)).toEqual([['Autuar', 'completed'], ['Preparar', 'in_progress']]);
    expect((await read(id)).upcoming!.map((task) => task.title).sort()).toEqual(['Assina dois', 'Assina um']);
    await expeditions.transitionTask(lead, 'lead', space, (await current(id, 'Preparar')).id, 'completed');
    expect((await current(id, 'Assina dois')).stage).toBe('awaiting_signature');
    // As duas devolvidas não ocupam lugar: no limite de cinco cabe mais uma, e só uma.
    await pool.execute('UPDATE law_work_item_hierarchy_rules SET max_children = 5 WHERE space_id = ?', [space]);
    const extra = await model('A mais', { sectorId });
    await expeditions.addTask(lead, 'lead', space, id, { taskModelId: extra.id });
    await expect(expeditions.addTask(lead, 'lead', space, id, { taskModelId: extra.id })).rejects.toBeInstanceOf(ExpeditionRuleLimitError);
    await pool.execute('UPDATE law_work_item_hierarchy_rules SET max_children = NULL WHERE space_id = ?', [space]);
  });

  it('gives a later task the priority settings of the expedition, not the ones the model keeps for loose tasks', async () => {
    const slow = await model('Sobe devagar', { sectorId, minimumPriority: 'critical', overdueDaysPerLevel: 90 });
    const templateId = (await expeditions.createTemplate(lead, space, { name: 'Sobe em 7', minimumPriority: 'low', overdueDaysPerLevel: 7, tasks: [{ title: 'Qualquer', dueInDays: 2 }] })).id;
    const added = await expeditions.addTask(lead, 'lead', space, await create(templateId), { taskModelId: slow.id });
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT base_priority AS base, days_per_level AS days FROM law_task_model_tracking WHERE task_id = ?', [added.id]);
    expect(rows[0]).toMatchObject({ base: 'medium', days: 7 });
  });

  it('concludes normally a signature task whose workflow has no signature stage', async () => {
    const sign = await model('Assinar sem etapa', { isSignature: true, rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
    const templateId = await template('Fluxo sem assinatura', [sign]);
    const rename = (from: string, to: string) => pool.execute('UPDATE law_workflow_states SET code = ? WHERE space_id = ? AND code = ?', [to, space, from]);
    await rename('awaiting_signature', 'other_stage');
    try {
      const id = await create(templateId);
      const task = await current(id, 'Assinar sem etapa');
      expect(task.stage).toBe('pending');
      await expeditions.transitionTask(as('server-synthetic'), 'server', space, task.id, 'completed');
      expect((await read(id)).stage).toBe('completed');
    } finally { await rename('other_stage', 'awaiting_signature'); }
  });

  const pendingOf = async (id: string) => (await pool.execute<RowDataPacket[]>('SELECT title, assignee_subject AS subject, assignment_pending AS pending FROM law_work_items WHERE parent_item_id = ? ORDER BY created_at, title', [id]))[0]
    .map((row) => [bare(row.title), row.subject, Boolean(row.pending)]);
  const stepOf = async (id: string) => (await new WorkListingService(pool).listExpeditions(lead, 'lead', space, { pageSize: 100 })).items.find((item) => item.id === id)!.step;

  it('confirms whoever executes, in this task and in the others of the expedition, and tells the step', async () => {
    const same = { rules: [{ criterion: 'user', assigneeSubject: ana }] };
    const one = await model('Etapa um', same); const two = await model('Etapa dois', same);
    const other = await model('Etapa de outra pessoa', { rules: [{ criterion: 'user', assigneeSubject: bruno }] });
    const id = await create(await template('Confirma quem executa', [one, two, other], [{}, {}, { startsWithPrevious: true }]));
    expect(await pendingOf(id)).toEqual([['Etapa um', ana, true]]);
    expect(await stepOf(id)).toEqual({ position: 1, total: 2, title: 'Etapa um', others: 0 });
    const task = await current(id, 'Etapa um');
    await expeditions.transitionTask(as(ana!), 'server', space, task.id, 'in_progress', true);
    expect(await pendingOf(id)).toEqual([['Etapa um', ana, false]]);
    await expeditions.transitionTask(as(ana!), 'server', space, task.id, 'completed', true);
    // Ana já executou; Bruno ainda não, e a indicação dele continua a confirmar.
    expect((await pendingOf(id)).slice(1).sort()).toEqual([['Etapa de outra pessoa', bruno, true], ['Etapa dois', ana, false]]);
    expect(await stepOf(id)).toEqual({ position: 2, total: 2, title: 'Etapa dois', others: 1 });
    const { groups } = await new WorkListingService(pool).listTasks(lead, 'lead', space, { open: true, pageSize: 100 });
    expect(groups.find((group) => group.expeditionId === id)!.step).toEqual({ position: 2, total: 2, title: 'Etapa dois', others: 1 });
    for (const name of ['Etapa dois', 'Etapa de outra pessoa']) await expeditions.transitionTask(lead, 'lead', space, (await current(id, name)).id, 'completed', true);
    expect(await stepOf(id)).toBeNull();
  });

  it('does not take waiting for a signature as having worked, and leaves a task somebody claimed meanwhile', async () => {
    const sign = await model('Assina e nada mais', { isSignature: true, rules: [{ criterion: 'user', assigneeSubject: ana }] });
    const work = await model('Fazer', { rules: [{ criterion: 'user', assigneeSubject: ana }] });
    const id = await create(await template('Assinatura na fila', [sign]));
    expect((await current(id, 'Assina e nada mais')).stage).toBe('awaiting_signature');
    await expeditions.addTask(lead, 'lead', space, id, { taskModelId: work.id });
    expect((await pendingOf(id)).find(([name]) => name === 'Fazer')).toEqual(['Fazer', ana, true]);

    // Bruno assume a tarefa livre (transação ainda aberta) enquanto Ana conclui outra: a escolha dele vale.
    const free = await expeditions.addTask(lead, 'lead', space, id, { taskModelId: work.id, allocation: 'self_claim' });
    const claiming = await pool.getConnection();
    try {
      await claiming.beginTransaction();
      await claiming.execute('UPDATE law_work_items SET assignee_issuer = ?, assignee_subject = ? WHERE work_item_id = ?', [lead.issuer, bruno, free.id]);
      const task = (await read(id)).tasks.find((item) => bare(item.title) === 'Fazer' && item.assigneeSubject === ana)!;
      const concluding = expeditions.transitionTask(as(ana!), 'server', space, task.id, 'completed', true);
      await new Promise((resolve) => { setTimeout(resolve, 300); });
      await claiming.commit();
      await concluding;
    } finally { claiming.release(); }
    expect((await read(id)).tasks.find((item) => item.id === free.id)!.assigneeSubject).toBe(bruno);

    // A assinatura também é uma conclusão: sendo a primeira, quem assinou recebe a que estava livre.
    const other = await create(await template('Assinatura primeiro', [sign]));
    const idle = await expeditions.addTask(lead, 'lead', space, other, { taskModelId: work.id, allocation: 'self_claim' });
    const signing = await current(other, 'Assina e nada mais');
    await expeditions.completeSignature(as(ana!), 'server', space, (await signaturesOf(ana!)).find((item) => item.workItemId === signing.id)!.id, undefined, true);
    expect((await read(other)).tasks.find((item) => item.id === idle.id)!.assigneeSubject).toBe(ana);
  });

  it('gives the later tasks nobody holds to whoever concluded the first one, but never a signature', async () => {
    const start = await model('Começar', { sectorId: null, rules: [{ criterion: 'user', assigneeSubject: carla }] });
    const middle = await model('Seguir', { rules: [{ criterion: 'user', assigneeSubject: ana }] });
    const empty = await model('Setor sem ninguém', { sectorId: officeId }); const sign = await model('Assina alguém', { isSignature: true });
    const id = await create(await template('Quem fez continua', [start, middle, empty, sign], [{}, {}, {}, { startsWithPrevious: true }]));
    await expeditions.transitionTask(as(carla!), 'server', space, (await current(id, 'Começar')).id, 'completed', true);
    await expeditions.transitionTask(as(ana!), 'server', space, (await current(id, 'Seguir')).id, 'completed', true);
    expect((await pendingOf(id)).slice(2).sort()).toEqual([['Assina alguém', null, false], ['Setor sem ninguém', carla, false]]);
    // Tarefa incluída depois, sem escolha de responsável, segue a mesma regra; quem pede "livre" a mantém livre.
    const extra = await expeditions.addTask(lead, 'lead', space, id, { taskModelId: empty.id });
    const free = await expeditions.addTask(lead, 'lead', space, id, { taskModelId: empty.id, allocation: 'self_claim' });
    const held = async (taskId: string) => (await read(id)).tasks.find((item) => item.id === taskId)!.assigneeSubject;
    expect([await held(extra.id), await held(free.id)]).toEqual([carla, null]);
    // A que continuava livre passa a quem concluiu a primeira quando a próxima tarefa é concluída.
    await expeditions.transitionTask(as(carla!), 'server', space, extra.id, 'completed', true);
    expect([await held(free.id), (await current(id, 'Assina alguém')).assigneeSubject]).toEqual([carla, null]);
    // Quem saiu da unidade não recebe: vale quem concluiu em seguida.
    const other = await create(await template('Quem saiu', [start, middle, empty]));
    await expeditions.transitionTask(as(carla!), 'server', space, (await current(other, 'Começar')).id, 'completed', true);
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'suspended' WHERE subject = ?`, [carla]);
    try {
      await expeditions.transitionTask(as(ana!), 'server', space, (await current(other, 'Seguir')).id, 'completed', true);
      expect((await current(other, 'Setor sem ninguém')).assigneeSubject).toBe(ana);
    } finally { await pool.execute(`UPDATE law_user_unit_assignments SET status = 'active' WHERE subject = ?`, [carla]); }
  });

  it('offers the signature only to the task marked as one', async () => {
    const draft = await model('Certificar sem assinar', { sectorId });
    // Sem regra que indique alguém, a de assinatura nasce pendente, à espera do responsável.
    const sign = await model('Assinar certidão', { isSignature: true });
    const id = await create(await template('Oferta de assinatura', [draft, sign], [{}, { startsWithPrevious: true }]));
    const loose = await expeditions.createStandaloneTask(lead, 'lead', space, { processCnj: cnj, title: 'Avulsa sem modelo', dueInDays: 2, assigneeSubject: ana! });
    const offered = async (taskId: string) => {
      const { items } = await new WorkListingService(pool).listTasks(lead, 'lead', space, { open: true, pageSize: 100 });
      return items.find((item) => item.id === taskId)!.nextStages.map((stage) => stage.code);
    };
    const plain = await current(id, 'Certificar sem assinar'); const marked = await current(id, 'Assinar certidão');
    expect(marked.stage).toBe('pending');
    for (const task of [plain, loose]) {
      expect(await offered(task.id)).toEqual(['in_progress', 'completed']);
      await expect(expeditions.transitionTask(lead, 'lead', space, task.id, 'awaiting_signature')).rejects.toBeInstanceOf(ExpeditionInvalidStateError);
    }
    // A marcada vai para a assinatura e só é concluída por quem assina.
    expect(await offered(marked.id)).toEqual(['in_progress', 'awaiting_signature']);
    await expeditions.transitionTask(as(ana!), 'server', space, marked.id, 'awaiting_signature', true);
    expect((await signaturesOf(ana!)).filter((item) => item.workItemId === marked.id)).toHaveLength(1);
    expect(await offered(marked.id)).toEqual(['in_progress']);
  });

  it('puts the signature task in the list of its responsible, follows a new responsible, and releases the next on signing', async () => {
    const draft = await model('Redigir', { sectorId }); const sending = await model('Enviar', { sectorId });
    const sign = await model('Assinar', { isSignature: true, rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
    const templateId = await template('Com assinatura', [draft, sign, sending]);
    const id = await create(templateId);
    await expeditions.transitionTask(lead, 'lead', space, (await current(id, 'Redigir')).id, 'completed');
    const task = await current(id, 'Assinar');
    expect(task).toMatchObject({ stage: 'awaiting_signature', assigneeSubject: 'server-synthetic' });
    await expect(expeditions.transitionTask(lead, 'lead', space, task.id, 'completed')).rejects.toBeInstanceOf(SignatureRequiredError);
    expect((await signaturesOf('server-synthetic')).filter((item) => item.workItemId === task.id)).toHaveLength(1);
    await new AuthorizationService(pool).changeWorkAssignment(lead, task.id, bruno!, true);
    expect((await signaturesOf('server-synthetic')).filter((item) => item.workItemId === task.id)).toHaveLength(0);
    const [request] = (await signaturesOf(bruno!)).filter((item) => item.workItemId === task.id);
    await expeditions.completeSignature(as(bruno!), 'server', space, request!.id);
    expect((await tasksOf(id)).map(([name, stage]) => [name, stage])).toEqual([['Redigir', 'completed'], ['Assinar', 'completed'], ['Enviar', 'pending']]);
  });

  it('returns the signature to the previous task, which reopens with the same person and number, and asks for the signature again', async () => {
    const [type] = await new DocumentNumberService(pool).types(lead, space);
    const draft = await model('Lavrar', { sectorId, numberTypeId: type!.id });
    const sign = await model('Firmar', { isSignature: true, rules: [{ criterion: 'user', assigneeSubject: 'server-synthetic' }] });
    const id = await create(await template('Devolução', [draft, sign]));
    const first = await current(id, 'Lavrar');
    // O prazo trocado à mão perde a contagem, e mesmo assim recomeça na devolução.
    await expeditions.updateTask(lead, 'lead', space, first.id, { dueAt: new Date(Date.now() + 3_600_000).toISOString() });
    await expeditions.transitionTask(lead, 'lead', space, first.id, 'completed', false, sectorId);
    const number = (await read(id)).document!.number;
    await pool.execute('UPDATE law_work_items SET due_at = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 5 DAY) WHERE work_item_id = ?', [first.id]);
    const [request] = (await signaturesOf('server-synthetic')).filter((item) => item.title.endsWith('Firmar'));
    await expect(expeditions.returnSignature(as(ana!), 'server', space, request!.id, 'Não é meu')).rejects.toThrow();
    await expeditions.returnSignature(as('server-synthetic'), 'server', space, request!.id, 'Falta o endereço');
    expect(await tasksOf(id)).toEqual([['Lavrar', 'in_progress', first.assigneeSubject], ['Firmar', 'cancelled', 'server-synthetic']]);
    expect((await read(id)).upcoming!.map((task) => task.title)).toEqual(['Firmar']);
    expect(new Date((await current(id, 'Lavrar')).dueAt!).getTime()).toBeGreaterThan(Date.now());
    await expect(expeditions.returnSignature(as('server-synthetic'), 'server', space, request!.id, undefined)).rejects.toBeInstanceOf(SignatureClosedError);
    await expeditions.transitionTask(lead, 'lead', space, first.id, 'completed');
    expect((await read(id)).document!.number).toBe(number);
    const again = await current(id, 'Firmar');
    expect(again.stage).toBe('awaiting_signature');
    const [second] = (await signaturesOf('server-synthetic')).filter((item) => item.workItemId === again.id);
    await expeditions.completeSignature(as('server-synthetic'), 'server', space, second!.id);
    expect((await read(id)).stage).toBe('completed');
  });
});
