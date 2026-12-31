import type { LawSession } from '@fokus/auth';
import { LAW_CHARGE_FIELDS, type LawChargeInput, type LawControlListInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChargeService } from '../src/charges.js';
import { ControlListArchivedError, ControlListCustodyExistsError, ControlListInvalidError, ControlListNotFoundError, ControlListService, ControlRecordDuplicateError, ControlRecordInvalidError,
  ControlRecordNotFoundError, ControlRecordPersonError, ControlRecordProcessError } from '../src/control-lists.js';
import { CustodyActUnavailableError, CustodyAlreadyActiveError, CustodyDateError, CustodyDecisionInvalidError, CustodyDecisionRepeatedError, CustodyExternalDataError, CustodyLinkNotFoundError, CustodyNotFoundError, CustodyService } from '../src/custodies.js';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, PersonHasLinksError } from '../src/people.js';
import { PersonMergeService } from '../src/person-merge.js';
import { ProcessPeopleService, ProcessPersonInCustodyError } from '../src/process-people.js';
import { ProcessPriorityAutomaticError, ProcessPriorityLockedError, ProcessService } from '../src/processes.js';
import { addCivilDays } from '../src/unit-time-zone.js';
import { unitToday } from '../src/unit-calendar.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Control list integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const secret = 's'.repeat(64);

