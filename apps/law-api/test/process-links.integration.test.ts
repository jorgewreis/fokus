import type { LawSession } from '@fokus/auth';
import type { LawChargeInput, LawProcess, LawProcessImportInput, LawProcessSeveranceInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChargeService } from '../src/charges.js';
import { ControlListService } from '../src/control-lists.js';
import { CustodyService } from '../src/custodies.js';
import { createLawDatabase } from '../src/database.js';
import { PeopleService } from '../src/people.js';
import { ProcessAlreadyLinkedError, ProcessLinkChangedError, ProcessLinkCycleError, ProcessLinkMatterError, ProcessLinkNotFoundError, ProcessLinkOrderError, ProcessLinkOtherRoleError, ProcessLinkSameError, ProcessLinkService, ProcessLinkSeveredError, ProcessSeveranceSplitError, ProcessSuspensionDateError } from '../src/process-links.js';
import { ProcessPeopleService } from '../src/process-people.js';
import { ProcessListService, ProcessService } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Process link integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const cnjOf = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = { issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant };
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const other: LawSession = { ...lead, tenant: { organizationId: 'other-org', unitId: 'other-unit' } };
const crime: LawChargeInput = {
  provisionCode: 'cp-155', crime: null, device: null, manualMaxDays: null, factOn: null, termOn: null, termReason: null, attempted: true, increase: null, decrease: null, heinous: null,
  sexualViolenceAgainstWoman: false, imprescriptible: false, receivedOn: null, pronouncedOn: null, pronouncementConfirmedOn: null, stage: null, expectedSentenceOn: null, sentenceKind: null,
  sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, appliedDays: null, regime: null, fineOnly: false, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
};

