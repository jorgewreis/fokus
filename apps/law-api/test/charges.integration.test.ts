import type { LawSession } from '@fokus/auth';
import type { LawChargeInput } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { ChargeChangedError, ChargeCompetenceError, ChargeDataError, ChargeDefendantNotFoundError, ChargeNotFoundError, ChargeReviewIncompleteError, ChargeService, ChargeSuspensionNotFoundError } from '../src/charges.js';
import { partiesOf, partyNames } from '../src/control-report-parties.js';
import { CustodyCivilProcessError, CustodyService } from '../src/custodies.js';
import { createLawDatabase } from '../src/database.js';
import { recordJudicialAct } from '../src/idle-processes.js';
import { applyPersonBirthDateRules, PeopleService, PersonHasLinksError } from '../src/people.js';
import { PersonMergeService } from '../src/person-merge.js';
import { addCivilMonths } from '../src/prescription.js';
import { PrescriptionNotifier } from '../src/prescription-notices.js';
import { lockOrganizationUnit } from '../src/production-policy-lock.js';
import { processMatter, roleLabelsOf } from '../src/process-class.js';
import { ProcessIndictmentDateError, ProcessIndictmentNotAllowedError, ProcessPeopleService, ProcessPersonChargedError, ProcessPersonLinkNotFoundError, ProcessRoleNotOfferedError } from '../src/process-people.js';
import { ProcessListService, ProcessService } from '../src/processes.js';
import { unitToday } from '../src/unit-calendar.js';
import { addCivilDays, unitTimeZones } from '../src/unit-time-zone.js';
import { CnjTableService } from '../src/cnj-tables.js';
import { changeCompetence, competenceImpact, readUnitCompetences } from '../src/unit-competences.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Charge integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const server: LawSession = { ...lead, subject: 'server-synthetic' };
const other: LawSession = { ...lead, tenant: { organizationId: 'other-org', unitId: 'other-unit' } };
const secret = 's'.repeat(64);
const empty: LawChargeInput = {
  provisionCode: null, crime: null, device: null, manualMaxDays: null, factOn: null, termOn: null, termReason: null, attempted: false, increase: null, decrease: null, heinous: null,
  sexualViolenceAgainstWoman: false, imprescriptible: false, receivedOn: null, pronouncedOn: null, pronouncementConfirmedOn: null, stage: null, expectedSentenceOn: null, sentenceKind: null,
  sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, appliedDays: null, regime: null, fineOnly: false, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
};