integration('réu preso e listas de controle', { timeout: 60_000 }, () => {
  let pool: Pool; let processes: ProcessService; let links: ProcessPeopleService; let custodies: CustodyService; let lists: ControlListService; let people: PeopleService;
  let today: string;
  const a = syntheticCnj('9700201'); const b = syntheticCnj('9700202'); const secretProcess = syntheticCnj('9700203');
  const ids: Record<string, string> = {};
  const person = async (fullName: string) => (await people.create(lead, { nature: 'natural', fullName } as never)).id;
  const defendant = (cnj: string, name: string) => links.link(lead, ids[cnj]!, { personId: ids[name]!, role: 'defendant', provisionalId: 'Teste' });
  const priorities = async (cnj: string) => (await processes.findByCnj(lead, 'lead', cnj))!;
  const codes = async (cnj: string) => (await priorities(cnj)).legalPriorities.map((item) => item.code);
  const activeOf = async (cnj: string, name: string) => (await custodies.read(lead, 'lead', ids[cnj]!, ids[name]!)).custodies.find((item) => !item.endedOn)!;
  const manual: LawControlListInput = { name: 'Monitoramento eletrônico', description: null, source: 'manual', reviewDays: 90, alertDays: 15,
    fields: [{ label: 'Tornozeleira', type: 'text' }, { label: 'Área', type: 'option', options: ['Urbana', 'Rural'] }], closeReasons: ['Revogação'] };

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    processes = new ProcessService(pool); links = new ProcessPeopleService(pool); custodies = new CustodyService(pool); lists = new ControlListService(pool);
    people = new PeopleService(pool, secret);
    today = await unitToday(pool, tenant);
    for (const [cnj, level] of [[a, 0], [b, 0], [secretProcess, 5]] as const) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: level })).process.id;
    for (const name of ['Ana Fictícia', 'Bruno Fictício', 'Caio Fictício']) ids[name] = await person(name);
    await defendant(a, 'Ana Fictícia'); await defendant(b, 'Ana Fictícia'); await defendant(a, 'Bruno Fictício');
  });
  afterAll(async () => pool?.end());

  it('separa o status da pessoa da situação em cada processo', async () => {
    const started = addCivilDays(today, -100);
    await custodies.create(lead, ids[a]!, ids['Ana Fictícia']!, { origin: 'process', type: 'preventive', startedOn: started, reviewBaseOn: addCivilDays(today, -80) });
    expect(await codes(a)).toEqual(['detained_defendant']);
    expect(await codes(b)).toEqual(['detained_elsewhere']);
    expect((await priorities(b)).lockedLegalPriorities).toEqual(['detained_elsewhere']);
    const inB = (await links.list(lead, ids[b]!)).people[0]!;
    expect(inB).toMatchObject({ detained: true, custodySituation: 'released' });
    expect(await custodies.read(lead, 'lead', ids[b]!, ids['Ana Fictícia']!)).toMatchObject({ detained: true, situation: 'released', restrictedActive: false, custodies: [{ origin: 'other_process', cnj: a }] });
    expect((await people.listPage(lead, { query: 'Ana Fict' })).people[0]).toMatchObject({ detained: true });
    await expect(custodies.create(lead, ids[a]!, ids['Ana Fictícia']!, { origin: 'process', type: 'preventive', startedOn: today })).rejects.toBeInstanceOf(CustodyAlreadyActiveError);
    // A prisão do processo A não se altera pelo B.
    await expect(custodies.end(lead, ids[b]!, ids['Ana Fictícia']!, (await activeOf(a, 'Ana Fictícia')).id, { endedOn: today, reason: 'release' })).rejects.toBeInstanceOf(CustodyNotFoundError);
  });

  it('bloqueia as duas prioridades e não aceita a automática à mão', async () => {
    await expect(processes.update(lead, 'lead', a, { legalPriorities: [] })).rejects.toBeInstanceOf(ProcessPriorityLockedError);
    await expect(processes.update(lead, 'lead', a, { legalPriorities: ['detained_defendant', 'detained_elsewhere'] })).rejects.toBeInstanceOf(ProcessPriorityAutomaticError);
    await expect(processes.createOrReuse(lead, 'lead', { cnj: syntheticCnj('9700209'), confidentialityLevel: 0, legalPriorities: ['detained_elsewhere'] })).rejects.toBeInstanceOf(ProcessPriorityAutomaticError);
    expect((await processes.update(lead, 'lead', a, { legalPriorities: ['elderly', 'detained_defendant'] })).legalPriorities.map((item) => item.code)).toEqual(['elderly', 'detained_defendant']);
    await expect(links.unlink(lead, ids[a]!, ids['Ana Fictícia']!)).rejects.toBeInstanceOf(ProcessPersonInCustodyError);
    await expect(links.changeRole(lead, ids[a]!, ids['Ana Fictícia']!, 'victim')).rejects.toBeInstanceOf(ProcessPersonInCustodyError);
  });

  it('com dois réus presos, a marca só sai com a soltura do segundo', async () => {
    await custodies.create(lead, ids[a]!, ids['Bruno Fictício']!, { origin: 'process', type: 'flagrante', startedOn: today });
    // Solta aqui, mas presa por outra Vara: a prioridade deste processo passa a "Preso em outro processo".
    await custodies.create(lead, ids[a]!, ids['Ana Fictícia']!, { origin: 'external', type: 'sentence', startedOn: addCivilDays(today, -5), externalCourt: 'Vara Fictícia', externalProcess: '123' });
    expect(await codes(a)).toEqual(['elderly', 'detained_defendant']);
    const own = (await custodies.read(lead, 'lead', ids[a]!, ids['Ana Fictícia']!)).custodies.find((item) => item.origin === 'process')!;
    await expect(custodies.end(lead, ids[a]!, ids['Ana Fictícia']!, own.id, { endedOn: addCivilDays(today, 1), reason: 'release' })).rejects.toBeInstanceOf(CustodyDateError);
    await custodies.end(lead, ids[a]!, ids['Ana Fictícia']!, own.id, { endedOn: today, reason: 'release' });
    expect(await codes(a)).toEqual(['elderly', 'detained_defendant', 'detained_elsewhere']);
    await custodies.end(lead, ids[a]!, ids['Bruno Fictício']!, (await activeOf(a, 'Bruno Fictício')).id, { endedOn: today, reason: 'relaxation' });
    expect(await codes(a)).toEqual(['elderly', 'detained_elsewhere']);
    // A de outro juízo se encerra por qualquer processo da pessoa, e o status termina com a última prisão.
    await custodies.end(lead, ids[b]!, ids['Ana Fictícia']!, (await activeOf(b, 'Ana Fictícia')).id, { endedOn: today, reason: 'other' });
    expect(await codes(a)).toEqual(['elderly']); expect(await codes(b)).toEqual([]);
    expect((await links.list(lead, ids[a]!)).people.every((item) => !item.detained)).toBe(true);
  });

  it('mantém a marca posta à mão até a prisão ser registrada, e aí a retira com a soltura', async () => {
    await processes.update(lead, 'lead', b, { legalPriorities: ['detained_defendant'] });
    expect((await priorities(b)).lockedLegalPriorities).toBeUndefined();
    await custodies.create(lead, ids[a]!, ids['Ana Fictícia']!, { origin: 'process', type: 'temporary', startedOn: today });
    expect(await codes(b)).toEqual(['detained_defendant', 'detained_elsewhere']);
    await custodies.end(lead, ids[a]!, ids['Ana Fictícia']!, (await activeOf(a, 'Ana Fictícia')).id, { endedOn: today, reason: 'release' });
    expect(await codes(b)).toEqual(['detained_defendant']);
    await custodies.create(lead, ids[b]!, ids['Ana Fictícia']!, { origin: 'process', type: 'preventive', startedOn: addCivilDays(today, -100) });
    await custodies.end(lead, ids[b]!, ids['Ana Fictícia']!, (await activeOf(b, 'Ana Fictícia')).id, { endedOn: today, reason: 'release' });
    expect(await codes(b)).toEqual([]);
  });

  it('recusa datas, origem e pessoas que não cabem', async () => {
    const ana = ids['Ana Fictícia']!;
    await expect(custodies.create(lead, ids[a]!, ana, { origin: 'process', type: 'preventive', startedOn: addCivilDays(today, 1) })).rejects.toBeInstanceOf(CustodyDateError);
    await expect(custodies.create(lead, ids[a]!, ana, { origin: 'process', type: 'preventive', startedOn: today, reviewBaseOn: addCivilDays(today, -1) })).rejects.toBeInstanceOf(CustodyDateError);
    await expect(custodies.create(lead, ids[a]!, ana, { origin: 'external', type: 'preventive', startedOn: today })).rejects.toBeInstanceOf(CustodyExternalDataError);
    await expect(custodies.create(lead, ids[a]!, ids['Caio Fictício']!, { origin: 'process', type: 'preventive', startedOn: today })).rejects.toBeInstanceOf(CustodyLinkNotFoundError);
  });

  it('mudanças simultâneas terminam com a marca certa', async () => {
    const start = (name: string) => custodies.create(lead, ids[a]!, ids[name]!, { origin: 'process', type: 'preventive', startedOn: today });
    await Promise.all([start('Ana Fictícia'), start('Bruno Fictício'), processes.update(lead, 'lead', b, { legalPriorities: ['elderly'] }).catch((error: unknown) => {
      if (!(error instanceof ProcessPriorityLockedError)) throw error;
    })]);
    expect(await codes(a)).toContain('detained_defendant'); expect(await codes(b)).toContain('detained_elsewhere');
    const stop = async (name: string) => { const item = await activeOf(a, name); await custodies.end(lead, ids[a]!, ids[name]!, item.id, { endedOn: today, reason: 'release' }); };
    await Promise.all([stop('Ana Fictícia'), stop('Bruno Fictício')]);
    expect(await codes(a)).toEqual(['elderly']); expect(await codes(b)).not.toContain('detained_elsewhere');
    // A gravação concorrente acima às vezes vence e às vezes é recusada: os testes seguintes partem do processo sem prioridade.
    await processes.update(lead, 'lead', b, { legalPriorities: [] });
    const [left] = await pool.execute<RowDataPacket[]>('SELECT 1 FROM law_process_legal_priorities WHERE organization_id = ? AND unit_id = ? AND from_custody = TRUE', [tenant.organizationId, tenant.unitId]);
    expect(left).toHaveLength(0);
  });

  it('não mostra nem conta o que é de processo sigiloso, só a existência da prisão', async () => {
    const list = await lists.save(lead, 'lead', { name: 'Réus presos', description: null, source: 'custody', reviewDays: 90, alertDays: 15, fields: [], closeReasons: [] });
    await expect(lists.save(lead, 'lead', { name: 'Presos 2', description: null, source: 'custody', reviewDays: 90, alertDays: 15, fields: [], closeReasons: [] })).rejects.toBeInstanceOf(ControlListCustodyExistsError);
    await defendant(secretProcess, 'Caio Fictício'); await defendant(secretProcess, 'Ana Fictícia');
    for (const name of ['Caio Fictício', 'Ana Fictícia']) await custodies.create(lead, ids[secretProcess]!, ids[name]!, { origin: 'process', type: 'preventive', startedOn: addCivilDays(today, -95) });
    const flags = ['attempted', 'sexualViolenceAgainstWoman', 'imprescriptible', 'fineOnly'];
    const blank = Object.fromEntries(LAW_CHARGE_FIELDS.map((field) => [field, flags.includes(field) ? false : null])) as unknown as LawChargeInput;
    await new ChargeService(pool).create(lead, ids[secretProcess]!, { personId: ids['Ana Fictícia']!, charge: { ...blank, crime: 'Crime Fictício', device: 'Lei Fictícia, art. 1º', manualMaxDays: 1440, factOn: addCivilDays(today, -120) } });
    const all = await lists.detainees(lead, 'lead', list.id, {});
    expect(all.items.map((item) => item.personName)).toEqual(['Ana Fictícia', 'Caio Fictício']);
    expect(all.items[0]!.processes.map((item) => [item.cnj, item.situation])).toEqual([[secretProcess, 'detained'], [a, 'released'], [b, 'released']]);
    expect(all.items[0]!.nextReviewOn).toBe(addCivilDays(today, -5));
    // Data que ordena a lista, e nenhum id interno na resposta.
    expect(all.items[0]).toMatchObject({ detainedSince: addCivilDays(today, -95), birthDate: null });
    expect(all.items[0]!.processes[0]).toMatchObject({ charges: [{ title: 'Crime Fictício', reference: 'Lei Fictícia, art. 1º', appliedDays: null, prescriptionOn: expect.any(String) as string }] });
    // O crime é do réu a quem foi imputado.
    expect(all.items[1]!.processes[0]).toMatchObject({ charges: [] });
    expect(all.items[0]!.processes[0]).not.toHaveProperty('processId');
    expect(all.list.counts).toEqual({ active: 2, overdue: 2, upcoming: 0 });
    const seen = await lists.detainees(server, 'server', list.id, {});
    expect(seen.items).toMatchObject([{ personName: 'Ana Fictícia', restrictedActive: true, nextReviewOn: null }]);
    expect(JSON.stringify(seen)).not.toContain(secretProcess);
    // Nem o crime, nem a data da prisão, chegam a quem não abre o processo.
    expect(JSON.stringify(seen)).not.toContain('Crime Fictício');
    expect(seen.items[0]!.detainedSince).toBeNull();
    expect(seen.list.counts).toEqual({ active: 1, overdue: 0, upcoming: 0 });
    const card = await custodies.read(server, 'server', ids[a]!, ids['Ana Fictícia']!);
    expect(card).toMatchObject({ detained: true, situation: 'released', restrictedActive: true });
    expect(card.custodies.every((item) => item.endedOn)).toBe(true);
    expect((await lists.detainees(lead, 'lead', list.id, { q: 'caio' })).total).toBe(1);
  });

  it('cria a lista, inclui, altera, encerra e guarda o histórico', async () => {
    await expect(lists.save(lead, 'lead', { ...manual, fields: [{ label: 'X', type: 'option', options: ['só uma'] }] })).rejects.toBeInstanceOf(ControlListInvalidError);
    const list = await lists.save(lead, 'lead', manual);
    const [anklet, zone] = list.fields.map((field) => field.id) as [string, string];
    const input = { cnj: a, personId: ids['Bruno Fictício']!, baseOn: addCivilDays(today, -80), reason: 'Decisão', values: { [zone]: 'Urbana' } };
    const record = await lists.include(server, 'server', list.id, input);
    expect(record).toMatchObject({ nextReviewOn: addCivilDays(today, 10), values: { [anklet]: null, [zone]: 'Urbana' } });
    await expect(lists.include(server, 'server', list.id, input)).rejects.toBeInstanceOf(ControlRecordDuplicateError);
    await expect(lists.include(server, 'server', list.id, { ...input, personId: ids['Caio Fictício']! })).rejects.toBeInstanceOf(ControlRecordPersonError);
    await expect(lists.include(server, 'server', list.id, { ...input, cnj: secretProcess })).rejects.toBeInstanceOf(ControlRecordProcessError);
    await expect(lists.include(lead, 'lead', list.id, { ...input, cnj: secretProcess, personId: ids['Caio Fictício']!, values: { [zone]: 'Lunar' } })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    const hidden = await lists.include(lead, 'lead', list.id, { ...input, cnj: secretProcess, personId: ids['Caio Fictício']! });
    expect((await lists.records(server, 'server', list.id, {})).total).toBe(1);
    expect((await lists.records(server, 'server', list.id, {})).list.counts).toEqual({ active: 1, overdue: 0, upcoming: 1 });
    await expect(lists.update(server, 'server', list.id, hidden.id, { values: {} })).rejects.toBeInstanceOf(ControlRecordNotFoundError);
    // Prazo novo da lista não mexe em data gravada; a opção retirada continua onde já estava.
    await lists.save(lead, 'lead', { ...manual, reviewDays: 30, fields: [{ id: anklet, label: 'Tornozeleira nº', type: 'text' }, { id: zone, label: 'Área', type: 'option', options: ['Rural', 'Mista'] }] }, list.id);
    const edited = await lists.update(server, 'server', list.id, record.id, { values: { [anklet]: '1234-56-78', [zone]: 'Urbana' } });
    expect(edited).toMatchObject({ nextReviewOn: addCivilDays(today, 10), values: { [anklet]: '1234-56-78', [zone]: 'Urbana' } });
    expect((await lists.update(server, 'server', list.id, record.id, { baseOn: today })).nextReviewOn).toBe(addCivilDays(today, 30));
    await expect(lists.close(server, 'server', list.id, record.id, { closedOn: today, reason: 'Inventado' })).rejects.toBeInstanceOf(ControlRecordInvalidError);
    await lists.close(server, 'server', list.id, record.id, { closedOn: today, reason: 'Revogação' });
    expect((await lists.records(server, 'server', list.id, { status: 'closed' })).items).toMatchObject([{ id: record.id, closeReason: 'Revogação' }]);
    expect((await lists.history(server, 'server', list.id, record.id)).events.map((event) => event.action).sort()).toEqual(['closed', 'included', 'updated', 'updated']);
    const included = (await lists.history(server, 'server', list.id, record.id)).events.find((event) => event.action === 'included')!;
    expect(included.changes.map((change) => change.after)).toEqual(['Decisão', expect.any(String), 'Urbana']);
    await lists.setArchived(lead, 'lead', list.id, true);
    await expect(lists.include(server, 'server', list.id, input)).rejects.toBeInstanceOf(ControlListArchivedError);
    expect((await lists.lists(server, 'server')).map((item) => item.name)).toEqual(['Réus presos']);
  });

  it('não atravessa unidades', async () => {
    const other: LawSession = { ...lead, tenant: { organizationId: 'outra-org', unitId: 'outra-unidade' } };
    const [list] = await lists.lists(lead, 'lead');
    expect(await lists.lists(other, 'lead')).toEqual([]);
    await expect(lists.detainees(other, 'lead', list!.id, {})).rejects.toBeInstanceOf(ControlListNotFoundError);
    await expect(custodies.read(other, 'lead', ids[a]!, ids['Ana Fictícia']!)).rejects.toBeInstanceOf(CustodyLinkNotFoundError);
  });

  it('guarda cada decisão da prisão e tira delas o tipo, o local e a revisão', async () => {
    const day = (offset: number) => addCivilDays(today, offset);
    ids['Edu Fictício'] = await person('Edu Fictício');
    await defendant(b, 'Edu Fictício');
    const edu = ids['Edu Fictício']!; const at = ids[b]!;
    // Como era antes: só o tipo atual, a data da prisão e a da última decisão.
    await custodies.create(lead, at, edu, { origin: 'process', type: 'preventive', startedOn: day(-127), reviewBaseOn: day(-38), facility: 'Unidade A' });
    const read = async (as = lead, role: 'lead' | 'server' = 'lead') => (await custodies.read(as, role, at, edu)).custodies[0]!;
    const line = async () => (await read()).events.map((event) => [event.kind, event.on, event.type]);
    const { id } = await read();
    expect(await line()).toEqual([['start', day(-127), 'preventive'], ['earlier', day(-38), null]]);
    await custodies.addDecision(lead, at, edu, id, { kind: 'conversion', on: day(-126), fromType: 'flagrante', note: 'Audiência de custódia' });
    expect(await line()).toEqual([['start', day(-127), 'flagrante'], ['conversion', day(-126), 'preventive'], ['earlier', day(-38), null]]);
    expect(await read()).toMatchObject({ type: 'preventive', reviewBaseOn: day(-38), facility: 'Unidade A' });
    await custodies.addDecision(lead, at, edu, id, { kind: 'transfer', on: day(-119), facility: 'Unidade B' });
    // A decisão do mesmo dia dá nome à data solta, em vez de repeti-la.
    await custodies.addDecision(lead, at, edu, id, { kind: 'review_kept', on: day(-38) });
    expect((await line()).map(([kind]) => kind)).toEqual(['start', 'conversion', 'transfer', 'review_kept']);
    await custodies.addDecision(lead, at, edu, id, { kind: 'release_denied', on: day(-10), restartsReview: false });
    expect(await read()).toMatchObject({ reviewBaseOn: day(-38), facility: 'Unidade B' });
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'release_denied', on: day(-10) })).rejects.toBeInstanceOf(CustodyDecisionRepeatedError);
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'transfer', on: day(-5) })).rejects.toBeInstanceOf(CustodyDecisionInvalidError);
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'other', on: day(-200) })).rejects.toBeInstanceOf(CustodyDateError);
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'other', on: day(1) })).rejects.toBeInstanceOf(CustodyDateError);
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'other', on: day(-1), actKey: 'não existe' })).rejects.toBeInstanceOf(CustodyActUnavailableError);
    // O início não passa à frente do que já foi decidido.
    await expect(custodies.update(lead, at, edu, id, { startedOn: day(-100) })).rejects.toBeInstanceOf(CustodyDateError);
    await custodies.update(lead, at, edu, id, { startedOn: day(-128), initialType: 'temporary', facility: 'Unidade C' });
    expect(await read()).toMatchObject({ type: 'preventive', startedOn: day(-128), facility: 'Unidade C', events: [{ type: 'temporary', facility: 'Unidade A' }, {}, { facility: 'Unidade C' }, {}, {}] });
    const events = (await read()).events;
    await expect(custodies.removeDecision(lead, at, edu, id, events[0]!.id!)).rejects.toBeInstanceOf(CustodyDecisionInvalidError);
    await custodies.removeDecision(lead, at, edu, id, events.find((event) => event.kind === 'review_kept')!.id!);
    expect(await read()).toMatchObject({ reviewBaseOn: day(-126) });
    const list = (await lists.lists(lead, 'lead')).find((item) => item.source === 'custody')!;
    const shown = (await lists.detainees(lead, 'lead', list.id, { q: 'edu' })).items[0]!;
    expect(shown.processes.find((item) => item.cnj === b)).toMatchObject({ startType: 'temporary', lastDecision: { kind: 'release_denied', on: day(-10) } });
    // Quem registra assina a linha; as montadas do registro antigo ficam sem autor.
    const [authors] = await pool.execute<Array<RowDataPacket & { kind: string; author: string | null }>>('SELECT kind, created_by_subject AS author FROM law_person_custody_events WHERE custody_id = ? ORDER BY occurred_on', [id]);
    expect(authors.map(({ kind, author }) => [kind, author])).toEqual([['start', null], ['conversion', 'lead-synthetic'], ['transfer', 'lead-synthetic'], ['release_denied', 'lead-synthetic']]);
    const [audited] = await pool.execute<RowDataPacket[]>("SELECT 1 FROM law_audit_events WHERE action_code IN ('process.custody.decision_added', 'process.custody.decision_removed')");
    expect(audited.length).toBe(5);
    await custodies.end(lead, at, edu, id, { endedOn: today, reason: 'release' });
    expect((await read()).events).toHaveLength(4);
    await expect(custodies.addDecision(lead, at, edu, id, { kind: 'other', on: today })).rejects.toBeInstanceOf(CustodyNotFoundError);
  });

  it('leva a prisão na unificação de contatos e a devolve ao desfazer', async () => {
    const merges = new PersonMergeService(pool, secret);
    ids['Ana Repetida'] = await person('Ana Repetida');
    await defendant(b, 'Ana Repetida');
    await links.unlink(lead, ids[b]!, ids['Ana Fictícia']!);
    expect(await codes(b)).toEqual([]);
    const merge = await merges.merge(lead, ids['Ana Repetida']!, { absorbedId: ids['Ana Fictícia']!, reason: 'Cadastro repetido' });
    expect(merge.moved).toMatchObject({ custodies: expect.any(Number) as number });
    expect(await codes(b)).toEqual(['detained_elsewhere']);
    // Prisão registrada depois da unificação, em processo cujo vínculo volta ao desfazer: volta com ele e pode ser encerrada.
    await custodies.create(lead, ids[a]!, ids['Ana Repetida']!, { origin: 'process', type: 'temporary', startedOn: today });
    await merges.undo(lead, merge.id);
    const restored = await custodies.read(lead, 'lead', ids[a]!, ids['Ana Fictícia']!);
    expect(restored.situation).toBe('detained');
    await custodies.end(lead, ids[a]!, ids['Ana Fictícia']!, restored.custodies.find((item) => item.origin === 'process' && !item.endedOn)!.id, { endedOn: today, reason: 'release' });
    expect(await codes(b)).toEqual([]);
    expect((await custodies.read(lead, 'lead', ids[secretProcess]!, ids['Ana Fictícia']!)).situation).toBe('detained');
    // Quem tem prisão no histórico não sai do cadastro, mesmo sem vínculo com processo.
    await links.unlink(lead, ids[a]!, ids['Bruno Fictício']!);
    await expect(people.remove(lead, ids['Bruno Fictício']!)).rejects.toBeInstanceOf(PersonHasLinksError);
  });
});
