import { createHash } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import type { LawControlListInput, LawControlReport } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { ControlListService } from '../src/control-lists.js';
import { ControlReportCourier, ReportMailError, type ReportMail } from '../src/control-report-delivery.js';
import { ControlReportDecidedError, ControlReportNotFoundError, ControlReportNotSendableError, ControlReportOutdatedError, ControlReportRoutine, ControlReportSendingChangedError, ControlReportService } from '../src/control-reports.js';
import { partiesOf } from '../src/control-report-parties.js';
import { createLawDatabase } from '../src/database.js';
import { readLetterhead } from '../src/pdf-letterhead.js';
import { PeopleService } from '../src/people.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessService } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Control report delivery integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const secret = 's'.repeat(64);
const sender = 'suporte@synthetic.test';
const email = 'cejusc@synthetic.jus.br';

integration('envio da relação aprovada', { timeout: 60_000 }, () => {
  let pool: Pool; let lists: ControlListService; let people: PeopleService; let reports: ControlReportService; let routine: ControlReportRoutine; let today: string; let listId: string; let period: { from: string; to: string };
  const cnj = syntheticCnj('9700601'); const ids: Record<string, string> = {};
  const input: LawControlListInput = { name: 'Envio de teste', description: null, source: 'manual', reviewDays: null, alertDays: null, fields: [], closeReasons: ['Revogação'],
    report: { recipient: 'Cejusc', email, day: null, columns: ['cnj', 'accused', 'victim'] } };
  const outbox: ReportMail[] = [];
  let answer: () => void = () => undefined;
  const mailer = { sender, send: async (mail: ReportMail) => { answer(); outbox.push(mail); } };
  const courier = (minutes = 1) => new ControlReportCourier(pool, routine, mailer, () => new Date(Date.now() + minutes * 60_000));
  const prepare = () => reports.prepare(lead, 'lead', listId, period);
  const approve = (report: LawControlReport, send = true) => reports.approve(lead, 'lead', listId, report.id, report.pdfHash!, send);
  const newest = async () => (await reports.list(lead, 'lead', listId)).reports[0]!;
  const events = async (id: string) => (await pool.execute<Array<RowDataPacket & { code: string; data: unknown }>>('SELECT action_code AS code, event_data AS data FROM law_audit_events WHERE resource_id = ? ORDER BY occurred_at, event_id', [id]))[0];
  const include = (name: string, baseOn = addCivilDays(today, -1)) => lists.include(lead, 'lead', listId, { cnj, personId: ids[name]!, baseOn, reason: 'Decisão', values: {} });

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    lists = new ControlListService(pool); people = new PeopleService(pool, secret); reports = new ControlReportService(pool, undefined, { secret, sender });
    routine = new ControlReportRoutine(pool, new AuthorizationService(pool, 'sem-cpf-neste-teste'), { secret });
    today = await unitToday(pool, tenant); period = { from: addCivilDays(today, -10), to: today };
    const processId = (await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, confidentialityLevel: 0 })).process.id;
    ids.process = processId;
    const links = new ProcessPeopleService(pool);
    const address = { street: 'Rua Fictícia', number: '10', complement: null, district: 'Centro', city: 'Ilhéus', state: 'BA', postalCode: '45650000' };
    const add = async (name: string, role: 'victim' | 'defendant', details: object) => {
      ids[name] = (await people.create(lead, { nature: 'natural', fullName: name, birthDate: '1980-01-01', ...details } as never)).id;
      await links.link(lead, processId, { personId: ids[name]!, role, ...('documents' in details ? {} : { provisionalId: 'Teste' }) });
    };
    await add('Vítima Um', 'victim', { documents: [{ type: 'cpf', number: '52998224725', issuer: null }], phones: [{ number: '73999990000', label: null, category: 'mobile', primary: true }], addresses: [address] });
    await add('Vítima Dois', 'victim', {});
    await add('Réu Um', 'defendant', {});
    listId = (await lists.save(lead, 'lead', input)).id;
    await include('Vítima Um');
  });
  afterAll(async () => pool?.end());

  it('leva só a vítima do registro e o réu do processo, com os dados do cadastro', async () => {
    const [mine] = await partiesOf(pool, [tenant.organizationId, tenant.unitId], [{ processId: ids.process!, personId: ids['Vítima Um']! }], secret, false);
    expect(mine!.victim).toEqual([{ id: ids['Vítima Um'], name: 'Vítima Um', taxId: 'CPF 529.982.247-25', phone: '(73) 99999-0000', address: 'Rua Fictícia, 10, Centro, Ilhéus/BA, CEP 45650-000', level: 0 }]);
    expect(mine!.accused).toEqual([{ id: ids['Réu Um'], name: 'Réu Um', taxId: null, phone: null, address: null, level: 0 }]);
    const [accused] = await partiesOf(pool, [tenant.organizationId, tenant.unitId], [{ processId: ids.process!, personId: ids['Réu Um']! }], secret, false);
    expect(accused!.victim.map((person) => person.name)).toEqual(['Vítima Dois', 'Vítima Um']);
    expect(await partiesOf(pool, [tenant.organizationId, 'outra'], [{ processId: ids.process!, personId: ids['Réu Um']! }], secret, false)).toEqual([{ accused: [], victim: [] }]);
  });

  it('leva o cabeçalho da unidade, e a mudança dele invalida a pendente', async () => {
    const report = await prepare();
    expect((await reports.list(lead, 'lead', listId)).headerMissing).toContain('tribunal');
    await pool.execute(`INSERT INTO law_unit_profile (organization_id, unit_id, name, court_name, comarca, court_division, address, contact, institutional_email, synced_at, source_updated_at)
      VALUES (?, ?, 'Unidade', 'Tribunal Sintético', 'Exemplo', '1ª Vara', 'Rua do Fórum, 1', '(73) 3000-0000', 'vara@synthetic.jus.br', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
      ON DUPLICATE KEY UPDATE court_name = VALUES(court_name)`, [tenant.organizationId, tenant.unitId]);
    expect(await readLetterhead(pool, tenant)).toMatchObject({ lines: expect.arrayContaining(['Tribunal Sintético']) as string[] });
    expect((await newest())).toMatchObject({ id: report.id, outdated: true });
  });

  it('sem aprovação nada sai, e a aprovação precisa saber que envia', async () => {
    const report = await prepare();
    expect(report).toMatchObject({ email, delivery: null, columns: ['Processo', 'Réu: nome, CPF, telefone e endereço', 'Vítima: nome, CPF, telefone e endereço'] });
    expect(await courier().deliver()).toBe(0);
    await expect(approve(report, false)).rejects.toBeInstanceOf(ControlReportSendingChangedError);
    await expect(new ControlReportService(pool, undefined, { secret, sender: null }).approve(lead, 'lead', listId, report.id, report.pdfHash!, true)).rejects.toBeInstanceOf(ControlReportSendingChangedError);
    await expect(reports.send(lead, 'lead', listId, report.id, report.pdfHash!)).rejects.toBeInstanceOf(ControlReportDecidedError);
    // Mudou o telefone da vítima antes da aprovação: o PDF conferido já não vale.
    await people.changeContact(lead, ids['Vítima Um']!, 'phones', { op: 'replace', position: 0, item: { number: '73988880000', label: null, category: 'mobile', primary: true } } as never, 'lead');
    await expect(approve(report)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    // Mudou o endereço de e-mail: outra versão, com outro destino.
    const again = await prepare();
    await lists.save(lead, 'lead', { ...input, report: { ...input.report!, email: 'outro@synthetic.jus.br' } }, listId);
    await expect(approve(again)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    await lists.save(lead, 'lead', input, listId);
    expect((await newest()).outdated).toBe(false);
    expect(outbox).toHaveLength(0);
  });

  it('envia uma só vez o arquivo conferido, mesmo com dois servidores', async () => {
    const report = await newest();
    await Promise.all([approve(report), approve(report)]);
    expect((await newest()).delivery).toEqual({ status: 'queued', sentAt: null, code: null });
    const sent = await Promise.all([courier().deliver(), courier().deliver()]);
    expect(sent.reduce((total, count) => total + count, 0)).toBe(1);
    expect(await courier().deliver()).toBe(0);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: email, messageId: `<control-report-${report.id}@synthetic.test>` });
    expect(createHash('sha256').update(outbox[0]!.pdf).digest('hex')).toBe(report.pdfHash);
    expect(`${outbox[0]!.subject} ${outbox[0]!.text} ${outbox[0]!.filename}`).not.toMatch(/Vítima|Réu|9700601|529\.982|52998224725|Envio de teste/);
    expect((await newest()).delivery).toMatchObject({ status: 'sent', code: null });
    await expect(reports.send(lead, 'lead', listId, report.id, report.pdfHash!)).rejects.toBeInstanceOf(ControlReportNotSendableError);
    const log = await events(report.id);
    expect(log.map((event) => event.code)).toEqual(['work.control_report.prepared', 'work.control_report.approved', 'work.control_report.sent']);
    expect(JSON.stringify(log)).not.toMatch(/Vítima|Réu|529\.982|52998224725|cejusc@/);
    // Outro réu com o mesmo nome no lugar do que foi enviado pede retificação.
    const twin = (await people.create(lead, { nature: 'natural', fullName: 'Réu Um', birthDate: '1980-01-01', confirmDuplicateName: true } as never)).id;
    const swap = (to: string, from: string) => pool.execute(`UPDATE law_process_people SET person_id = ? WHERE process_id = ? AND person_id = ?`, [to, ids.process!, from]);
    await swap(twin, ids['Réu Um']!);
    expect((await newest()).outdated).toBe(true);
    const replaced = await prepare();
    expect(replaced).toMatchObject({ version: report.version + 1, rectifies: report.version });
    await swap(ids['Réu Um']!, twin);
    // A pendente também percebe a troca, embora o PDF seja o mesmo.
    await expect(approve(replaced)).rejects.toBeInstanceOf(ControlReportOutdatedError);
    await pool.execute('DELETE FROM law_control_list_reports WHERE report_id = ?', [replaced.id]);
    expect((await newest()).outdated).toBe(false);
    // Telefone novo depois do envio não pede retificação.
    await people.changeContact(lead, ids['Vítima Um']!, 'phones', { op: 'replace', position: 0, item: { number: '73977770000', label: null, category: 'mobile', primary: true } } as never, 'lead');
    expect((await newest()).outdated).toBe(false);
  });

  it('repete só a falha certa, e a dúvida fica com a chefia', async () => {
    await include('Réu Um');
    const report = await prepare();
    expect(report).toMatchObject({ rectifies: 3, version: 4 });
    await approve(report);
    answer = () => { throw new ReportMailError('smtp_connection', 'retry'); };
    expect(await courier().deliver()).toBe(0);
    expect((await newest()).delivery).toEqual({ status: 'queued', sentAt: null, code: 'smtp_connection' });
    expect(await courier(2).deliver()).toBe(0);
    // Outro servidor leu a fila antes da falha: não passa por cima do novo horário.
    const [[stale]] = await pool.execute<Array<RowDataPacket & { organizationId: string }>>(`SELECT organization_id AS organizationId, unit_id AS unitId, report_id AS id, list_id AS listId, 0 AS attempts, version, rectifies_version AS rectifies,
      DATE_FORMAT(period_from, '%Y-%m-%d') AS \`from\`, DATE_FORMAT(period_to, '%Y-%m-%d') AS \`to\` FROM law_control_list_reports WHERE report_id = ?`, [report.id]);
    for (const attempts of [0, 1]) await (courier(2) as unknown as { send(row: object, using: object): Promise<boolean> }).send({ ...stale, attempts }, mailer);
    expect((await newest()).delivery).toEqual({ status: 'queued', sentAt: null, code: 'smtp_connection' });
    expect((await pool.execute<Array<RowDataPacket & { attempts: number }>>('SELECT delivery_attempts AS attempts FROM law_control_list_reports WHERE report_id = ?', [report.id]))[0][0]!.attempts).toBe(1);
    // O aviso falha: nem situação nem auditoria ficam gravadas, e a próxima passada trata como dúvida.
    answer = () => { throw new ReportMailError('smtp_rejected', 'failed'); };
    const broken = new ControlReportCourier(pool, { notify: async () => { throw new Error('aviso indisponível'); } }, mailer, () => new Date(Date.now() + 10 * 60_000));
    await expect(broken.deliver()).rejects.toThrow('aviso indisponível');
    expect((await newest()).delivery!.status).toBe('sending');
    expect((await events(report.id)).map((event) => event.code)).not.toContain('work.control_report.send_failed');
    await pool.execute(`UPDATE law_control_list_reports SET delivery_status = 'queued' WHERE report_id = ?`, [report.id]);
    answer = () => { throw new ReportMailError('smtp_timeout', 'unknown'); };
    expect(await courier(10).deliver()).toBe(0);
    expect((await newest()).delivery).toMatchObject({ status: 'unknown', code: 'smtp_timeout' });
    answer = () => undefined;
    expect(await courier(600).deliver()).toBe(0);
    const [notices] = await pool.execute<Array<RowDataPacket & { subject: string; title: string }>>('SELECT recipient_subject AS subject, title FROM law_system_notices WHERE dedupe_key LIKE ?', [`control-report-mail:${report.id}:%`]);
    expect(notices.map((notice) => notice.subject)).toContain('lead-synthetic');
    expect(notices.map((notice) => notice.subject)).not.toContain('server-synthetic');
    await reports.send(lead, 'lead', listId, report.id, report.pdfHash!);
    // Servidor caiu no meio do envio.
    await pool.execute(`UPDATE law_control_list_reports SET delivery_status = 'sending' WHERE report_id = ?`, [report.id]);
    expect(await courier(20).deliver()).toBe(0);
    expect((await newest()).delivery).toMatchObject({ status: 'unknown', code: 'interrupted' });
    // Arquivo que não confere com o aprovado não sai.
    await reports.send(lead, 'lead', listId, report.id, report.pdfHash!);
    const [[kept]] = await pool.execute<Array<RowDataPacket & { pdf: Buffer }>>('SELECT pdf FROM law_control_list_reports WHERE report_id = ?', [report.id]);
    await pool.execute(`UPDATE law_control_list_reports SET pdf = 'outro' WHERE report_id = ?`, [report.id]);
    expect(await courier().deliver()).toBe(0);
    expect((await newest()).delivery).toMatchObject({ status: 'failed', code: 'file_mismatch' });
    await pool.execute('UPDATE law_control_list_reports SET pdf = ? WHERE report_id = ?', [kept!.pdf, report.id]);
    await reports.send(lead, 'lead', listId, report.id, report.pdfHash!);
    expect(await courier().deliver()).toBe(1);
    expect(outbox.at(-1)!.subject).toContain('retificadora');
  });

  it('a versão que esperava nova tentativa não sai depois de aprovada a retificadora', async () => {
    const waiting = async () => (await reports.list(lead, 'lead', listId)).reports;
    await include('Vítima Dois');
    const old = await prepare();
    await approve(old);
    answer = () => { throw new ReportMailError('smtp_connection', 'retry'); };
    expect(await courier().deliver()).toBe(0);
    answer = () => undefined;
    const corrected = { ...input, report: { ...input.report!, email: 'corrigido@synthetic.jus.br' } };
    await lists.save(lead, 'lead', corrected, listId);
    const next = await prepare();
    await approve(next);
    const before = outbox.length;
    expect(await courier(30).deliver()).toBe(1);
    expect(outbox.slice(before).map((mail) => mail.to)).toEqual(['corrigido@synthetic.jus.br']);
    expect((await waiting()).find((report) => report.id === old.id)!.delivery).toMatchObject({ status: 'failed', code: 'superseded' });
    const [notices] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_system_notices WHERE dedupe_key LIKE ?', [`control-report-mail:${old.id}:%`]);
    expect(notices).toHaveLength(0);
  });

  it('apaga o PDF três meses depois e mantém o registro', async () => {
    const report = await newest();
    const after = (months: number, days: number) => { const date = new Date(); date.setUTCMonth(date.getUTCMonth() + months); return new ControlReportCourier(pool, routine, mailer, () => new Date(date.getTime() + days * 86_400_000)); };
    expect(await after(3, -5).expire()).toBe(0);
    expect(await after(3, 5).expire()).toBeGreaterThanOrEqual(2);
    expect(await after(3, 5).expire()).toBe(0);
    const kept = await newest();
    expect(kept).toMatchObject({ id: report.id, status: 'approved', pdfHash: null, records: 3, delivery: { status: 'sent' } });
    expect(kept.expiredAt).not.toBeNull();
    await expect(reports.file(lead, 'lead', listId, report.id)).rejects.toBeInstanceOf(ControlReportNotFoundError);
    expect((await events(report.id)).at(-1)!.code).toBe('work.control_report.expired');
  });
});
