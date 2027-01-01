import type { LawSession } from '@fokus/auth';
import type { LawControlListInput, LawControlReviewDecision } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ControlListInUseError, ControlListSectorError, ControlListService, ControlRecordInvalidError, ControlReviewChangedError } from '../src/control-lists.js';
import { ControlReviewOpener } from '../src/control-review-opener.js';
import { ControlReviewForbiddenError, ControlReviewRequiredError, ControlReviewService } from '../src/control-reviews.js';
import { CustodyDateError, CustodyService } from '../src/custodies.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { PeopleService } from '../src/people.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { SectorService } from '../src/sectors.js';
import { DeadlineAdjuster, loadUnitCalendar, reviewDeadline, unitToday } from '../src/unit-calendar.js';
import { addCivilDays } from '../src/unit-time-zone.js';
import { WorkListingService } from '../src/work-listing.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Control review integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'control-reviews-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const all = { record: true, custody: true };

integration('revisão periódica das listas de controle', { timeout: 60_000 }, () => {
  let pool: Pool; let expeditions: ExpeditionService; let lists: ControlListService; let custodies: CustodyService; let opener: ControlReviewOpener; let reviews: ControlReviewService;
  let today: string; let sector: { spaceId: string; id: string }; let listId: string; let custodyList: string;
  const cnj = syntheticCnj('9700401'); const secretProcess = syntheticCnj('9700402');
  const ids: Record<string, string> = {};
  const input: LawControlListInput = { name: 'Monitorados em revisão', description: null, source: 'manual', reviewDays: 90, alertDays: 15, fields: [], closeReasons: ['Revogação'] };
  const include = (name: string, baseOn: string, number = cnj) => lists.include(lead, 'lead', listId, { cnj: number, personId: ids[name]!, baseOn, reason: 'Decisão', values: {} });
  type Review = RowDataPacket & { taskId: string; expeditionId: string; baseOn: string; stage: string; assignee: string | null; dueOn: Date; title: string };
  const reviewsOf = async (subject: string) => (await pool.execute<Review[]>(`SELECT rv.task_id AS taskId, rv.expedition_id AS expeditionId, DATE_FORMAT(rv.base_on, '%Y-%m-%d') AS baseOn, st.code AS stage, wi.assignee_subject AS assignee, wi.due_at AS dueOn, wi.title
    FROM law_control_list_reviews AS rv JOIN law_work_items AS wi ON wi.space_id = rv.space_id AND wi.work_item_id = rv.task_id
    JOIN law_workflow_states AS st ON st.space_id = wi.space_id AND st.workflow_id = wi.workflow_id AND st.state_id = wi.state_id
    WHERE rv.record_id = ? OR rv.custody_id = ? ORDER BY rv.base_on`, [subject, subject]))[0];
  const conclude = (task: string, decision?: LawControlReviewDecision, allowed = all) => expeditions.transitionTask(server, 'server', space, task, 'completed', false, undefined, undefined, { ...(decision ? { decision } : {}), allowed });

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    expeditions = new ExpeditionService(pool); lists = new ControlListService(pool); custodies = new CustodyService(pool); opener = new ControlReviewOpener(pool); reviews = new ControlReviewService(pool);
    today = await unitToday(pool, tenant);
    // De propósito sem o catálogo inicial: a primeira abertura do sistema precisa criá-lo.
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, 'control-reviews', 'Control reviews', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    const processes = new ProcessService(pool); const people = new PeopleService(pool, 's'.repeat(64)); const links = new ProcessPeopleService(pool);
    for (const [number, level] of [[cnj, 0], [secretProcess, 5]] as const) ids[number] = (await processes.createOrReuse(lead, 'lead', { cnj: number, confidentialityLevel: level })).process.id;
    for (const name of ['Davi Fictício', 'Elisa Fictícia', 'Fábio Fictício', 'Gil Fictício']) {
      ids[name] = (await people.create(lead, { nature: 'natural', fullName: name } as never)).id;
      for (const number of [cnj, secretProcess]) await links.link(lead, ids[number]!, { personId: ids[name]!, role: 'defendant', provisionalId: 'Teste' });
    }
    sector = { spaceId: space, id: (await new SectorService(pool).create(lead, space, { name: 'Execução fictícia', headTitle: null, responsibleSubject: 'server-synthetic', deputySubject: null, queue: [] })).id };
    listId = (await lists.save(lead, 'lead', input)).id;
  }, 60_000);
  afterAll(async () => pool?.end());

  it('sem setor não abre nada; com setor abre uma só por ciclo, mesmo em execuções simultâneas', async () => {
    const overdue = await include('Davi Fictício', addCivilDays(today, -100));
    const distant = await include('Elisa Fictícia', today);
    expect(await opener.run()).toBe(0);
    await expect(lists.save(lead, 'lead', { ...input, reviewSector: { spaceId: space, id: '00000000-0000-4000-8000-000000000000' } }, listId)).rejects.toBeInstanceOf(ControlListSectorError);
    expect((await lists.save(lead, 'lead', { ...input, reviewSector: sector }, listId)).reviewSector).toEqual({ ...sector, name: 'Execução fictícia' });
    // Quem não informa o setor não o apaga.
    expect((await lists.save(lead, 'lead', input, listId)).reviewSector?.id).toBe(sector.id);
    await Promise.all([opener.run(tenant), opener.run(tenant), opener.run()]);
    const [review, ...others] = await reviewsOf(overdue.id);
    expect(others).toEqual([]);
    expect(review).toMatchObject({ baseOn: addCivilDays(today, -100), assignee: 'server-synthetic', title: expect.stringMatching(/ - Revisar Monitorados em revisão$/) });
    // Vencida: o prazo da tarefa é hoje, e não uma data que já passou.
    expect(await lists.records(lead, 'lead', listId, {}).then(({ items }) => items.find((item) => item.id === overdue.id)!.reviewTaskId)).toBe(review!.taskId);
    expect(review!.dueOn.getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(await reviewsOf(distant.id)).toEqual([]);
    expect(await opener.run()).toBe(0);
    const [orphans] = await pool.execute<RowDataPacket[]>(`SELECT wi.work_item_id FROM law_work_items AS wi LEFT JOIN law_control_list_reviews AS rv ON rv.space_id = wi.space_id AND wi.work_item_id IN (rv.task_id, rv.expedition_id) WHERE wi.space_id = ? AND rv.review_id IS NULL`, [space]);
    expect(orphans).toEqual([]);
  });

  it('só conclui com a decisão; prorrogar conta de novo e abre o ciclo seguinte no tempo dele', async () => {
    const { items } = await lists.records(lead, 'lead', listId, {});
    const record = items.find((item) => item.personName === 'Davi Fictício')!;
    const [review] = await reviewsOf(record.id);
    const row = (await new WorkListingService(pool).listTasks(server, 'server', space, {} as never)).items.find((item) => item.id === review!.taskId);
    expect(row).toMatchObject({ controlReview: 'Monitorados em revisão' });
    expect(await reviews.preview(server, 'server', space, review!.taskId, all)).toMatchObject({ kind: 'record', cnj, personName: 'Davi Fictício', baseOn: record.baseOn, today, allowed: true, reasons: [{ code: 'Revogação', label: 'Revogação' }] });
    expect(await reviews.preview(server, 'server', space, review!.taskId, { record: false, custody: false })).toMatchObject({ personName: null, allowed: false });
    await expect(lists.setArchived(lead, 'lead', listId, true)).rejects.toBeInstanceOf(ControlListInUseError);
    const renewed = { outcome: 'renewed', decidedOn: addCivilDays(today, -1) } as const;
    await expect(conclude(review!.taskId)).rejects.toBeInstanceOf(ControlReviewRequiredError);
    await expect(conclude(review!.taskId, renewed, { record: false, custody: true })).rejects.toBeInstanceOf(ControlReviewForbiddenError);
    for (const decidedOn of [record.baseOn, addCivilDays(today, 1)]) await expect(conclude(review!.taskId, { outcome: 'renewed', decidedOn })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    await expect(conclude(review!.taskId, { outcome: 'closed', decidedOn: today, reason: 'Fora da lista' })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    expect((await reviewsOf(record.id))[0]!.stage).not.toBe('completed');
    await conclude(review!.taskId, renewed);
    expect((await reviewsOf(record.id))[0]!.stage).toBe('completed');
    const after = (await lists.records(lead, 'lead', listId, {})).items.find((item) => item.id === record.id)!;
    expect(after).toMatchObject({ baseOn: renewed.decidedOn, nextReviewOn: addCivilDays(renewed.decidedOn, 90), reviewTaskId: null });
    expect((await lists.history(lead, 'lead', listId, record.id)).events.map((event) => event.action)).toContain('renewed');
    expect(await opener.run()).toBe(0);
    // O ciclo seguinte só abre quando entra no prazo de aviso de 15 dias, aqui com a pessoa incluída hoje.
    const inDays = (days: number) => new ControlReviewOpener(pool, () => new Date(Date.now() + days * 86_400_000));
    expect(await inDays(60).run()).toBe(0);
    expect(await inDays(80).run()).toBe(2);
    expect((await reviewsOf(record.id)).map((item) => item.baseOn)).toEqual([record.baseOn, renewed.decidedOn]);
  });

  it('decidida pela lista, a tarefa conclui sem perguntar; cancelada, não reabre sozinha', async () => {
    const fabio = await include('Fábio Fictício', addCivilDays(today, -89));
    await opener.run();
    const [review] = await reviewsOf(fabio.id);
    await expect(lists.renew(lead, 'lead', listId, fabio.id, { decidedOn: fabio.baseOn })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    expect(await lists.renew(lead, 'lead', listId, fabio.id, { decidedOn: today })).toMatchObject({ baseOn: today });
    expect(await reviews.preview(server, 'server', space, review!.taskId, all)).toBeNull();
    await conclude(review!.taskId);
    // Conclusão que leu o prazo anterior, com a prorrogação gravada no meio do caminho: não encerra a medida nova.
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await expect(lists.decide(connection, lead, 'lead', listId, fabio.id, { outcome: 'closed', decidedOn: today, reason: 'Revogação' }, today, fabio.baseOn)).rejects.toBeInstanceOf(ControlReviewChangedError);
    } finally { await connection.rollback(); connection.release(); }
    const gil = await include('Gil Fictício', addCivilDays(today, -90));
    await opener.run();
    const [cancelled] = await reviewsOf(gil.id);
    await expeditions.cancel(lead, 'lead', space, cancelled!.expeditionId, 'Teste', true);
    expect(await opener.run()).toBe(0);
    expect(await reviewsOf(gil.id)).toHaveLength(1);
    await lists.close(lead, 'lead', listId, gil.id, { closedOn: today, reason: 'Revogação' });
  });

  it('a revisão que passou para um processo sigiloso não o revela a quem conclui a tarefa', async () => {
    const record = await include('Gil Fictício', addCivilDays(today, -88));
    await opener.run();
    const [review] = await reviewsOf(record.id);
    const move = (processId: string) => pool.execute('UPDATE law_control_list_records SET process_id = ? WHERE organization_id = ? AND unit_id = ? AND record_id = ?', [processId, tenant.organizationId, tenant.unitId, record.id]);
    await move(ids[secretProcess]!);
    expect(await reviews.preview(server, 'server', space, review!.taskId, all)).toMatchObject({ restricted: true, allowed: false, cnj: '', personName: null, nextReviewOn: null });
    await expect(conclude(review!.taskId, { outcome: 'closed', decidedOn: today, reason: 'Revogação' })).rejects.toBeInstanceOf(ControlReviewForbiddenError);
    expect(await reviews.preview(lead, 'lead', space, review!.taskId, all)).toMatchObject({ cnj: secretProcess, allowed: true });
    await move(ids[cnj]!);
    await conclude(review!.taskId, { outcome: 'closed', decidedOn: today, reason: 'Revogação' });
  });

  it('processo em sigilo: a tarefa fica livre, sem nome, e quem não o abre nada vê', async () => {
    const record = await include('Elisa Fictícia', addCivilDays(today, -120), secretProcess);
    await opener.run();
    const [review] = await reviewsOf(record.id);
    expect(review).toMatchObject({ assignee: null, title: expect.stringMatching(/ - Revisar Monitorados em revisão$/) });
    expect(await reviews.preview(server, 'server', space, review!.taskId, all)).toBeNull();
    expect(await reviews.preview(lead, 'lead', space, review!.taskId, all)).toMatchObject({ personName: 'Elisa Fictícia' });
    expect(await reviews.preview({ ...lead, tenant: { ...tenant, unitId: 'outra' } }, 'lead', space, review!.taskId, all)).toBeNull();
  });

  it('revisa a prisão preventiva e registra a manutenção ou o fim', async () => {
    custodyList = (await lists.save(lead, 'lead', { ...input, name: 'Presos em revisão', source: 'custody', closeReasons: [], reviewSector: sector })).id;
    const started = addCivilDays(today, -200);
    const detain = async (name: string, type: 'preventive' | 'temporary') => {
      await custodies.create(lead, ids[cnj]!, ids[name]!, { origin: 'process', type, startedOn: started, facility: null } as never);
      return (await custodies.read(lead, 'lead', ids[cnj]!, ids[name]!)).custodies.find((item) => !item.endedOn)!.id;
    };
    const kept = await detain('Davi Fictício', 'preventive'); const freed = await detain('Gil Fictício', 'preventive'); const temporary = await detain('Fábio Fictício', 'temporary');
    await opener.run();
    expect(await reviewsOf(temporary)).toEqual([]);
    const [first] = await reviewsOf(kept); const [second] = await reviewsOf(freed);
    const detainee = (await lists.detainees(lead, 'lead', custodyList, {})).items.find((item) => item.personName === 'Davi Fictício')!;
    expect(detainee.processes.find((item) => item.cnj === cnj)!.reviewTaskId).toBe(first!.taskId);
    await expect(conclude(first!.taskId, { outcome: 'renewed', decidedOn: today }, { record: true, custody: false })).rejects.toBeInstanceOf(ControlReviewForbiddenError);
    await expect(conclude(first!.taskId, { outcome: 'renewed', decidedOn: started })).rejects.toBeInstanceOf(CustodyDateError);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await expect(custodies.decide(connection, lead, ids[cnj]!, ids['Davi Fictício']!, kept, today, { endedOn: today, reason: 'revocation' }, addCivilDays(started, -1))).rejects.toBeInstanceOf(ControlReviewChangedError);
    } finally { await connection.rollback(); connection.release(); }
    await conclude(first!.taskId, { outcome: 'renewed', decidedOn: today });
    await expect(conclude(second!.taskId, { outcome: 'closed', decidedOn: today, reason: 'inexistente' })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    await conclude(second!.taskId, { outcome: 'closed', decidedOn: today, reason: 'revocation' });
    expect((await custodies.read(lead, 'lead', ids[cnj]!, ids['Davi Fictício']!)).custodies.find((item) => item.id === kept)).toMatchObject({ endedOn: null, reviewBaseOn: today,
      // A tarefa de revisão registra a linha, e ela não se exclui pela ficha.
      events: expect.arrayContaining([expect.objectContaining({ kind: 'review_kept', on: today, removable: false })]) as unknown });
    expect((await custodies.read(lead, 'lead', ids[cnj]!, ids['Gil Fictício']!)).custodies.find((item) => item.id === freed)).toMatchObject({ endedOn: today, endReason: 'revocation' });
  });

  it('antecipa para o dia com expediente, e a mudança na Agenda também antecipa, sem adiar', async () => {
    const calendar = await loadUnitCalendar(pool, tenant, '2026-01-01', '2026-02-01');
    expect(['2026-01-14', '2026-01-17', '2026-01-18'].map((day) => reviewDeadline(calendar, day))).toEqual(['2026-01-14', '2026-01-16', '2026-01-16']);
    const [[before]] = await pool.execute<Array<RowDataPacket & { due: Date; id: string }>>(`SELECT wi.due_at AS due, wi.work_item_id AS id FROM law_work_items AS wi JOIN law_control_list_reviews AS rv ON rv.space_id = wi.space_id AND rv.task_id = wi.work_item_id
      JOIN law_workflow_states AS st ON st.space_id = wi.space_id AND st.workflow_id = wi.workflow_id AND st.state_id = wi.state_id AND st.is_terminal = FALSE LIMIT 1`);
    // Um domingo: a regra comum passaria para a segunda.
    await pool.execute(`UPDATE law_work_items SET due_at = '2027-01-17 15:00:00' WHERE work_item_id = ?`, [before!.id]);
    const read = async () => (await pool.execute<Array<RowDataPacket & { due: Date }>>('SELECT due_at AS due FROM law_work_items WHERE work_item_id = ?', [before!.id]))[0][0]!.due.getTime();
    const sunday = await read();
    const adjustOn = (now: string) => new DeadlineAdjuster(pool, () => new Date(now)).run(tenant);
    // A sexta-feira anterior já passou: a data não volta ao passado nem vai adiante.
    await adjustOn('2027-01-16T15:00:00Z');
    expect(await read()).toBe(sunday);
    await adjustOn('2027-01-10T15:00:00Z');
    expect(await read()).toBe(sunday - 2 * 86_400_000);
  });

  it('lista arquivada depois da seleção não ganha revisão nem expedição', async () => {
    const name = 'Lista arquivada na hora';
    const raced = (await lists.save(lead, 'lead', { ...input, name, reviewSector: sector })).id;
    const record = await lists.include(lead, 'lead', raced, { cnj, personId: ids['Davi Fictício']!, baseOn: addCivilDays(today, -100), reason: 'Decisão', values: {} });
    // Arquiva logo depois de a rotina escolher o que abrir, antes de ela abrir.
    let archived = false;
    const racing = new Proxy(pool, { get(target, property) {
      const value = Reflect.get(target, property) as unknown;
      if (property !== 'execute') return typeof value === 'function' ? value.bind(target) : value;
      return async (...query: Parameters<Pool['execute']>) => {
        const result = await target.execute(...query);
        if (!archived && String(query[0]).includes("l.source = 'custody'")) { archived = true; await lists.setArchived(lead, 'lead', raced, true); }
        return result;
      };
    } });
    await new ControlReviewOpener(racing).run();
    expect(archived).toBe(true);
    expect(await reviewsOf(record.id)).toHaveLength(0);
    const [opened] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_work_items WHERE title LIKE ?', [`%${name}%`]);
    expect(opened).toHaveLength(0);
  });
});
