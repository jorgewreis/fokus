import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgendaService } from '../src/agenda.js';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { ProcessService } from '../src/processes.js';
import { TaskModelService } from '../src/task-models.js';
import { CALENDAR_SUBJECT, DeadlineAdjuster, calendarDayOf } from '../src/unit-calendar.js';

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
});
