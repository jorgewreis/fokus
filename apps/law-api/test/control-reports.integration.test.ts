import { readFileSync } from 'node:fs';
import type { LawSession } from '@fokus/auth';
import type { LawControlListInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { ControlListInvalidError, ControlListNotFoundError, ControlListService } from '../src/control-lists.js';
import { ControlReportDecidedError, ControlReportForbiddenError, ControlReportNotConfiguredError, ControlReportNotFoundError, ControlReportOutdatedError, ControlReportPeriodError, ControlReportRoutine,
  ControlReportService, ControlReportUnchangedError } from '../src/control-reports.js';
import { createLawDatabase } from '../src/database.js';
import { PeopleService } from '../src/people.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Control report integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('relação em PDF das listas de controle', { timeout: 60_000 }, () => {
  let pool: Pool; let lists: ControlListService; let reports: ControlReportService; let today: string; let listId: string; let noted: string; let period: { from: string; to: string };
  const cnj = syntheticCnj('9700501'); const secretProcess = syntheticCnj('9700502');
  const ids: Record<string, string> = {};
  const input: LawControlListInput = { name: 'Protetivas em relação', description: null, source: 'manual', reviewDays: 90, alertDays: 15, fields: [{ label: 'Observação', type: 'text' }], closeReasons: ['Revogação'] };
  const include = (name: string, baseOn: string, number = cnj) => lists.include(lead, 'lead', listId, { cnj: number, personId: ids[name]!, baseOn, reason: 'Decisão', values: { [noted]: 'Nota reservada' } });
  const prepare = (range = period) => reports.prepare(lead, 'lead', listId, range);
  const approve = (report: { id: string; pdfHash: string | null }) => reports.approve(lead, 'lead', listId, report.id, report.pdfHash!);
  const actions = async (reportId: string) => (await pool.execute<Array<RowDataPacket & { code: string; data: unknown }>>('SELECT action_code AS code, event_data AS data FROM law_audit_events WHERE resource_id = ? ORDER BY occurred_at', [reportId]))[0];

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    lists = new ControlListService(pool); reports = new ControlReportService(pool);
    today = await unitToday(pool, tenant);
    period = { from: addCivilDays(today, -10), to: today };
    const processes = new ProcessService(pool); const people = new PeopleService(pool, 's'.repeat(64)); const links = new ProcessPeopleService(pool);
    for (const [number, level] of [[cnj, 0], [secretProcess, 5]] as const) ids[number] = (await processes.createOrReuse(lead, 'lead', { cnj: number, confidentialityLevel: level })).process.id;
    for (const name of ['Ana Fictícia', 'Bruna Fictícia', 'Célia Fictícia']) {
      ids[name] = (await people.create(lead, { nature: 'natural', fullName: name } as never)).id;
      for (const number of [cnj, secretProcess]) await links.link(lead, ids[number]!, { personId: ids[name]!, role: 'victim', provisionalId: 'Teste' });
    }
    const list = await lists.save(lead, 'lead', input);
    listId = list.id; noted = list.fields[0]!.id;
  });
  afterAll(async () => pool?.end());

  it('só prepara com a relação configurada, período válido e perfil que lê todos os graus', async () => {
    await expect(prepare()).rejects.toBeInstanceOf(ControlReportNotConfiguredError);
    const report = { recipient: 'Cejusc', day: null, columns: ['person', 'cnj'] };
    await expect(lists.save(lead, 'lead', { ...input, fields: [{ id: noted, label: 'Observação', type: 'text' }], report: { ...report, columns: ['cnj', 'ffffffff'] } }, listId)).rejects.toBeInstanceOf(ControlListInvalidError);
    const saved = await lists.save(lead, 'lead', { ...input, fields: [{ id: noted, label: 'Observação', type: 'text' }], report }, listId);
    expect(saved.report).toEqual({ recipient: 'Cejusc', email: null, day: null, columns: ['cnj', 'person'] });
    for (const range of [{ from: today, to: addCivilDays(today, 1) }, { from: today, to: period.from }, { from: addCivilDays(today, -400), to: today }, { from: '2026-02-30', to: today }]) await expect(prepare(range)).rejects.toBeInstanceOf(ControlReportPeriodError);
    for (const role of ['server', 'administrator'] as const) {
      await expect(reports.prepare(lead, role, listId, period)).rejects.toBeInstanceOf(ControlReportForbiddenError);
      await expect(reports.list(lead, role, listId)).rejects.toBeInstanceOf(ControlReportForbiddenError);
    }
    await expect(reports.prepare({ ...lead, tenant: { ...tenant, unitId: 'outra' } }, 'lead', listId, period)).rejects.toBeInstanceOf(ControlListNotFoundError);
  });

  it('relação sem registros é negativa; a mudança antes da aprovação invalida a versão', async () => {
    const empty = await prepare();
    expect(empty).toMatchObject({ version: 1, records: 0, status: 'pending', latest: true, outdated: false, recipient: 'Cejusc', columns: ['Processo', 'Pessoa'], monthly: false, rectifies: null });
    // Preparar de novo sem mudança devolve a mesma.
    expect((await prepare()).id).toBe(empty.id);
    await include('Ana Fictícia', addCivilDays(today, -3));
    await include('Bruna Fictícia', addCivilDays(today, -2), secretProcess);
    await include('Célia Fictícia', addCivilDays(today, -11));
    expect((await reports.list(lead, 'lead', listId)).reports[0]).toMatchObject({ id: empty.id, outdated: true });
    await expect(approve(empty)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    const next = await prepare();
    expect(next).toMatchObject({ version: 2, records: 2, restricted: 1, outdated: false });
    expect((await reports.list(lead, 'lead', listId)).reports.map(({ version, status, pdfHash, latest }) => [version, status, pdfHash === null, latest])).toEqual([[2, 'pending', false, true], [1, 'replaced', true, false]]);
    await expect(reports.file(lead, 'lead', listId, empty.id)).rejects.toBeInstanceOf(ControlReportNotFoundError);
    const { pdf, name } = await reports.file(lead, 'lead', listId, next.id);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(name).toBe(`relacao-do-periodo-${period.from}-a-${period.to}-v2.pdf`);
    const events = await actions(next.id);
    expect(events.map((event) => event.code)).toEqual(['work.control_report.prepared', 'work.control_report.opened']);
    expect(JSON.stringify(events)).not.toMatch(/Fictícia|9700501/);
  });

  it('devolve com motivo, aprova o arquivo conferido uma só vez e retifica depois', async () => {
    const pending = (await reports.list(lead, 'lead', listId)).reports[0]!;
    await expect(reports.approve(lead, 'lead', listId, pending.id, '0'.repeat(64))).rejects.toBeInstanceOf(ControlReportDecidedError);
    expect(await reports.returnBack(lead, 'lead', listId, pending.id, 'Falta uma medida')).toMatchObject({ status: 'returned', returnReason: 'Falta uma medida', pdfHash: null });
    await expect(approve(pending)).rejects.toBeInstanceOf(ControlReportDecidedError);
    const next = await prepare();
    expect(next).toMatchObject({ version: 3, rectifies: null });
    const both = await Promise.all([approve(next), approve(next)]);
    expect(both.map((report) => report.status)).toEqual(['approved', 'approved']);
    expect((await actions(next.id)).filter((event) => event.code === 'work.control_report.approved')).toHaveLength(1);
    await expect(prepare()).rejects.toBeInstanceOf(ControlReportUnchangedError);
    await expect(reports.returnBack(lead, 'lead', listId, next.id, 'Tarde demais')).rejects.toBeInstanceOf(ControlReportDecidedError);
    // Prorrogar muda a data-base, mas não o mês em que a medida entrou.
    const record = (await lists.records(lead, 'lead', listId, {})).items.find((item) => item.personName === 'Ana Fictícia')!;
    await lists.renew(lead, 'lead', listId, record.id, { decidedOn: today });
    expect((await reports.list(lead, 'lead', listId)).reports[0]).toMatchObject({ status: 'approved', outdated: false });
    // Registro prorrogado antes da migração 101: a data de entrada volta pelo histórico.
    const entered = async () => (await pool.execute<Array<RowDataPacket & { day: string | null }>>(`SELECT DATE_FORMAT(entered_base_on, '%Y-%m-%d') AS day FROM law_control_list_records WHERE record_id = ?`, [record.id]))[0][0]!.day;
    await pool.execute('UPDATE law_control_list_records SET entered_base_on = NULL WHERE record_id = ?', [record.id]);
    await pool.query(/^UPDATE law_control_list_records[^;]+/m.exec(readFileSync(new URL('../database/migrations/101_control_list_reports.sql', import.meta.url), 'utf8'))![0]);
    expect(await entered()).toBe(addCivilDays(today, -3));
    // Entrada tardia no período: a aprovada continua como está, e a nova a retifica.
    await include('Célia Fictícia', addCivilDays(today, -5), secretProcess);
    expect((await reports.list(lead, 'lead', listId)).reports[0]).toMatchObject({ version: 3, outdated: true });
    expect(await prepare()).toMatchObject({ version: 4, rectifies: 3, records: 3 });
    expect((await reports.file(lead, 'lead', listId, next.id)).pdf.length).toBeGreaterThan(1000);
  });

  it('trocar o destinatário ou as colunas invalida a pendente e não toca na aprovada', async () => {
    const [pending] = (await reports.list(lead, 'lead', listId)).reports;
    // O processo passou a sigiloso depois do preparo: o PDF é o mesmo, mas quem confere precisa do aviso.
    await pool.execute('UPDATE law_processes SET confidentiality_level = 3 WHERE process_id = ?', [ids[cnj]!]);
    await expect(approve(pending!)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    await pool.execute('UPDATE law_processes SET confidentiality_level = 0 WHERE process_id = ?', [ids[cnj]!]);
    expect((await reports.list(lead, 'lead', listId)).reports[0]!.outdated).toBe(false);
    const list = (await lists.lists(lead, 'lead')).find((item) => item.id === listId)!;
    await lists.save(lead, 'lead', { ...input, fields: list.fields, report: { recipient: 'Outro órgão', day: 5, columns: ['cnj'] } }, listId);
    await expect(approve(pending!)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    const older = (await reports.list(lead, 'lead', listId)).reports;
    expect(older.map(({ version, status }) => [version, status])).toEqual([[4, 'pending'], [3, 'approved'], [2, 'returned'], [1, 'replaced']]);
    // Retirar a coluna da lista a retira da relação.
    expect((await lists.save(lead, 'lead', { ...input, fields: [], report: { recipient: 'Cejusc', day: 5, columns: ['cnj', noted] } }, listId)).report).toEqual({ recipient: 'Cejusc', email: null, day: 5, columns: ['cnj'] });
  });

  it('prepara sozinha a do mês anterior, uma vez, e avisa só quem pode conferir', async () => {
    const authorization = new AuthorizationService(pool, 'sem-cpf-neste-teste');
    const nextMonth = addCivilDays(`${today.slice(0, 7)}-28`, 10).slice(0, 7);
    const at = (day: string) => new ControlReportRoutine(pool, authorization, {}, () => new Date(`${nextMonth}-${day}T15:00:00Z`));
    expect(await new ControlReportRoutine(pool, authorization).run()).toBe(0);
    expect(await at('04').run()).toBe(0);
    expect(await at('05').run()).toBe(1);
    expect(await at('06').run()).toBe(0);
    const monthly = (await new ControlReportService(pool, () => new Date(`${nextMonth}-06T15:00:00Z`)).list(lead, 'lead', listId)).reports.filter((report) => report.monthly);
    expect(monthly).toHaveLength(1);
    expect(monthly[0]).toMatchObject({ from: `${today.slice(0, 7)}-01`, preparedBy: 'Relações das listas de controle (sistema)' });
    const notices = async () => (await pool.execute<Array<RowDataPacket & { subject: string; title: string }>>(`SELECT recipient_subject AS subject, title FROM law_system_notices WHERE notice_type = 'control_report' AND dedupe_key LIKE ?`, [`control-report:${monthly[0]!.id}:%`]))[0];
    const first = await notices();
    expect(first.map((notice) => notice.subject)).toContain('lead-synthetic');
    expect(first.map((notice) => notice.subject)).not.toContain('server-synthetic');
    // Sete dias depois, sem conferência, lembra de novo.
    await at('13').run();
    expect((await notices()).length).toBe(first.length * 2);
  });
});