integration('processos ligados', { timeout: 60_000 }, () => {
  let pool: Pool; let processes: ProcessService; let links: ProcessLinkService; let people: ProcessPeopleService; let charges: ChargeService; let custodies: CustodyService; let lists: ControlListService; let today: string;
  const id: Record<string, string> = {};
  const scope = [tenant.organizationId, tenant.unitId];
  const CLASSES = { flagrante: 280, inquerito: 279, acao: 283, protetiva: 1268 };
  const create = async (sequence: string, classCode: number, more: object = {}): Promise<LawProcess> =>
    (await processes.createOrReuse(lead, 'lead', { cnj: cnjOf(sequence), confidentialityLevel: 0, classCode, className: `Classe ${classCode}`, ...more })).process;
  const fresh = async (process: LawProcess) => (await processes.findByCnj(lead, 'lead', process.cnj))!;
  const names = async (process: LawProcess) => (await people.list(lead, process.id)).people.map((person) => `${person.fullName.split(' ')[0]} ${person.role}`).sort();
  const all: LawProcessImportInput = { cnj: '', kind: 'succession', people: [], charges: [], archive: true, subjects: true, priorities: true, secrecy: true, shownSecrecy: null };
  const bring = async (target: LawProcess, source: LawProcess, input: Partial<LawProcessImportInput>) => {
    const [to, from] = [await fresh(target), await fresh(source)];
    return links.import(lead, 'lead', to, from, { ...all, cnj: source.cnj, shownSecrecy: from.confidentialityLevel > to.confidentialityLevel ? from.confidentialityLevel : null, ...input });
  };
  const sever = async (source: LawProcess, input: Partial<LawProcessSeveranceInput>) => links.sever(lead, 'lead', await fresh(source), { cnj: cnjOf('9910009'), reason: 'absent', defendants: [], others: [], suspended: [], ...input });
  const custodyOf = async (process: LawProcess, person: string) => (await custodies.read(lead, 'lead', process.id, id[person]!)).custodies.find((item) => item.origin === 'process');
  const one = async <T>(sql: string, values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0][0] as T | undefined;

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT), database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    processes = new ProcessService(pool); links = new ProcessLinkService(pool, processes); people = new ProcessPeopleService(pool); charges = new ChargeService(pool); custodies = new CustodyService(pool); lists = new ControlListService(pool);
    today = await unitToday(pool, tenant);
    for (const [code, parent] of [[2, null], [7, 2], [268, null], [277, 268], [279, 277], [280, 277], [281, 268], [283, 281], [308, 268], [1268, 308]] as const) {
      await pool.execute("INSERT INTO law_cnj_table_items (kind, code, parent_code, name) VALUES ('class', ?, ?, ?) ON DUPLICATE KEY UPDATE parent_code = VALUES(parent_code)", [code, parent, `Classe ${code}`]);
    }
    const register = new PeopleService(pool, 's'.repeat(64));
    for (const [name, birthDate] of [['Ana', '1980-02-03'], ['Bruno', '1981-02-03'], ['Caio', '1982-02-03'], ['Vera', '1983-02-03'], ['Lia', '1984-02-03']] as const) id[name] = (await register.create(lead, { nature: 'natural', fullName: `${name} Fictícia`, birthDate } as never)).id;
  });
  afterAll(async () => { await pool?.end(); });
  const link = (process: LawProcess, name: string, role: string) => people.link(lead, process.id, { personId: id[name]!, role: role as never, provisionalId: 'Teste' });

  it('leva do flagrante ao inquérito e dele à ação: a prisão e a lista mudam de processo, o crime é copiado e a origem é arquivada', async () => {
    const [arrest, inquiry, action] = [await create('9910001', CLASSES.flagrante, { subjects: ['Furto'], legalPriorities: ['elderly'] }), await create('9910002', CLASSES.inquerito), await create('9910003', CLASSES.acao)];
    for (const [name, role] of [['Ana', 'defendant'], ['Bruno', 'defendant'], ['Vera', 'victim']] as const) await link(arrest, name, role);
    await custodies.create(lead, arrest.id, id.Ana!, { origin: 'process', type: 'flagrante', startedOn: addCivilDays(today, -80) } as never);
    const list = await lists.save(lead, null, { name: 'Comparecimento', description: null, source: 'manual', reviewDays: 30, alertDays: 5, fields: [], closeReasons: ['Fim'] } as never);
    const record = await lists.include(lead, 'lead', list.id, { cnj: arrest.cnj, personId: id.Bruno!, baseOn: addCivilDays(today, -10), reason: 'Decisão', values: {} });
    await charges.create(lead, arrest.id, { personId: id.Ana!, charge: { ...crime, factOn: addCivilDays(today, -81), stage: null } });
    await charges.addSuspension(lead, arrest.id, { personId: id.Ana!, suspension: { startedOn: addCivilDays(today, -20), endedOn: addCivilDays(today, -10), reason: 'other' } });

    // Antes de trazer: a sugestão só aparece quando há alguém em comum, e nunca da fase seguinte para a anterior.
    expect((await links.read(lead, 'lead', inquiry.id, true)).suggestions).toEqual([]);
    await link(inquiry, 'Bruno', 'defendant');
    expect((await links.read(lead, 'lead', inquiry.id, true)).suggestions).toEqual([{ cnj: arrest.cnj, className: 'Classe 280', kind: 'succession', common: 1 }]);
    expect((await links.read(lead, 'lead', arrest.id, true)).suggestions).toEqual([]);
    expect((await links.read(server, 'server', inquiry.id, false)).suggestions).toEqual([]);

    const preview = await links.preview(lead, inquiry, await fresh(arrest));
    expect(preview).toMatchObject({ kind: 'succession', subjects: ['Furto'], priorities: ['elderly'], secrecy: null, situation: null });
    expect(preview.people.map(({ fullName, from, to, linked, refusal, custody, lists: names, charges: found }) => [fullName.split(' ')[0], from, to, linked, refusal, custody?.type ?? null, names, found.length])).toEqual([
      ['Ana', 'Flagranteado', 'Investigado', false, null, 'flagrante', [], 1], ['Bruno', 'Flagranteado', 'Investigado', true, null, null, ['Comparecimento'], 0], ['Vera', 'Vítima', 'Vítima', false, null, null, [], 0]]);

    const chargeId = preview.people[0]!.charges[0]!.id;
    await bring(inquiry, arrest, { people: [id.Ana!, id.Bruno!, id.Vera!], charges: [chargeId] });
    expect(await names(inquiry)).toEqual(['Ana defendant', 'Bruno defendant', 'Vera victim']);
    // A mesma prisão, com a mesma contagem, agora só no inquérito.
    expect(await custodyOf(inquiry, 'Ana')).toMatchObject({ type: 'flagrante', startedOn: addCivilDays(today, -80), reviewBaseOn: addCivilDays(today, -80) });
    expect(await custodyOf(arrest, 'Ana')).toBeUndefined();
    expect((await one<{ total: number }>('SELECT COUNT(*) AS total FROM law_person_custodies WHERE organization_id = ? AND unit_id = ? AND person_id = ?', [...scope, id.Ana!]))!.total).toBe(1);
    const [moved] = (await lists.records(lead, 'lead', list.id, {})).items;
    expect(moved).toMatchObject({ id: record.id, cnj: inquiry.cnj, baseOn: record.baseOn, nextReviewOn: record.nextReviewOn });
    expect((await lists.history(lead, 'lead', list.id, record.id)).events[0]).toMatchObject({ action: 'updated', changes: [{ label: 'Processo', before: null, after: 'Passou para um processo ligado' }] });
    // Quem abre a lista pode não abrir a origem: o número dela não aparece no histórico.
    expect(JSON.stringify(await lists.history(server, 'server', list.id, record.id))).not.toContain(arrest.cnj);
    // O crime vem como está, e a prescrição passa a ser acompanhada só no processo novo.
    const [copied] = (await charges.read(lead, inquiry.id)).defendants.find((item) => item.personId === id.Ana)!.charges;
    expect(copied).toMatchObject({ provisionCode: 'cp-155', attempted: true, factOn: addCivilDays(today, -81), closeReason: null });
    const old = (await charges.read(lead, arrest.id)).defendants.find((item) => item.personId === id.Ana)!;
    expect(old.charges[0]).toMatchObject({ closeReason: 'other_process' });
    expect((await charges.read(lead, inquiry.id)).defendants.find((item) => item.personId === id.Ana)!.suspensions).toHaveLength(1);
    const now = await fresh(inquiry);
    expect([now.subjects, now.legalPriorities.map((item) => item.code).sort()]).toEqual([['Furto'], ['detained_defendant', 'elderly']]);
    expect((await one<{ s: string }>('SELECT manual_situation AS s FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...scope, arrest.id]))!.s).toBe('Arquivado Definitivamente');

    // A denúncia alcança só Ana: Bruno e a lista dele ficam no inquérito, e a denúncia recebida lá não passa como marco da ação.
    await charges.update(lead, inquiry.id, copied!.id, { version: copied!.version, charge: { ...crime, factOn: addCivilDays(today, -81), receivedOn: addCivilDays(today, -5) } });
    await bring(action, inquiry, { people: [id.Ana!, id.Vera!], charges: [copied!.id], archive: false });
    expect(await names(action)).toEqual(['Ana defendant', 'Vera victim']);
    expect((await charges.read(lead, action.id)).defendants[0]!.charges[0]).toMatchObject({ factOn: addCivilDays(today, -81), receivedOn: null });
    expect((await lists.records(lead, 'lead', list.id, {})).items[0]!.cnj).toBe(inquiry.cnj);
    expect((await links.read(lead, 'lead', action.id, true)).items.map(({ relation, cnj, people: who, situation, linkId }) => [relation, cnj, who, situation, linkId !== null])).toEqual([
      ['origin', arrest.cnj, [], 'Arquivado Definitivamente', false], ['origin', inquiry.cnj, ['Bruno Fictícia'], null, true], ['current', action.cnj, [], null, false]]);

    // Repetir traz só quem faltava, com a mesma ligação. O que já saiu de lá não é aceito de novo.
    await bring(action, inquiry, { people: [id.Bruno!] });
    expect(await names(action)).toEqual(['Ana defendant', 'Bruno defendant', 'Vera victim']);
    expect((await one<{ total: number }>('SELECT COUNT(*) AS total FROM law_process_links WHERE organization_id = ? AND unit_id = ? AND target_process_id = ?', [...scope, action.id]))!.total).toBe(1);
    await expect(bring(action, inquiry, { people: [id.Ana!], charges: [copied!.id] })).rejects.toBeInstanceOf(ProcessLinkChangedError);
    await expect(bring(action, inquiry, { people: [id.Caio!] })).rejects.toBeInstanceOf(ProcessLinkChangedError);
    await expect(bring(arrest, action, {})).rejects.toBeInstanceOf(ProcessLinkCycleError);
    await expect(bring(action, action, {})).rejects.toBeInstanceOf(ProcessLinkSameError);
  });

  it('a medida protetiva empresta partes e prioridade e continua ativa, e o sigilo dela sobe o do outro', async () => {
    const [protective, inquiry] = [await create('9910004', CLASSES.protetiva, { confidentialityLevel: 1, legalPriorities: ['domestic_violence'] }), await create('9910005', CLASSES.inquerito)];
    for (const [name, role] of [['Caio', 'defendant'], ['Vera', 'victim']] as const) await link(protective, name, role);
    const preview = await links.preview(lead, inquiry, await fresh(protective));
    expect(preview).toMatchObject({ kind: 'support', secrecy: 1, priorities: ['domestic_violence'] });
    expect(preview.people.map((person) => [person.from, person.to])).toEqual([['Requerido', 'Investigado'], ['Requerente', 'Vítima']]);
    await expect(bring(inquiry, protective, { people: [id.Caio!, id.Vera!] })).rejects.toBeInstanceOf(ProcessLinkOrderError);
    // O sigilo subiu depois da conferência: nada vem sem que a unidade o veja.
    await expect(bring(inquiry, protective, { kind: 'support', people: [id.Caio!], secrecy: false, shownSecrecy: null })).rejects.toBeInstanceOf(ProcessLinkChangedError);
    await bring(inquiry, protective, { kind: 'support', people: [id.Caio!, id.Vera!] });
    const now = await fresh(inquiry);
    expect([now.confidentialityLevel, now.legalPriorities.map((item) => item.code)]).toEqual([1, ['domestic_violence']]);
    expect((await one<{ s: string | null }>('SELECT manual_situation AS s FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...scope, protective.id]))!.s).toBeNull();
    // Quem não abre a protetiva vê só que existe um processo ligado.
    await processes.update(lead, 'lead', protective.cnj, { confidentialityLevel: 3 });
    const seen = (await links.read(server, 'server', inquiry.id, true)).items.find((item) => item.relation === 'support')!;
    expect(seen).toMatchObject({ cnj: null, className: null, situation: null, people: [], reason: null, since: null });
    expect((await links.read(other, 'lead', inquiry.id, true)).items).toHaveLength(1);

    await links.unlink(lead, inquiry.id, seen.linkId!);
    expect((await links.read(lead, 'lead', inquiry.id, true)).items.map((item) => item.relation)).toEqual(['current']);
    expect(await names(inquiry)).toEqual(['Caio defendant', 'Vera victim']);
    await expect(links.unlink(lead, inquiry.id, seen.linkId!)).rejects.toBeInstanceOf(ProcessLinkNotFoundError);
  });

  it('desmembra: cada réu leva o que é dele, vítima vai para os dois e o não localizado fica suspenso', async () => {
    const action = await create('9910006', CLASSES.acao, { subjects: ['Roubo'], legalPriorities: ['elderly'] });
    for (const [name, role] of [['Ana', 'defendant'], ['Bruno', 'defendant'], ['Caio', 'defendant'], ['Vera', 'victim'], ['Lia', 'defense_lawyer']] as const) await link(action, name, role);
    await custodies.create(lead, action.id, id.Bruno!, { origin: 'process', type: 'preventive', startedOn: addCivilDays(today, -40) } as never);
    for (const name of ['Bruno', 'Caio']) await charges.create(lead, action.id, { personId: id[name]!, charge: { ...crime, factOn: addCivilDays(today, -200), receivedOn: addCivilDays(today, -100) } });
    const absent = await lists.save(lead, null, { name: 'Suspensos por citação em edital', description: null, source: 'manual', reviewDays: 180, alertDays: 15, fields: [], closeReasons: ['Comparecimento'] } as never);
    const view = await links.severanceView(lead, action);
    expect(view.defendants.map((person) => [person.fullName.split(' ')[0], person.custody?.type ?? null, person.charges])).toEqual([['Ana', null, 0], ['Bruno', 'preventive', 1], ['Caio', null, 1]]);
    expect(view.others.map((person) => [person.fullName.split(' ')[0], person.suggested])).toEqual([['Lia', false], ['Vera', true]]);
    expect(view.lists.find((list) => list.suggested)?.id).toBe(absent.id);

    await expect(sever(action, { defendants: [id.Ana!, id.Bruno!, id.Caio!] })).rejects.toBeInstanceOf(ProcessSeveranceSplitError);
    await expect(sever(action, { defendants: [id.Vera!] })).rejects.toBeInstanceOf(ProcessLinkChangedError);
    await expect(sever(action, { defendants: [id.Caio!], suspended: [{ personId: id.Caio!, startedOn: addCivilDays(today, 1), listId: null }] })).rejects.toBeInstanceOf(ProcessSuspensionDateError);
    // Nenhuma recusa cria o processo novo.
    expect(await processes.findByCnj(lead, 'lead', cnjOf('9910009'))).toBeNull();

    const severed = await sever(action, { defendants: [id.Caio!], others: [id.Vera!], suspended: [{ personId: id.Caio!, startedOn: addCivilDays(today, -30), listId: absent.id }] });
    expect(await names(action)).toEqual(['Ana defendant', 'Bruno defendant', 'Lia defense_lawyer', 'Vera victim']);
    expect(await names(severed)).toEqual(['Caio defendant', 'Vera victim']);
    expect(await custodyOf(action, 'Bruno')).toBeDefined();
    const [caio] = (await charges.read(lead, severed.id)).defendants;
    // No desmembramento a imputação vai inteira, com o recebimento da denúncia, e suspensa.
    expect(caio!.charges[0]).toMatchObject({ receivedOn: addCivilDays(today, -100), closeReason: null, prescription: { state: 'suspended' } });
    expect(caio!.suspensions).toMatchObject([{ startedOn: addCivilDays(today, -30), endedOn: null, reason: 'absent_defendant' }]);
    expect((await charges.read(lead, action.id)).defendants.map((person) => person.personId)).not.toContain(id.Caio);
    expect((await lists.records(lead, 'lead', absent.id, {})).items).toMatchObject([{ cnj: severed.cnj, personId: id.Caio, baseOn: addCivilDays(today, -30) }]);
    const situation = async (process: LawProcess) => (await one<{ s: string | null }>('SELECT manual_situation AS s FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...scope, process.id]))!.s;
    expect([await situation(action), await situation(severed)]).toEqual([null, 'Suspenso']);
    const now = await fresh(severed);
    expect([now.classCode, now.subjects, now.legalPriorities.map((item) => item.code), now.confidentialityLevel]).toEqual([CLASSES.acao, ['Roubo'], ['elderly'], 0]);
    expect((await links.read(lead, 'lead', action.id, true)).items.at(-1)).toMatchObject({ relation: 'severed', cnj: severed.cnj, people: ['Caio Fictícia'], reason: 'absent', situation: 'Suspenso' });
    expect((await links.read(lead, 'lead', severed.id, true)).items[0]).toMatchObject({ relation: 'severed_from', cnj: action.cnj });

    // O preso que sai leva a prisão com ele, e as prioridades dos dois processos acompanham.
    const third = await sever(action, { cnj: cnjOf('9910010'), reason: 'detained', defendants: [id.Bruno!] });
    expect([await custodyOf(action, 'Bruno').catch(() => undefined), (await custodyOf(third, 'Bruno'))?.type]).toEqual([undefined, 'preventive']);
    // Ana segue presa pela ação do primeiro teste: aqui a marca passa a ser a de preso em outro processo.
    expect([(await fresh(action)).legalPriorities.map((item) => item.code), (await fresh(third)).legalPriorities.map((item) => item.code).sort()]).toEqual([['elderly', 'detained_elsewhere'], ['detained_defendant', 'elderly']]);
    expect((await links.read(lead, 'lead', third.id, true)).items.map((item) => item.relation)).toEqual(['severed_from', 'current', 'sibling']);
  });

  it('o sentido vem das classes: da fase posterior nada é trazido, a protetiva nunca é sucedida e, na mesma fase, a unidade escolhe', async () => {
    const [inquiry, action, protective, twin] = [await create('9910011', CLASSES.inquerito), await create('9910012', CLASSES.acao), await create('9910013', CLASSES.protetiva), await create('9910014', CLASSES.inquerito)];
    await link(action, 'Lia', 'defendant');
    await link(inquiry, 'Lia', 'defendant');
    await expect(links.preview(lead, inquiry, action)).rejects.toBeInstanceOf(ProcessLinkOrderError);
    for (const kind of ['succession', 'support'] as const) await expect(bring(inquiry, action, { kind, people: [id.Lia!] })).rejects.toBeInstanceOf(ProcessLinkOrderError);
    expect(await links.preview(lead, protective, inquiry)).toMatchObject({ kind: 'support', kinds: ['support'] });
    await expect(bring(protective, inquiry, { people: [id.Lia!] })).rejects.toBeInstanceOf(ProcessLinkOrderError);
    expect(await links.preview(lead, twin, inquiry)).toMatchObject({ kind: 'support', kinds: ['support', 'succession'] });
    expect(await links.preview(lead, twin, inquiry, 'succession')).toMatchObject({ kind: 'succession' });
    expect((await links.read(lead, 'lead', inquiry.id, true)).items).toHaveLength(1);
    // Ligado como apoio e depois trazido como fase anterior: a ligação acompanha.
    await bring(twin, inquiry, { kind: 'support', archive: false });
    expect((await links.read(lead, 'lead', twin.id, true)).items.map((item) => item.relation)).toEqual(['current', 'support']);
    await bring(twin, inquiry, { archive: false });
    expect((await links.read(lead, 'lead', twin.id, true)).items.map((item) => item.relation)).toEqual(['origin', 'current']);
  });

  it('outro réu segue depois para o mesmo desmembrado, e o papel que ele já tem lá não é trocado', async () => {
    const [action, target, cnj] = [await create('9910015', CLASSES.acao), await create('9910016', CLASSES.acao), cnjOf('9910016')];
    for (const name of ['Ana', 'Bruno', 'Caio', 'Lia']) await link(action, name, 'defendant');
    await link(target, 'Lia', 'victim');
    const count = async () => (await one<{ total: number }>('SELECT COUNT(*) AS total FROM law_process_links WHERE organization_id = ? AND unit_id = ? AND target_process_id = ?', [...scope, target.id]))!.total;
    await expect(sever(action, { cnj, defendants: [id.Lia!] })).rejects.toBeInstanceOf(ProcessLinkOtherRoleError);
    // A recusa desfaz tudo: nem ligação, nem réu fora do lugar.
    expect([await count(), (await names(action)).length]).toEqual([0, 4]);
    await sever(action, { cnj, defendants: [id.Ana!] });
    await expect(bring(target, action, { people: [id.Bruno!] })).rejects.toBeInstanceOf(ProcessLinkSeveredError);
    await sever(action, { cnj, defendants: [id.Bruno!], suspended: [{ personId: id.Bruno!, startedOn: addCivilDays(today, -5), listId: null }] });
    expect([await count(), await names(target)]).toEqual([1, ['Ana defendant', 'Bruno defendant', 'Lia victim']]);
    // Ana, que já estava lá, não está suspensa: o processo dela segue.
    expect((await one<{ s: string | null }>('SELECT manual_situation AS s FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...scope, target.id]))!.s).toBeNull();
    const inquiry = await create('9910017', CLASSES.inquerito);
    for (const name of ['Vera', 'Caio']) await link(inquiry, name, 'defendant');
    await bring(target, inquiry, {});
    // Ligado como fase anterior, não vira desmembrado.
    await expect(sever(await fresh(inquiry), { cnj, defendants: [id.Caio!] })).rejects.toBeInstanceOf(ProcessAlreadyLinkedError);
    await expect(sever(await fresh(target), { cnj: cnjOf('9910015'), defendants: [id.Ana!] })).rejects.toBeInstanceOf(ProcessLinkCycleError);
  });

  it('o desmembrado volta a andar quando recebe réu que responde, e o de outra matéria é recusado', async () => {
    const [action, civil] = [await create('9910020', CLASSES.acao), await create('9910021', 7)];
    for (const name of ['Ana', 'Bruno', 'Caio']) await link(action, name, 'defendant');
    const situation = async (process: LawProcess) => (await one<{ s: string | null }>('SELECT manual_situation AS s FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [...scope, process.id]))!.s;
    await expect(sever(action, { cnj: civil.cnj, defendants: [id.Caio!] })).rejects.toBeInstanceOf(ProcessLinkMatterError);
    const severed = await sever(action, { cnj: cnjOf('9910022'), defendants: [id.Caio!], suspended: [{ personId: id.Caio!, startedOn: addCivilDays(today, -5), listId: null }] });
    expect(await situation(severed)).toBe('Suspenso');
    await sever(action, { cnj: severed.cnj, defendants: [id.Bruno!] });
    expect([await situation(severed), await names(severed)]).toEqual([null, ['Bruno defendant', 'Caio defendant']]);
  });

  it('o crime que o processo novo já tem não entra de novo', async () => {
    const [inquiry, action] = [await create('9910018', CLASSES.inquerito), await create('9910019', CLASSES.acao)];
    for (const process of [inquiry, action]) {
      await link(process, 'Caio', 'defendant');
      await charges.create(lead, process.id, { personId: id.Caio!, charge: { ...crime, factOn: addCivilDays(today, -50) } });
    }
    // Outro fato igual no mesmo dia, e um sem data, não se confundem com o que já está lá.
    for (const factOn of [addCivilDays(today, -50), null]) await charges.create(lead, inquiry.id, { personId: id.Caio!, charge: { ...crime, factOn } });
    const seen = (await links.preview(lead, action, inquiry)).people[0]!.charges;
    expect(seen.map((item) => item.exists).sort()).toEqual([false, false, true]);
    const found = seen.find((item) => item.exists);
    await bring(action, inquiry, { people: [id.Caio!], charges: [found!.id] });
    expect((await charges.read(lead, action.id)).defendants[0]!.charges).toHaveLength(1);
    expect((await charges.read(lead, inquiry.id)).defendants[0]!.charges.filter((item) => item.closeReason === 'other_process')).toHaveLength(1);
    // O que já veio não faz o outro igual parecer repetido.
    const rest = (await links.preview(lead, action, inquiry)).people[0]!.charges;
    expect(rest.map((item) => item.exists)).toEqual([false, false]);
    await bring(action, inquiry, { people: [id.Caio!], charges: rest.map((item) => item.id) });
    expect((await charges.read(lead, action.id)).defendants[0]!.charges).toHaveLength(3);
  });

  it('nenhum processo arquivado pela ligação volta ao alerta de parado', async () => {
    const summary = await new ProcessListService(pool).summary(lead, 'lead');
    expect(summary.total).toBeGreaterThan(0);
    const idle = await new ProcessListService(pool).list(lead, 'lead', { limit: 100, idle: 'paused' } as never);
    expect(idle.processes.map((item) => item.cnj)).toContain(cnjOf('9910001'));
  });
});
