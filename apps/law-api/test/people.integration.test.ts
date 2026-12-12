import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, PersonDefendantUnderageError, PersonHasLinksError, PersonNameDuplicateError, PersonNotFoundError } from '../src/people.js';
import { ProcessDefendantUnderageError, ProcessPeopleService, ProcessPersonLinkNotFoundError } from '../src/process-people.js';
import { ProcessPriorityLockedError, ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('People integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const SECRET = 'synthetic-person-secret-with-at-least-32-bytes';
const sessionFor = (subject: string): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
});
const cnjOf = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('people rules in isolated MySQL (REI-705, REI-742, REI-746)', { timeout: 30_000 }, () => {
  let pool: Pool;
  let people: PeopleService;
  const lead = sessionFor('lead-synthetic');
  const server = sessionFor('server-synthetic');
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    people = new PeopleService(pool, SECRET);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('keeps category and primary phone and the WhatsApp channels', async () => {
    const person = await people.create(lead, { fullName: 'Contato Sintético 705', phones: [{ number: '7333330000' }, { number: '73999990000', primary: true }],
      whatsapps: [{ number: '73999990000' }] });
    expect(person.phones).toMatchObject([{ number: '7333330000', category: 'landline', primary: false }, { number: '73999990000', category: 'mobile', primary: true }]);
    expect(person.whatsapps).toMatchObject([{ number: '73999990000', primary: true }]);
    const changed = await people.update(lead, person.id, { phones: [{ number: '73988880000' }], whatsapps: [] });
    expect(changed.phones).toMatchObject([{ number: '73988880000', category: 'mobile', primary: true }]);
    expect(changed.whatsapps).toEqual([]);
  });

  it('warns about a repeated name, accepts the confirmation and audits it without personal data', async () => {
    const first = await people.create(lead, { fullName: 'Homônima Sintética' });
    const error = await people.create(lead, { fullName: 'HOMONIMA SINTETICA' }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(PersonNameDuplicateError);
    expect((error as PersonNameDuplicateError).matches.map((match) => match.id)).toContain(first.id);
    const second = await people.create(lead, { fullName: 'Homônima Sintética', confirmDuplicateName: true });
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE resource_type = 'person' AND resource_id = ? AND action_code = 'person.created'`, [second.id]);
    expect(JSON.parse(JSON.stringify(audit[0]!.data))).toEqual({ fields: ['fullName'], duplicateNameConfirmed: true });
  });

  it('lists the processes of a person by what the profile may read, and refuses to delete a linked person', async () => {
    const processes = new ProcessService(pool);
    const links = new ProcessPeopleService(pool);
    const open = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000705'), defendantName: 'Réu aberto', confidentialityLevel: 0, legalPriorities: [] });
    const secret = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000706'), defendantName: 'Réu sigiloso', confidentialityLevel: 3, legalPriorities: [] });
    const person = await people.create(lead, { fullName: 'Atuante Sintética', documents: [{ type: 'cpf', number: '52998224725' }] });
    await links.link(lead, open.process.id, { personId: person.id, role: 'victim' });
    await links.link(lead, secret.process.id, { personId: person.id, role: 'defense_witness' });

    const asLead = await people.processesOf(lead, 'lead', person.id);
    expect(asLead.hiddenCount).toBe(0);
    expect(asLead.processes.map((process) => process.role).sort()).toEqual(['defense_witness', 'victim']);
    // O servidor não lê o grau 3: o processo sigiloso entra só na contagem, sem número nem classe.
    const asServer = await people.processesOf(server, 'server', person.id);
    expect(asServer.processes.map((process) => process.cnj)).toEqual([open.process.cnj]);
    expect(asServer.hiddenCount).toBe(1);
    expect(JSON.stringify(asServer)).not.toContain(secret.process.cnj);

    await expect(people.remove(lead, person.id)).rejects.toBeInstanceOf(PersonHasLinksError);
    await links.unlink(lead, open.process.id, person.id);
    await links.unlink(lead, secret.process.id, person.id);
    await people.remove(lead, person.id);
    await expect(people.detail(lead, person.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_audit_events
      WHERE resource_type = 'person' AND resource_id = ? AND action_code = 'person.deleted'`, [person.id]);
    expect(Number(audit[0]!.total)).toBe(1);
  });
  it('refuses to delete a company that still has members, so their affiliations are not erased by the cascade', async () => {
    const company = await people.create(lead, { nature: 'legal', fullName: 'Empresa Sintética 746' });
    const member = await people.create(lead, { fullName: 'Sócio Sintético 746', companies: [{ companyId: company.id, role: 'Sócio' }] });
    await expect(people.remove(lead, company.id)).rejects.toBeInstanceOf(PersonHasLinksError);
    expect((await people.detail(lead, member.id)).companies).toHaveLength(1);
    await people.update(lead, member.id, { companies: [] });
    await people.remove(lead, company.id);
    await expect(people.detail(lead, company.id)).rejects.toBeInstanceOf(PersonNotFoundError);
  });
  it('only an adult natural person can be a defendant, and a minor victim locks the child and adolescent priority', async () => {
    const processes = new ProcessService(pool);
    const links = new ProcessPeopleService(pool);
    const year = new Date().getFullYear();
    const adult = await people.create(lead, { fullName: 'Adulto Sintético 18', birthDate: `${year - 30}-01-01`, documents: [{ type: 'cpf', number: '16899535009' }] });
    const minor = await people.create(lead, { fullName: 'Menor Sintético 17', birthDate: `${year - 10}-01-01`, documents: [{ type: 'cpf', number: '11144477735' }] });
    const unknown = await people.create(lead, { fullName: 'Sem Data Sintético', documents: [{ type: 'cpf', number: '39053344705' }] });
    const company = await people.create(lead, { nature: 'legal', fullName: 'Empresa Nova Sintética', birthDate: `${year - 1}-01-01`, documents: [{ type: 'cnpj', number: '11222333000181' }] });
    const first = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000707'), defendantName: 'Réu 707', confidentialityLevel: 0, legalPriorities: [] });
    const second = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000708'), defendantName: 'Réu 708', confidentialityLevel: 0, legalPriorities: [] });

    await expect(links.link(lead, first.process.id, { personId: minor.id, role: 'defendant' })).rejects.toBeInstanceOf(ProcessDefendantUnderageError);
    // Sem data de nascimento no cadastro, o vínculo como réu é liberado (não há idade para conferir).
    const undated = await people.create(lead, { fullName: 'Réu Sem Data Sintético' });
    await links.link(lead, first.process.id, { personId: undated.id, role: 'defendant', provisionalId: 'RG provisório 746' });
    await links.link(lead, first.process.id, { personId: adult.id, role: 'defendant' });
    // A idade só vale para pessoa física: uma empresa de menos de 18 anos pode ser ré e não trava a prioridade como vítima.
    await links.link(lead, first.process.id, { personId: company.id, role: 'defendant' });
    await links.link(lead, second.process.id, { personId: company.id, role: 'victim' });
    expect((await processes.findByCnj(lead, 'lead', second.process.cnj))!.lockedLegalPriorities ?? []).toEqual([]);

    // Vítima menor de 18 anos: a prioridade é marcada com o vínculo e não sai pela correção do processo.
    await links.link(lead, first.process.id, { personId: minor.id, role: 'victim' });
    const marked = (await processes.findByCnj(lead, 'lead', first.process.cnj))!;
    expect(marked.legalPriorities.map((priority) => priority.code)).toEqual(['child_or_adolescent']);
    expect(marked.lockedLegalPriorities).toEqual(['child_or_adolescent']);
    await expect(processes.update(lead, 'lead', first.process.cnj, { legalPriorities: [] })).rejects.toBeInstanceOf(ProcessPriorityLockedError);
    await processes.update(lead, 'lead', first.process.cnj, { legalPriorities: ['child_or_adolescent', 'elderly'] });
    // Dar a um réu já vinculado uma data de nascimento de menor é recusado.
    await expect(people.update(lead, adult.id, { birthDate: `${year - 5}-01-01` })).rejects.toBeInstanceOf(PersonDefendantUnderageError);
    // Quando a vítima passa a constar como menor depois, o outro processo dela também ganha a prioridade.
    await links.link(lead, second.process.id, { personId: unknown.id, role: 'victim' });
    expect((await processes.findByCnj(lead, 'lead', second.process.cnj))!.legalPriorities).toEqual([]);
    await people.update(lead, unknown.id, { birthDate: `${year - 12}-01-01` });
    expect((await processes.findByCnj(lead, 'lead', second.process.cnj))!.lockedLegalPriorities).toEqual(['child_or_adolescent']);
    // Trocar o papel mantém o vínculo e aplica as mesmas regras: menor não vira réu e vítima menor marca a prioridade.
    await expect(links.changeRole(lead, second.process.id, unknown.id, 'defendant')).rejects.toBeInstanceOf(ProcessDefendantUnderageError);
    const witness = await links.changeRole(lead, second.process.id, unknown.id, 'defense_witness');
    expect(witness.role).toBe('defense_witness');
    const third = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000709'), defendantName: 'Réu 709', confidentialityLevel: 0, legalPriorities: [] });
    await links.link(lead, third.process.id, { personId: minor.id, role: 'defense_witness' });
    expect((await processes.findByCnj(lead, 'lead', third.process.cnj))!.legalPriorities).toEqual([]);
    await links.changeRole(lead, third.process.id, minor.id, 'victim');
    expect((await processes.findByCnj(lead, 'lead', third.process.cnj))!.lockedLegalPriorities).toEqual(['child_or_adolescent']);
    await expect(links.changeRole(lead, third.process.id, adult.id, 'defense_witness')).rejects.toBeInstanceOf(ProcessPersonLinkNotFoundError);
  });
});
