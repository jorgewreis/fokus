import type { LawSession } from '@fokus/auth';
import type { LawControlEntry, LawControlListInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ControlEntryForbiddenError, ControlEntryRequiredError, ControlEntryService } from '../src/control-entries.js';
import { ControlListInUseError, ControlListService, ControlRecordInvalidError, ControlRecordPersonError } from '../src/control-lists.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { PeopleService } from '../src/people.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { TaskModelInvalidError, TaskModelService } from '../src/task-models.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays } from '../src/unit-time-zone.js';
import { WorkListingService } from '../src/work-listing.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Control entry integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'control-entries-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };

integration('entrada na lista de controle pela expedição', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService; let lists: ControlListService; let entries: ControlEntryService;
  let listId: string; let zone: string; let templateId: string; let today: string;
  const cnj = syntheticCnj('9700301'); const secretProcess = syntheticCnj('9700302');
  const ids: Record<string, string> = {};
  const base = { points: 1, minimumPriority: 'low' as const, maximumDays: 5, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
  const monitoring: LawControlListInput = { name: 'Monitorados da expedição', description: null, source: 'manual', reviewDays: 90, alertDays: 15,
    fields: [{ label: 'Área', type: 'option', options: ['Urbana', 'Rural'] }], closeReasons: ['Revogação'] };
  const create = async (processCnj = cnj, template = templateId) => {
    const item = await expeditions.createFromTemplate(lead, 'lead', space, { processCnj, origin: 'Ofício', priority: 'medium', templateId: template });
    return { id: item.id, task: item.tasks[0]!.id };
  };
  const conclude = (task: string, entry?: LawControlEntry, allowed = true) => expeditions.transitionTask(server, 'server', space, task, 'completed', false, undefined, { ...(entry ? { entry } : {}), allowed });
  const chosen = (...names: string[]): LawControlEntry => ({ personIds: names.map((name) => ids[name]!), baseOn: addCivilDays(today, -2), values: { [zone]: 'Rural' } });
  const chosenPlain = (name: string): LawControlEntry => ({ personIds: [ids[name]!], baseOn: today, values: {} });
  const active = async () => (await lists.records(lead, 'lead', listId, {})).items;
  const stageOf = async (item: { id: string; task: string }) => (await expeditions.get(lead, 'lead', space, item.id))!.tasks.find((task) => task.id === item.task)!.stage;
  const reopen = async (task: string) => pool.execute(`UPDATE law_work_items AS wi JOIN law_workflow_states AS s ON s.organization_id = wi.organization_id AND s.unit_id = wi.unit_id AND s.space_id = wi.space_id
    AND s.workflow_id = wi.workflow_id AND s.code = 'in_progress' SET wi.state_id = s.state_id WHERE wi.space_id = ? AND wi.work_item_id = ?`, [space, task]);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool); lists = new ControlListService(pool); entries = new ControlEntryService(pool);
    today = await unitToday(pool, tenant);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, 'control-entries', 'Control entries', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    const processes = new ProcessService(pool); const people = new PeopleService(pool, 's'.repeat(64)); const links = new ProcessPeopleService(pool);
    for (const [number, level] of [[cnj, 0], [secretProcess, 5]] as const) ids[number] = (await processes.createOrReuse(lead, 'lead', { cnj: number, confidentialityLevel: level })).process.id;
    for (const name of ['Davi Fictício', 'Elisa Fictícia', 'Fora Fictícia']) ids[name] = (await people.create(lead, { nature: 'natural', fullName: name } as never)).id;
    await links.link(lead, ids[cnj]!, { personId: ids['Davi Fictício']!, role: 'defendant', provisionalId: 'Teste' });
    await links.link(lead, ids[cnj]!, { personId: ids['Elisa Fictícia']!, role: 'victim', provisionalId: 'Teste' });
    await links.link(lead, ids[secretProcess]!, { personId: ids['Davi Fictício']!, role: 'defendant', provisionalId: 'Teste' });
    const list = await lists.save(lead, 'lead', monitoring);
    listId = list.id; zone = list.fields[0]!.id;
    const model = await models.create(lead, space, { ...base, name: 'Expedir mandado de monitoramento', controlListId: listId });
    expect(model.versions[0]!.controlListId).toBe(listId);
    templateId = (await expeditions.createTemplate(lead, space, { name: 'Monitoramento', tasks: [{ title: model.name, dueInDays: 5, taskModelId: model.id }, { title: 'Juntar comprovante', dueInDays: 1 }] })).id;
  }, 60_000);
  afterAll(async () => pool?.end());

  it('só aceita no modelo uma lista ativa e com registros próprios, e não deixa arquivar a que está em uso', async () => {
    const custody = await lists.save(lead, 'lead', { ...monitoring, name: 'Presos da expedição', source: 'custody', fields: [], closeReasons: [] });
    for (const wrong of [custody.id, '00000000-0000-4000-8000-000000000000']) await expect(models.create(lead, space, { ...base, name: 'Lista errada', controlListId: wrong })).rejects.toBeInstanceOf(TaskModelInvalidError);
    await expect(lists.setArchived(lead, 'lead', listId, true)).rejects.toBeInstanceOf(ControlListInUseError);
  });

  it('pede as pessoas, e a recusa mantém a tarefa aberta e a lista vazia', async () => {
    const item = await create();
    const row = async () => (await new WorkListingService(pool).listTasks(server, 'server', space, {} as never)).items.find((task) => task.id === item.task);
    expect(await row()).toMatchObject({ controlList: 'Monitorados da expedição' });
    const preview = await entries.preview(server, 'server', space, item.task, true);
    expect(preview).toMatchObject({ list: { id: listId, reviewDays: 90 }, entered: false, today, cnj, people: [{ fullName: 'Davi Fictício', role: 'defendant', active: false }, { fullName: 'Elisa Fictícia', role: 'victim', active: false }] });
    expect((await entries.preview(server, 'server', space, item.task, false))!.people).toBeNull();
    await expect(conclude(item.task)).rejects.toBeInstanceOf(ControlEntryRequiredError);
    await expect(conclude(item.task, chosen('Davi Fictício'), false)).rejects.toBeInstanceOf(ControlEntryForbiddenError);
    await expect(conclude(item.task, chosen('Davi Fictício', 'Fora Fictícia'))).rejects.toBeInstanceOf(ControlRecordPersonError);
    await expect(conclude(item.task, { ...chosen('Davi Fictício'), baseOn: addCivilDays(today, 1) } as LawControlEntry)).rejects.toBeInstanceOf(ControlRecordInvalidError);
    await expect(conclude(item.task, { skipReason: '   ' })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    expect(await stageOf(item)).not.toBe('completed');
    expect(await active()).toEqual([]);
  });

  it('inclui ao concluir; reabrir e concluir de novo mantém um só registro, mesmo encerrado', async () => {
    const item = await create();
    await conclude(item.task, chosen('Davi Fictício'));
    expect(await stageOf(item)).toBe('completed');
    const [record, other] = await active();
    expect(other).toBeUndefined();
    expect(record).toMatchObject({ personName: 'Davi Fictício', cnj, baseOn: addCivilDays(today, -2), nextReviewOn: addCivilDays(today, 88), values: { [zone]: 'Rural' } });
    expect(record!.reason).toContain('Expedir mandado de monitoramento');
    await reopen(item.task);
    expect((await entries.preview(server, 'server', space, item.task, true))!.entered).toBe(true);
    await conclude(item.task);
    expect(await active()).toHaveLength(1);
    await lists.close(lead, 'lead', listId, record!.id, { closedOn: today, reason: 'Revogação' });
    await reopen(item.task);
    await conclude(item.task);
    expect(await active()).toEqual([]);
  });

  it('não duplica quem já está ativo, e conclusões simultâneas geram um registro por pessoa', async () => {
    const items = [await create(), await create(), await create()];
    await Promise.all(items.map((item) => conclude(item.task, chosen('Davi Fictício', 'Elisa Fictícia'))));
    expect((await active()).map((record) => record.personName).sort()).toEqual(['Davi Fictício', 'Elisa Fictícia']);
    const next = await create();
    expect((await entries.preview(server, 'server', space, next.task, true))!.people!.every((person) => person.active)).toBe(true);
    await conclude(next.task, chosen('Davi Fictício'));
    expect(await active()).toHaveLength(2);
  });

  it('conclui sem incluir com o motivo na auditoria', async () => {
    const before = (await active()).length;
    const item = await create();
    await conclude(item.task, { skipReason: 'Medida revogada antes do cumprimento' }, false);
    expect(await stageOf(item)).toBe('completed');
    expect(await active()).toHaveLength(before);
    const [events] = await pool.execute<Array<RowDataPacket & { data: unknown }>>(`SELECT event_data AS data FROM law_audit_events WHERE action_code = 'work.control_list.entry_skipped' AND resource_id = ?`, [item.task]);
    expect(JSON.stringify(events)).toContain('Medida revogada antes do cumprimento');
  });

  it('respeita o sigilo e a unidade', async () => {
    const model = await models.create(lead, space, { ...base, name: 'Mandado sigiloso', rules: [{ criterion: 'user', assigneeSubject: 'lead-synthetic' }], controlListId: listId });
    const item = await create(secretProcess, (await expeditions.createTemplate(lead, space, { name: 'Sigilosa', tasks: [{ title: model.name, dueInDays: 5, taskModelId: model.id }] })).id);
    expect(await entries.preview(server, 'server', space, item.task, true)).toBeNull();
    expect(await entries.preview({ ...lead, tenant: { organizationId: 'outra-org', unitId: 'outra-unidade' } }, 'lead', space, item.task, true)).toBeNull();
    await expeditions.transitionTask(lead, 'lead', space, item.task, 'completed', false, undefined, { entry: chosen('Davi Fictício'), allowed: true });
    const own = await entries.ofProcess(lead, ids[secretProcess]!);
    expect(own.records).toMatchObject([{ personName: 'Davi Fictício', list: 'Monitorados da expedição', closedOn: null }]);
    expect((await entries.ofProcess(lead, ids[cnj]!)).records.map((record) => Boolean(record.closedOn))).toEqual([false, false, true]);
    expect((await lists.records(server, 'server', listId, {})).items.every((record) => record.cnj === cnj)).toBe(true);
  });

  it('inclui também na baixa da tarefa de assinatura', async () => {
    const other = await lists.save(lead, 'lead', { ...monitoring, name: 'Protetivas assinadas', fields: [] });
    const model = await models.create(lead, space, { ...base, name: 'Assinar medida', isSignature: true, controlListId: other.id });
    const template = (await expeditions.createTemplate(lead, space, { name: 'Protetiva', tasks: [{ title: model.name, dueInDays: 5, taskModelId: model.id }] })).id;
    const item = await create(cnj, template);
    const [request] = await pool.execute<Array<RowDataPacket & { id: string }>>('SELECT signature_id AS id FROM law_signature_requests WHERE space_id = ? AND work_item_id = ?', [space, item.task]);
    const sign = (entry?: LawControlEntry) => expeditions.completeSignature(server, 'server', space, request[0]!.id, undefined, false, { ...(entry ? { entry } : {}), allowed: true });
    await expect(sign()).rejects.toBeInstanceOf(ControlEntryRequiredError);
    const [open] = await pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_signature_requests WHERE signature_id = ? AND status = 'pending'`, [request[0]!.id]);
    expect(open).toHaveLength(1);
    await sign({ personIds: [ids['Elisa Fictícia']!], baseOn: today, values: {} });
    expect((await lists.records(lead, 'lead', other.id, {})).items).toMatchObject([{ personName: 'Elisa Fictícia' }]);
  });

  it('não arquiva a lista enquanto houver tarefa aberta de versão antiga ou por liberar, mesmo de modelo arquivado', async () => {
    const own = await lists.save(lead, 'lead', { ...monitoring, name: 'Fianças', fields: [] });
    const first = await models.create(lead, space, { ...base, name: 'Preparar fiança' });
    const second = await models.create(lead, space, { ...base, name: 'Registrar fiança', controlListId: own.id });
    const template = await expeditions.createTemplate(lead, space, { name: 'Fiança', tasks: [{ title: first.name, dueInDays: 5, taskModelId: first.id }, { title: second.name, dueInDays: 5, taskModelId: second.id }] });
    const item = await create(cnj, template.id);
    await expeditions.archiveOrDeleteTemplate(lead, space, template.id, false);
    await models.archive(lead, space, second.id);
    const archive = () => lists.setArchived(lead, 'lead', own.id, true);
    await expect(archive()).rejects.toBeInstanceOf(ControlListInUseError);
    await expeditions.transitionTask(server, 'server', space, item.task, 'completed', false);
    const next = (await expeditions.get(lead, 'lead', space, item.id))!.tasks.find((task) => task.id !== item.task)!;
    await expect(archive()).rejects.toBeInstanceOf(ControlListInUseError);
    await conclude(next.id, { skipReason: 'Fiança dispensada' });
    expect((await archive()).archived).toBe(true);

    const other = await lists.save(lead, 'lead', { ...monitoring, name: 'Recolhimento noturno', fields: [] });
    const model = await models.create(lead, space, { ...base, name: 'Fixar recolhimento', controlListId: other.id });
    const running = await create(cnj, (await expeditions.createTemplate(lead, space, { name: 'Recolhimento', tasks: [{ title: model.name, dueInDays: 5, taskModelId: model.id }] })).id);
    await models.publishVersion(lead, space, model.id, { ...base, name: model.name });
    await expect(lists.setArchived(lead, 'lead', other.id, true)).rejects.toBeInstanceOf(ControlListInUseError);
    await conclude(running.task, chosenPlain('Davi Fictício'));
    expect((await lists.setArchived(lead, 'lead', other.id, true)).archived).toBe(true);
  });
});