integration('imputações e prescrição', { timeout: 60_000 }, () => {
  let pool: Pool; let charges: ChargeService; let links: ProcessPeopleService; let people: PeopleService; let lists: ProcessListService; let today: string;
  const a = syntheticCnj('9900301'); const b = syntheticCnj('9900302'); const hidden = syntheticCnj('9900303'); const free = syntheticCnj('9900304');
  const ids: Record<string, string> = {};
  const of = async (cnj: string, name: string) => (await charges.read(lead, ids[cnj]!)).defendants.find((item) => item.personId === ids[name]);
  /** Furto recebido de modo que faltem `left` dias para os oito anos. */
  const theft = (left: number, more: Partial<LawChargeInput> = {}): LawChargeInput => {
    const receivedOn = addCivilDays(addCivilMonths(addCivilDays(today, left), -96), 1);
    return { ...empty, provisionCode: 'cp-155', factOn: addCivilDays(receivedOn, -30), receivedOn, ...more };
  };
  /** Altera como a tela: com a versão que acabou de ler. */
  const update = async (cnj: string, name: string, id: string, charge: LawChargeInput) => charges.update(lead, ids[cnj]!, id, { version: (await of(cnj, name))!.charges.find((item) => item.id === id)!.version, charge });
  const listed = async (prescription: 'expired' | 'high' | 'medium' | 'low' | 'suspended' | 'incomplete', session = lead, role: 'lead' | 'server' = 'lead') =>
    (await lists.list(session, role, { limit: 50, prescription })).processes.map((item) => item.cnj);

  const applyBirthDate = async (personId: string) => {
    const connection = await pool.getConnection();
    try { await applyPersonBirthDateRules(connection, lead, personId); } finally { connection.release(); }
  };

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    charges = new ChargeService(pool); links = new ProcessPeopleService(pool); people = new PeopleService(pool, secret); lists = new ProcessListService(pool);
    today = await unitToday(pool, tenant);
    const processes = new ProcessService(pool);
    for (const [cnj, level] of [[a, 0], [b, 0], [hidden, 5], [free, 0]] as const) ids[cnj] = (await processes.createOrReuse(lead, 'lead', { cnj, confidentialityLevel: level })).process.id;
    for (const name of ['Ana Fictícia', 'Bruno Fictício', 'Caio Fictício']) ids[name] = (await people.create(lead, { nature: 'natural', fullName: name, birthDate: '1980-02-03' } as never)).id;
    for (const [cnj, name] of [[a, 'Ana Fictícia'], [a, 'Bruno Fictício'], [b, 'Ana Fictícia'], [hidden, 'Caio Fictício']] as const) await links.link(lead, ids[cnj]!, { personId: ids[name]!, role: 'defendant', provisionalId: 'Teste' });
  });
  afterAll(async () => pool?.end());

  it('unidade sem a competência não recebe imputação; importar libera, e repetir não grava de novo', async () => {
    const attempt = () => charges.create(lead, ids[a]!, { personId: ids['Ana Fictícia']!, charge: theft(700) });
    await changeCompetence(pool, lead, 'criminal', 'remove');
    await expect(attempt()).rejects.toBeInstanceOf(ChargeCompetenceError);
    // Dois pedidos ao mesmo tempo: a trava da unidade deixa um só gravar e auditar.
    await Promise.all([changeCompetence(pool, lead, 'criminal', 'import'), changeCompetence(pool, lead, 'criminal', 'import')]);
    const [events] = await pool.execute<RowDataPacket[]>("SELECT 1 FROM law_audit_events WHERE action_code = 'unit.policy.competence_imported' AND unit_id = ?", [tenant.unitId]);
    expect(events).toHaveLength(1);
    expect((await readUnitCompetences(pool, other.tenant)).every((entry) => entry.status === 'never')).toBe(true);
  });

  it('calcula por réu e crime, e a lista mostra a pior situação sem nome de ninguém', async () => {
    await charges.create(lead, ids[a]!, { personId: ids['Ana Fictícia']!, charge: theft(700) });
    await charges.create(lead, ids[a]!, { personId: ids['Bruno Fictício']!, charge: theft(100) });
    expect((await of(a, 'Ana Fictícia'))!.charges[0]).toMatchObject({ title: 'Furto simples', reference: 'Código Penal, art. 155, caput', review: 'none', prescription: { state: 'running', risk: 'low', remainingDays: 700 } });
    expect(await listed('high')).toEqual([a]);
    const item = (await lists.list(lead, 'lead', { limit: 50, query: a })).processes[0]!;
    expect(item.prescription).toEqual({ state: 'running', limitOn: addCivilDays(today, 100), risk: 'high', suspendedOn: null, crime: 'Furto simples', charges: 2 });
    expect((await lists.list(lead, 'lead', { limit: 50, query: free })).processes[0]!.prescription).toBeNull();
  });

  it('o processo sigiloso só aparece, na lista e na contagem, para quem o alcança', async () => {
    await charges.create(lead, ids[hidden]!, { personId: ids['Caio Fictício']!, charge: theft(50) });
    expect(await listed('high')).toEqual([hidden, a]);
    expect(await listed('high', server, 'server')).toEqual([a]);
    expect((await lists.summary(lead, 'lead')).prescription!.high - (await lists.summary(server, 'server')).prescription!.high).toBe(1);
  });

  it('o tempo sem ato do juiz pesa no risco', async () => {
    await charges.create(lead, ids[b]!, { personId: ids['Ana Fictícia']!, charge: theft(600) });
    expect(await listed('low')).toEqual([b]);
    await recordJudicialAct(pool, lead, ids[b]!, { on: addCivilDays(today, -110), kind: 'order' });
    expect(await listed('medium')).toEqual([b]);
    expect((await of(b, 'Ana Fictícia'))!.charges[0]!.prescription.reasons).toContain('Sem ato do juiz há 110 dias');
  });

  it('a conferência vale até a conta mudar, e conta incompleta não se confere', async () => {
    const id = (await of(a, 'Ana Fictícia'))!.charges[0]!.id;
    const seen = (await of(a, 'Ana Fictícia'))!.charges[0]!;
    await charges.review(lead, ids[a]!, id, seen.fingerprint);
    expect((await of(a, 'Ana Fictícia'))!.charges[0]).toMatchObject({ review: 'current', reviewedOn: today });
    await charges.addSuspension(lead, ids[a]!, { personId: ids['Ana Fictícia']!, suspension: { startedOn: addCivilDays(today, -40), endedOn: addCivilDays(today, -10), reason: 'conditional_suspension' } });
    expect((await of(a, 'Ana Fictícia'))!.charges[0]).toMatchObject({ review: 'stale', prescription: { remainingDays: 730 } });
    // A suspensão é de um réu só: a do outro segue igual.
    expect((await of(a, 'Bruno Fictício'))!.charges[0]!.prescription.remainingDays).toBe(100);
    // A conta da tela não é mais esta, e a versão lida antes da conferência também envelheceu.
    await expect(charges.review(lead, ids[a]!, id, seen.fingerprint)).rejects.toBeInstanceOf(ChargeChangedError);
    await expect(charges.update(lead, ids[a]!, id, { version: seen.version, charge: theft(700) })).rejects.toBeInstanceOf(ChargeChangedError);
    await update(a, 'Ana Fictícia', id, theft(700, { factOn: null }));
    await expect(charges.review(lead, ids[a]!, id, (await of(a, 'Ana Fictícia'))!.charges[0]!.fingerprint)).rejects.toBeInstanceOf(ChargeReviewIncompleteError);
    await update(a, 'Ana Fictícia', id, theft(700));
  });

  it('corrige e apaga a suspensão, com o valor anterior na auditoria', async () => {
    const [suspension] = (await of(a, 'Ana Fictícia'))!.suspensions;
    await charges.changeSuspension(lead, ids[a]!, suspension!.id, { startedOn: suspension!.startedOn, endedOn: null, reason: 'conditional_suspension' });
    expect((await of(a, 'Ana Fictícia'))!.charges[0]!.prescription).toMatchObject({ state: 'suspended', limitOn: null });
    await expect(charges.changeSuspension(lead, ids[b]!, suspension!.id, null)).rejects.toBeInstanceOf(ChargeSuspensionNotFoundError);
    await charges.changeSuspension(lead, ids[a]!, suspension!.id, null);
    expect((await of(a, 'Ana Fictícia'))!.suspensions).toEqual([]);
    const [events] = await pool.execute<Array<RowDataPacket & { data: { changes: Record<string, unknown> } }>>(`SELECT event_data AS data FROM law_audit_events WHERE action_code = 'process.charge_suspension.deleted' AND resource_id = ?`, [ids[a]!]);
    expect(events[0]!.data.changes).toMatchObject({ cause: { from: 'conditional_suspension', to: null }, startedOn: { from: addCivilDays(today, -40), to: null } });
  });

  it('recusa quem não é réu, dado incoerente e registro de outro processo ou de outra unidade', async () => {
    const id = (await of(a, 'Ana Fictícia'))!.charges[0]!.id;
    await expect(charges.create(lead, ids[a]!, { personId: ids['Caio Fictício']!, charge: theft(100) })).rejects.toBeInstanceOf(ChargeDefendantNotFoundError);
    await expect(charges.create(lead, ids[a]!, { personId: ids['Ana Fictícia']!, charge: theft(100, { factOn: today }) })).rejects.toBeInstanceOf(ChargeDataError);
    await expect(charges.update(lead, ids[b]!, id, { version: '1', charge: theft(100) })).rejects.toBeInstanceOf(ChargeNotFoundError);
    await expect(charges.update(other, ids[a]!, id, { version: '1', charge: theft(100) })).rejects.toBeInstanceOf(ChargeNotFoundError);
    expect((await charges.read(other, ids[a]!)).defendants).toEqual([]);
  });

  it('grava e devolve a sentença e o valor da multa, que a Guia vai ler', async () => {
    const id = (await of(b, 'Ana Fictícia'))!.charges[0]!.id;
    await update(b, 'Ana Fictícia', id, { ...empty, provisionCode: 'drogas-33', factOn: '2020-02-01', receivedOn: '2020-06-01', sentenceKind: 'conviction', sentenceOn: '2021-03-01', sentencePublishedOn: '2021-03-02',
      appliedDays: 1995, regime: 'semi_open', fineDays: 500, fineNumerator: 1, fineDenominator: 30, finalForProsecutionOn: '2021-04-01' });
    expect((await of(b, 'Ana Fictícia'))!.charges[0]).toMatchObject({ appliedDays: 1995, regime: 'semi_open', heinous: null, heinousSuggested: 'equivalent', fine: { amountCents: 1_741_666, wageCents: 104_500 }, prescription: { limitOn: '2033-03-01' } });
  });

  it('avisa a chefia uma vez por etapa, sem nome nem crime no título', async () => {
    const notifier = new PrescriptionNotifier(pool, new AuthorizationService(pool, 'sem-cpf-neste-teste'));
    const zone = await unitTimeZones(pool).zoneOf(tenant);
    expect(await notifier.runInZone(zone)).toBeGreaterThan(0);
    expect(await notifier.runInZone(zone)).toBe(0);
    // O prazo vencido de um réu não cala o aviso do outro, no mesmo processo.
    await charges.create(lead, ids[a]!, { personId: ids['Ana Fictícia']!, charge: theft(-5) });
    await charges.create(lead, ids[a]!, { personId: ids['Bruno Fictício']!, charge: theft(60) });
    expect(await notifier.runInZone(zone)).toBeGreaterThanOrEqual(2);
    const [rows] = await pool.execute<Array<RowDataPacket & { title: string; processId: string; subject: string; link: string }>>("SELECT title, process_id AS processId, recipient_subject AS subject, link FROM law_system_notices WHERE notice_type = 'prescription'");
    expect(new Set(rows.map((row) => row.processId))).toEqual(new Set([ids[a], ids[hidden]]));
    expect(rows.map((row) => row.subject)).not.toContain('server-synthetic');
    for (const row of rows) { expect(row.title).not.toMatch(/Bruno|Caio|Furto/); expect(row.link).toMatch(/^\/processos\/\d{7}-\d{2}\.2026\.8\.05\.0001\?aba=imputacoes$/); }
  });

  it('oferece de novo o que a unidade digitou, só dos processos que a pessoa vê', async () => {
    await charges.create(lead, ids[hidden]!, { personId: ids['Caio Fictício']!, charge: { ...empty, crime: 'Crime ambiental fictício', device: 'Lei nº 9.605/1998, art. 54', manualMaxDays: 1440, factOn: '2024-01-01' } });
    expect((await charges.provisions(lead, 'lead', 'ambiental', undefined)).custom).toEqual([{ crime: 'Crime ambiental fictício', device: 'Lei nº 9.605/1998, art. 54', maxDays: 1440 }]);
    expect((await charges.provisions(server, 'server', 'ambiental', undefined)).custom).toEqual([]);
  });

  it('com imputação em aberto, o réu não sai do processo nem do cadastro; a unificação a leva e a devolve', async () => {
    await expect(links.unlink(lead, ids[a]!, ids['Bruno Fictício']!)).rejects.toBeInstanceOf(ProcessPersonChargedError);
    await expect(links.changeRole(lead, ids[a]!, ids['Bruno Fictício']!, 'interested_third_party')).rejects.toBeInstanceOf(ProcessPersonChargedError);
    const merges = new PersonMergeService(pool, secret);
    ids['Bruno Repetido'] = (await people.create(lead, { nature: 'natural', fullName: 'Bruno Repetido' } as never)).id;
    const merge = await merges.merge(lead, ids['Bruno Repetido']!, { absorbedId: ids['Bruno Fictício']!, reason: 'Cadastro repetido' });
    expect(merge.moved).toMatchObject({ charges: 2 });
    expect((await of(a, 'Bruno Repetido'))!.charges).toHaveLength(2);
    await merges.undo(lead, merge.id);
    for (const charge of (await of(a, 'Bruno Fictício'))!.charges) await update(a, 'Bruno Fictício', charge.id, theft(100, { closeReason: 'dismissed' }));
    expect(await listed('high')).toEqual([hidden]);
    await links.unlink(lead, ids[a]!, ids['Bruno Fictício']!);
    await expect(people.remove(lead, ids['Bruno Fictício']!)).rejects.toBeInstanceOf(PersonHasLinksError);
    expect((await of(a, 'Bruno Fictício'))!.charges[0]!.prescription.state).toBe('closed');
  });

  it('remover a competência preserva o que há: quem tem imputação segue, e só o processo sem imputação deixa de receber', async () => {
    const before = (await of(b, 'Ana Fictícia'))!.charges;
    expect(await competenceImpact(pool, lead, 'lead', 'criminal', 'remove')).toMatchObject({ prescription: 'kept', chargedProcesses: 3 });
    await changeCompetence(pool, lead, 'criminal', 'remove');
    expect((await of(b, 'Ana Fictícia'))!.charges).toEqual(before);
    expect(await listed('high')).toEqual([hidden]);
    await charges.create(lead, ids[b]!, { personId: ids['Ana Fictícia']!, charge: theft(500) });
    await links.link(lead, ids[free]!, { personId: ids['Ana Fictícia']!, role: 'defendant', provisionalId: 'RG fictício 1' } as never);
    await expect(charges.create(lead, ids[free]!, { personId: ids['Ana Fictícia']!, charge: theft(500) })).rejects.toBeInstanceOf(ChargeCompetenceError);
    await changeCompetence(pool, lead, 'criminal', 'import');
    // Remoção em andamento: a imputação espera a trava da unidade e, confirmada a remoção, é recusada.
    const removal = await pool.getConnection();
    try {
      await removal.beginTransaction();
      await lockOrganizationUnit(removal, tenant.organizationId, tenant.unitId);
      await removal.execute("UPDATE law_unit_competences SET status = 'removed' WHERE organization_id = ? AND unit_id = ?", [tenant.organizationId, tenant.unitId]);
      const waiting = charges.create(lead, ids[free]!, { personId: ids['Ana Fictícia']!, charge: theft(500) }).then(() => 'gravou', (error: unknown) => error);
      await new Promise((resolve) => { setTimeout(resolve, 300); });
      await removal.commit();
      expect(await waiting).toBeInstanceOf(ChargeCompetenceError);
    } finally { removal.release(); }
    await changeCompetence(pool, lead, 'criminal', 'import');
    await charges.create(lead, ids[free]!, { personId: ids['Ana Fictícia']!, charge: theft(500) });
    expect((await of(free, 'Ana Fictícia'))!.charges).toHaveLength(1);
  });

  // Competência do processo (29/12/2026).
  it('a competência é do processo: a classe sugere, a primeira importada vale para os sem nenhuma, e a prescrição segue a do processo', async () => {
    const processes = new ProcessService(pool);
    const code = "INSERT INTO law_cnj_table_items (kind, code, name, parent_code) VALUES ('class', 268, 'Processo criminal', NULL), ('class', 281, 'Procedimento comum', 268), ('class', 283, 'Ordinário', 281), ('class', 2, 'Processo cível', NULL) ON DUPLICATE KEY UPDATE name = VALUES(name)";
    await pool.execute(code);
    await changeCompetence(pool, lead, 'criminal', 'remove');
    const create = async (sequence: string, more: object = {}) => (await processes.createOrReuse(lead, 'lead', { cnj: syntheticCnj(sequence), confidentialityLevel: 0, ...more })).process;
    const orphan = await create('9900310');
    expect(orphan.competence).toBeNull();
    await changeCompetence(pool, lead, 'criminal', 'import');
    expect((await processes.findByCnj(lead, 'lead', orphan.cnj))!.competence).toBe('criminal');
    // A segunda ainda não pode ser importada pela tela: entra direto no banco fictício.
    await pool.execute("INSERT INTO law_unit_competences (organization_id, unit_id, competence_code) VALUES (?, ?, 'civel')", [tenant.organizationId, tenant.unitId]);
    expect((await create('9900311', { classCode: 283, className: 'Ordinário' })).competence).toBe('criminal');
    const civil = await create('9900312', { classCode: 2, className: 'Processo cível' });
    expect(civil.competence).toBe('civel');
    // O cadastro novo pergunta antes: a tela só oferece as prioridades da competência que a classe dará.
    expect(await new CnjTableService(pool, null).competenceOf(tenant, 283)).toBe('criminal');
    const unknown = await create('9900313');
    expect(unknown.competence).toBeNull();
    expect((await lists.list(lead, 'lead', { limit: 50, query: civil.cnj })).processes[0]!.competence).toBe('civel');
    await links.link(lead, civil.id, { personId: ids['Ana Fictícia']!, role: 'defendant', provisionalId: 'RG fictício 1' } as never);
    const attempt = () => charges.create(lead, civil.id, { personId: ids['Ana Fictícia']!, charge: theft(500) });
    await expect(attempt()).rejects.toBeInstanceOf(ChargeCompetenceError);
    expect((await processes.update(lead, 'lead', civil.cnj, { competence: 'criminal' })).competence).toBe('criminal');
    await attempt();
    await processes.update(lead, 'lead', civil.cnj, { competence: 'civel' });
    expect((await charges.read(lead, civil.id)).defendants[0]!.charges).toHaveLength(1);
  });

  // Nome do papel pela classe (Jorge, 29/12/2026).
  it('no inquérito é investigado, vira indiciado com o ato do delegado e réu quando a classe muda, sem refazer o vínculo', async () => {
    await pool.execute("INSERT INTO law_cnj_table_items (kind, code, name, parent_code) VALUES ('class', 277, 'Procedimentos investigatórios', 268), ('class', 279, 'Inquérito policial', 277) ON DUPLICATE KEY UPDATE name = VALUES(name)");
    const processes = new ProcessService(pool);
    const inquiry = (await processes.createOrReuse(lead, 'lead', { cnj: syntheticCnj('9900320'), confidentialityLevel: 0, classCode: 279, className: 'Inquérito policial' })).process;
    await links.link(lead, inquiry.id, { personId: ids['Ana Fictícia']!, role: 'defendant', provisionalId: 'RG fictício 1' } as never);
    const shown = async () => (await people.processesOf(lead, 'lead', ids['Ana Fictícia']!)).processes.find((item) => item.cnj === inquiry.cnj);
    expect(await shown()).toMatchObject({ role: 'defendant', roleLabel: 'Investigado' });
    const indict = (personId: string, on: string | null, processId = inquiry.id) => links.setIndictment(lead, processId, personId, on);
    await expect(indict(ids['Ana Fictícia']!, addCivilDays(today, 1))).rejects.toBeInstanceOf(ProcessIndictmentDateError);
    // Na ação penal, quem está na posição de réu não recebe indiciamento.
    await expect(indict(ids['Ana Fictícia']!, today, ids[free]!)).rejects.toBeInstanceOf(ProcessIndictmentNotAllowedError);
    await expect(indict('inexistente', today)).rejects.toBeInstanceOf(ProcessPersonLinkNotFoundError);
    expect((await indict(ids['Ana Fictícia']!, today)).indictedOn).toBe(today);
    await indict(ids['Ana Fictícia']!, today);
    const [audited] = await pool.execute<RowDataPacket[]>("SELECT 1 FROM law_audit_events WHERE action_code = 'process.person.indictment_changed' AND resource_id = ?", [inquiry.id]);
    expect(audited).toHaveLength(1);
    expect(await shown()).toMatchObject({ role: 'defendant', roleLabel: 'Indiciado' });
    // Unificação: quem fica herda o indiciamento no mesmo processo, e desfazer o devolve a quem o tinha.
    const twin = (await people.create(lead, { nature: 'natural', fullName: 'Ana Repetida' } as never)).id;
    await links.link(lead, inquiry.id, { personId: twin, role: 'defendant', provisionalId: 'RG fictício 9' } as never);
    const merges = new PersonMergeService(pool, secret);
    const merge = await merges.merge(lead, twin, { absorbedId: ids['Ana Fictícia']!, reason: 'Cadastro repetido' });
    const indictedOf = async () => Object.fromEntries((await links.list(lead, inquiry.id)).people.map((person) => [person.personId, person.indictedOn]));
    expect(await indictedOf()).toEqual({ [twin]: today });
    await merges.undo(lead, merge.id);
    expect(await indictedOf()).toEqual({ [twin]: null, [ids['Ana Fictícia']!]: today });
    // A data corrigida depois da unificação não se perde ao desfazer.
    const again = await merges.merge(lead, twin, { absorbedId: ids['Ana Fictícia']!, reason: 'Cadastro repetido' });
    await indict(twin, addCivilDays(today, -3));
    await merges.undo(lead, again.id);
    expect(await indictedOf()).toEqual({ [twin]: addCivilDays(today, -3), [ids['Ana Fictícia']!]: today });
    await links.unlink(lead, inquiry.id, twin);
    await processes.update(lead, 'lead', inquiry.cnj, { classCode: 283, className: 'Ordinário' });
    expect(await shown()).toMatchObject({ role: 'defendant', roleLabel: 'Réu' });
    const labels = await roleLabelsOf(pool, tenant, [inquiry.id, ids[a]!, inquiry.id]);
    expect([labels.size, labels.get(ids[a]!)!.defendant]).toEqual([2, 'Réu']);
  });

  it('processo cível: autor no lugar da vítima, réu menor aceito, sem prisão nem prioridade de réu preso', async () => {
    const processes = new ProcessService(pool);
    const civil = (await processes.createOrReuse(lead, 'lead', { cnj: syntheticCnj('9900341'), confidentialityLevel: 0 })).process;
    await pool.execute("UPDATE law_processes SET competence_code = 'juizado_civel' WHERE organization_id = ? AND unit_id = ? AND process_id = ?", [tenant.organizationId, tenant.unitId, civil.id]);
    expect(await processMatter(pool, tenant, civil.id)).toBe('civil');
    const claimant = (await people.create(lead, { nature: 'natural', fullName: 'Dora Fictícia', birthDate: '1970-01-01' } as never)).id;
    const minor = (await people.create(lead, { nature: 'natural', fullName: 'Enzo Fictício', birthDate: addCivilDays(today, -4000) } as never)).id;
    const as = (personId: string, role: string) => links.link(lead, civil.id, { personId, role, provisionalId: 'Sem documento' } as never);
    await expect(as(claimant, 'victim')).rejects.toBeInstanceOf(ProcessRoleNotOfferedError);
    await expect(links.link(lead, ids[free]!, { personId: claimant, role: 'claimant', provisionalId: 'Sem documento' } as never)).rejects.toBeInstanceOf(ProcessRoleNotOfferedError);
    await as(claimant, 'claimant'); await as(minor, 'defendant');
    await expect(links.changeRole(lead, civil.id, claimant, 'private_prosecutor')).rejects.toBeInstanceOf(ProcessRoleNotOfferedError);
    // Salvar a ficha do réu menor também não é recusado; no criminal, continua sendo.
    await applyBirthDate(minor);
    await expect(new CustodyService(pool).create(lead, civil.id, minor, { origin: 'process', type: 'preventive', startedOn: today } as never)).rejects.toBeInstanceOf(CustodyCivilProcessError);
    const [parties] = await partiesOf(pool, [tenant.organizationId, tenant.unitId], [{ processId: civil.id, personId: claimant }], secret, false);
    expect([parties!.accused.map((item) => item.name), parties!.victim.map((item) => [item.name, item.claimant])]).toEqual([['Enzo Fictício'], [['Dora Fictícia', true]]]);
    // Repetir o papel do réu menor não esbarra na regra de idade do crime.
    await links.changeRole(lead, civil.id, minor, 'defendant');
    // Vítima de antes de o processo ser cível: não vira autora na relação, a menos que o registro seja dela.
    await pool.execute("INSERT INTO law_process_people (organization_id, unit_id, process_id, person_id, role_code, provisional_id, created_by_issuer, created_by_subject) SELECT organization_id, unit_id, ?, ?, 'victim', 'Sem documento', created_by_issuer, created_by_subject FROM law_process_people WHERE process_id = ? LIMIT 1",
      [civil.id, ids['Caio Fictício']!, civil.id]);
    const rows = await partiesOf(pool, [tenant.organizationId, tenant.unitId], [claimant, minor, ids['Caio Fictício']!].map((personId) => ({ processId: civil.id, personId })), secret, false);
    expect(rows.map((row) => row.victim.map((item) => [item.name, item.claimant ?? false]))).toEqual([[['Dora Fictícia', true]], [['Dora Fictícia', true]], [['Caio Fictício', false]]]);
    expect(partyNames(rows[0]!.victim)).toContain('Dora Fictícia autor');
    expect((await roleLabelsOf(pool, tenant, [civil.id])).get(civil.id)).toMatchObject({ claimant: 'Autor', defense_lawyer: 'Advogado' });
    // Quem está preso em processo criminal e é réu aqui não marca este processo como de réu preso.
    const held = (await people.create(lead, { nature: 'natural', fullName: 'Fábio Fictício', birthDate: '1985-05-05' } as never)).id;
    await as(held, 'defendant');
    await links.link(lead, ids[free]!, { personId: held, role: 'defendant', provisionalId: 'Sem documento' } as never);
    await new CustodyService(pool).create(lead, ids[free]!, held, { origin: 'process', type: 'preventive', startedOn: today } as never);
    const [marks] = await pool.execute<RowDataPacket[]>('SELECT process_id AS id FROM law_process_legal_priorities WHERE organization_id = ? AND unit_id = ? AND process_id IN (?, ?) AND from_custody = TRUE',
      [tenant.organizationId, tenant.unitId, civil.id, ids[free]!]);
    expect(marks.map((row) => row.id)).toEqual([ids[free]]);
  });
});
