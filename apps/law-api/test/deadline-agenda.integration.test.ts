import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgendaService } from '../src/agenda.js';
import { CourtConsultationService, type CourtSource } from '../src/court-consultations.js';
import { CustodyService } from '../src/custodies.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { PeopleService } from '../src/people.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { TaskModelInvalidError, TaskModelService } from '../src/task-models.js';
import { CALENDAR_SUBJECT, DeadlineAdjuster, calendarDayOf } from '../src/unit-calendar.js';
import { WorkListingService } from '../src/work-listing.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Deadline and agenda integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'deadline-agenda-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('the agenda moves the deadlines of the open tasks', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService; let agenda: AgendaService;
  const cnj = syntheticCnj('9700092');
  const day = (offset: number) => calendarDayOf(new Date(Date.now() + offset * 86_400_000));
  const dues = async () => Object.fromEntries((await pool.execute<RowDataPacket[]>(`SELECT title, due_at AS dueAt FROM law_work_items
    WHERE space_id = ? AND parent_item_id IS NOT NULL`, [space]))[0].map((row) => [String(row.title).replace(/^TAR\d+ - /, ''), calendarDayOf(new Date(row.dueAt))]));
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool);
    const adjuster = new DeadlineAdjuster(pool);
    agenda = new AgendaService(pool, 'segredo-sintetico-de-teste-com-32-bytes', (scope) => adjuster.run(scope));
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'deadline-agenda', 'Deadline agenda', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da agenda', confidentialityLevel: 0 });
  }, 60_000);
  afterAll(async () => pool?.end());

  it('recounts the open tasks when a recess is registered after them, and counts it for the new ones', async () => {
    const base = { points: 1, minimumPriority: 'low' as const, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
    const running = await models.create(lead, space, { ...base, name: 'Corridos', maximumDays: 6, deadlineRule: 'CPP_798' });
    const working = await models.create(lead, space, { ...base, name: 'Úteis', maximumDays: 5, deadlineRule: 'CPC_219' });
    const template = await expeditions.createTemplate(lead, space, { name: 'Carta recebida', tasks: [
      { title: running.name, dueInDays: 6, taskModelId: running.id }, { title: working.name, dueInDays: 5, taskModelId: working.id, startsWithPrevious: true },
      { title: 'Sem modelo', dueInDays: 6, startsWithPrevious: true }] });
    const create = () => expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Despacho', priority: 'medium', templateId: template.id });
    await create();
    const before = await dues();
    const recess = { startsOn: day(0), endsOn: day(20) };
    for (const due of Object.values(before)) expect(due <= recess.endsOn).toBe(true);
    await agenda.createEvent(lead, { ...recess, kind: 'recess', description: 'Recesso sintético', coverage: 'full' }, true);
    const after = await dues();
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const due of Object.values(after)) expect(due > recess.endsOn).toBe(true);
    // O ajuste fica no histórico com o autor técnico, que não vira membro nem entra no sistema.
    const [audits] = await pool.execute<RowDataPacket[]>(`SELECT a.status, a.display_name AS name, JSON_UNQUOTE(JSON_EXTRACT(e.event_data, '$.reason')) AS reason
      FROM law_audit_events AS e JOIN law_user_unit_assignments AS a ON a.issuer = e.actor_issuer AND a.subject = e.actor_subject
        AND a.organization_id = e.organization_id AND a.unit_id = e.unit_id WHERE e.actor_subject = ?`, [CALENDAR_SUBJECT]);
    expect(audits).toHaveLength(3);
    expect(audits[0]).toMatchObject({ status: 'suspended', name: 'Agenda da unidade (sistema)', reason: 'unit_calendar' });
    // Repetir, como faz a rotina diária, não muda mais nada.
    expect(await new DeadlineAdjuster(pool).run(tenant)).toBe(0);
    await create();
    const created = await dues();
    for (const due of Object.values(created)) expect(due > recess.endsOn).toBe(true);
    // A previsão mostrada antes de criar é a data que a criação grava, com o recesso e a regra de cada modelo.
    const forecast = async (dueInDays: number, deadlineRule?: 'CPP_798' | 'CPC_219') => calendarDayOf((await expeditions.forecast(lead, 'lead', new Date(), [{ dueInDays, deadlineRule }])).dues[0]!);
    expect({ Corridos: await forecast(6, 'CPP_798'), 'Úteis': await forecast(5, 'CPC_219'), 'Sem modelo': await forecast(6) }).toEqual(created);
  });

  it('suspends the running days in the recess, except in the process whose deadline runs through it', async () => {
    const processes = new ProcessService(pool); const people = new PeopleService(pool, 'segredo-sintetico-de-teste-com-32-bytes');
    const links = new ProcessPeopleService(pool); const custodies = new CustodyService(pool);
    const other = syntheticCnj('9700302');
    const process = (await processes.createOrReuse(lead, 'lead', { cnj: other, confidentialityLevel: 0 })).process;
    const model = (await models.list(lead, space)).find((item) => item.name === 'Corridos')!;
    const task = await expeditions.createStandaloneTask(lead, 'lead', space, { processCnj: other, taskModelId: model.id });
    const due = async () => calendarDayOf(new Date((await pool.execute<RowDataPacket[]>('SELECT due_at AS dueAt FROM law_work_items WHERE work_item_id = ?', [task.id]))[0][0]!.dueAt));
    const forecast = async () => calendarDayOf((await expeditions.forecast(lead, 'lead', new Date(), [{ dueInDays: 6, deadlineRule: 'CPP_798' }], other)).dues[0]!);
    // Recesso de hoje a 20 dias: os seis dias começam depois dele.
    const suspended = await due();
    expect(suspended >= day(26)).toBe(true);
    expect(await forecast()).toBe(suspended);
    const running = async () => { const at = await due(); expect(at < day(20)).toBe(true); expect(at >= day(6)).toBe(true); expect(await forecast()).toBe(at); };

    expect(await processes.update(lead, 'lead', other, { deadlinesRunInRecess: true })).toMatchObject({ deadlinesRunInRecess: true });
    await running();
    expect(await processes.update(lead, 'lead', other, { deadlinesRunInRecess: false })).toMatchObject({ deadlinesRunInRecess: false });
    expect(await due()).toBe(suspended);
    await processes.update(lead, 'lead', other, { legalPriorities: ['domestic_violence'] });
    await running();
    await processes.update(lead, 'lead', other, { legalPriorities: ['elderly'] });
    expect(await due()).toBe(suspended);

    // A prisão registrada na aba Pessoas basta, e a soltura volta a suspender.
    const person = await people.create(lead, { fullName: 'Preso Sintético do Recesso', documents: [{ type: 'cpf', number: '11144477735' }] });
    await links.link(lead, process.id, { personId: person.id, role: 'defendant' });
    expect(await due()).toBe(suspended);
    await custodies.create(lead, process.id, person.id, { origin: 'process', type: 'preventive', startedOn: day(0) });
    const active = (await custodies.read(lead, 'lead', process.id, person.id)).custodies.find((item) => !item.endedOn)!;
    await running();
    await custodies.end(lead, process.id, person.id, active.id, { endedOn: day(0), reason: 'release' });
    expect(await due()).toBe(suspended);
    // A classe das medidas protetivas que chega pela consulta também reconta as tarefas abertas.
    const source: CourtSource = { code: 'datajud', consult: async () => [], read: async () => ({ entries: [{ date: '2026-12-01', title: 'Juntada' }],
      description: { class: { code: 1268, name: 'Medidas protetivas de urgência' }, subjects: [] } }) };
    const consultations = new CourtConsultationService(pool, [source], { maxAttempts: 1, retryBaseMs: 1 });
    await consultations.request(lead, 'lead', other); await consultations.runDue(20, new Date(Date.now() + 1000));
    await running();
    // Corrigido para competência de dias úteis, o processo perde a exceção, que é do CPP.
    await pool.execute(`INSERT INTO law_unit_competences (organization_id, unit_id, competence_code) VALUES (?, ?, 'civel')`, [tenant.organizationId, tenant.unitId]);
    await processes.update(lead, 'lead', other, { competence: 'civel' });
    expect(await due()).toBe(suspended);
    await pool.execute("DELETE FROM law_unit_competences WHERE organization_id = ? AND unit_id = ? AND competence_code = 'civel'", [tenant.organizationId, tenant.unitId]);
    const [audits] = await pool.execute<RowDataPacket[]>(`SELECT DISTINCT JSON_UNQUOTE(JSON_EXTRACT(event_data, '$.reason')) AS reason FROM law_audit_events
      WHERE resource_id = ? AND actor_subject = ?`, [task.id, CALENDAR_SUBJECT]);
    expect(audits).toEqual([{ reason: 'process_recess' }]);
  });

  it('counts the defense term twice while a public defender acts in the process, from the same start', async () => {
    const people = new PeopleService(pool, 'segredo-sintetico-de-teste-com-32-bytes'); const links = new ProcessPeopleService(pool);
    const { process } = await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: syntheticCnj('9700094'), defendantName: 'Réu sintético da Defensoria', confidentialityLevel: 0 });
    const base = { points: 1, minimumPriority: 'low' as const, deadlineRule: 'CPP_798' as const, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
    const answer = await models.create(lead, space, { ...base, name: 'Aguardar resposta', maximumDays: 40, defenseTerm: true });
    const warrant = await models.create(lead, space, { ...base, name: 'Expedir mandado', maximumDays: 40 });
    const make = (taskModelId: string) => expeditions.createStandaloneTask(lead, 'lead', space, { processCnj: process.cnj, taskModelId, allocation: 'self_claim' });
    const [mine, other] = [await make(answer.id), await make(warrant.id)];
    const row = async (id: string) => (await pool.execute<RowDataPacket[]>('SELECT due_at AS dueAt, deadline_days AS days, deadline_started_at AS startedAt FROM law_work_items WHERE work_item_id = ?', [id]))[0][0]!;
    const span = async (id: string) => { const item = await row(id); return Math.round((new Date(item.dueAt).getTime() - new Date(item.startedAt).getTime()) / 86_400_000); };
    const simple = await span(mine.id); const plain = await span(other.id);
    expect(plain).toBe(simple);
    const started = (await row(mine.id)).startedAt;

    const defender = await people.create(lead, { fullName: 'Defensora Sintética', documents: [{ type: 'cpf', number: '52998224725' }] });
    await links.link(lead, process.id, { personId: defender.id, role: 'public_defender' });
    const doubled = await span(mine.id);
    expect(doubled).toBeGreaterThanOrEqual(simple + 38);
    // O prazo simples segue gravado, o início não muda e a tarefa que não é da defesa fica como estava.
    expect(await row(mine.id)).toMatchObject({ days: 40, startedAt: started });
    expect(await span(other.id)).toBe(plain);
    // A tarefa criada depois e a previsão já saem em dobro; a do mandado, não.
    expect(await span((await make(answer.id)).id)).toBe(doubled);
    const forecast = (cnj?: string) => expeditions.forecast(lead, 'lead', new Date(), [{ dueInDays: 40, deadlineRule: 'CPP_798', defenseTerm: true }, { dueInDays: 40, startsWithPrevious: true }], cnj);
    expect((await forecast(process.cnj)).doubled).toEqual(['public_defender', null]);
    expect((await forecast()).doubled).toEqual([null, null]);
    const listed = await new WorkListingService(pool).listTasks(lead, 'lead', space, { q: process.cnj });
    expect(listed.items.find((item) => item.id === mine.id)?.doubledTerm).toBe('public_defender');
    expect(listed.items.find((item) => item.id === other.id)?.doubledTerm).toBeUndefined();

    // Na expedição, vale para a tarefa que nasce com ela e para a que é liberada depois.
    const template = await expeditions.createTemplate(lead, space, { name: 'Citação da Defensoria', tasks: [
      { title: answer.name, dueInDays: 40, taskModelId: answer.id }, { title: warrant.name, dueInDays: 40, taskModelId: warrant.id },
      { title: answer.name, dueInDays: 40, taskModelId: answer.id }] });
    const expedition = await expeditions.createFromTemplate(lead, 'lead', space, { processCnj: process.cnj, origin: 'Despacho', priority: 'medium', templateId: template.id });
    const spans: number[] = [];
    for (let step = 0; step < 3; step += 1) {
      const open = (await expeditions.get(lead, 'lead', space, expedition.id))!.tasks.find((task) => task.stage !== 'completed')!;
      spans.push(await span(open.id));
      if (step < 2) await expeditions.transitionTask(lead, 'lead', space, open.id, 'completed');
    }
    expect(spans).toEqual([doubled, plain, doubled]);

    // Com advogado no lugar do Defensor público, volta o prazo simples; a rotina diária chega à mesma conta.
    await links.changeRole(lead, process.id, defender.id, 'defense_lawyer');
    expect(await span(mine.id)).toBe(simple);
    await links.changeRole(lead, process.id, defender.id, 'public_defender');
    expect(await new DeadlineAdjuster(pool).run(tenant, [process.id])).toBe(0);
    await links.unlink(lead, process.id, defender.id);
    expect(await span(mine.id)).toBe(simple);
    const [audits] = await pool.execute<RowDataPacket[]>(`SELECT DISTINCT JSON_UNQUOTE(JSON_EXTRACT(event_data, '$.reason')) AS reason FROM law_audit_events
      WHERE resource_id = ? AND actor_subject = ?`, [mine.id, CALENDAR_SUBJECT]);
    expect(audits).toEqual([{ reason: 'public_defender' }]);
  });

  it('counts the term of the public entity twice only where the civil procedure code applies', async () => {
    const processes = new ProcessService(pool);
    const { process } = await processes.createOrReuse(lead, 'lead', { cnj: syntheticCnj('9700095'), defendantName: 'Município sintético', confidentialityLevel: 0 });
    const scope = [tenant.organizationId, tenant.unitId];
    for (const code of ['civel', 'juizado_fazenda', 'infancia']) await pool.execute("INSERT INTO law_unit_competences (organization_id, unit_id, competence_code, status) VALUES (?, ?, ?, 'active')", [...scope, code]);
    const base = { points: 1, minimumPriority: 'low' as const, deadlineRule: 'CPP_798' as const, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
    const answer = await models.create(lead, space, { ...base, name: 'Aguardar contestação do ente público', maximumDays: 40, publicTerm: true });
    expect(answer.versions.at(-1)).toMatchObject({ publicTerm: true, defenseTerm: false });
    await expect(models.create(lead, space, { ...base, name: 'Prazo de dois', maximumDays: 10, publicTerm: true, defenseTerm: true })).rejects.toBeInstanceOf(TaskModelInvalidError);
    const task = await expeditions.createStandaloneTask(lead, 'lead', space, { processCnj: process.cnj, taskModelId: answer.id, allocation: 'self_claim' });
    const span = async () => {
      const [rows] = await pool.execute<RowDataPacket[]>('SELECT due_at AS dueAt, deadline_started_at AS startedAt FROM law_work_items WHERE work_item_id = ?', [task.id]);
      return Math.round((new Date(rows[0]!.dueAt).getTime() - new Date(rows[0]!.startedAt).getTime()) / 86_400_000);
    };
    const forecast = async () => (await expeditions.forecast(lead, 'lead', new Date(), [{ dueInDays: 40, publicTerm: true }, { dueInDays: 40, defenseTerm: true }], process.cnj)).doubled;
    // No crime, prazo simples. Ao passar à vara cível, dobra; no Juizado da Fazenda e na infância, volta ao simples.
    const simple = await span();
    expect(await forecast()).toEqual([null, null]);
    await processes.update(lead, 'lead', process.cnj, { competence: 'civel' });
    expect(await span()).toBeGreaterThanOrEqual(simple + 38);
    expect(await forecast()).toEqual(['public_entity', null]);
    const listed = await new WorkListingService(pool).listTasks(lead, 'lead', space, { q: process.cnj });
    expect(listed.items.find((item) => item.id === task.id)?.doubledTerm).toBe('public_entity');
    for (const competence of ['juizado_fazenda', 'infancia'] as const) {
      await processes.update(lead, 'lead', process.cnj, { competence });
      expect(await forecast(), competence).toEqual([null, null]);
      expect(await span(), competence).toBe(simple);
    }
    await pool.execute("DELETE FROM law_unit_competences WHERE organization_id = ? AND unit_id = ? AND competence_code IN ('civel', 'juizado_fazenda', 'infancia')", scope);
  });
});
