import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { PeopleService, PersonDefendantUnderageError, PersonHasLinksError, PersonNameDuplicateError, PersonNotFoundError, registerPeopleRoutes } from '../src/people.js';
import { ProcessDefendantUnderageError, ProcessPeopleService, ProcessPersonLinkNotFoundError } from '../src/process-people.js';
import { ProcessPriorityLockedError, ProcessService } from '../src/processes.js';
import { resolveLawAuthorization, type LawRole } from '../src/authorization.js';
import { buildRouteTestApp } from './helpers/route-app.js';
import { PersonMergeAlreadyUndoneError, PersonMergeConflictError, PersonMergeService } from '../src/person-merge.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('People integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const SECRET = 'synthetic-person-secret-with-at-least-32-bytes';
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId },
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
    const appFor = (session: LawSession, role: LawRole) => {
      const authorization = resolveLawAuthorization({ role, entitlementActive: true, overrides: [{ permission: 'person.delete', effect: 'grant' }], policies: {}, substitute: false });
      const app = buildRouteTestApp({ session, authorization });
      registerPeopleRoutes(app, pool, SECRET);
      return app;
    };
    const path = `/people/${person.id}`;
    const serverApp = appFor(server, 'server');
    const leadApp = appFor(lead, 'lead');
    const otherApp = appFor(sessionFor('server-synthetic', 'other-unit'), 'server');
    try {
      const before = await serverApp.inject(`${path}/processes`);
      const summaryBefore = await serverApp.inject('/people/summary');
      expect(before.json()).toEqual({ processes: [expect.objectContaining({ cnj: open.process.cnj, role: 'victim' })] });
      expect(summaryBefore.json().byRole).toMatchObject({ victim: 1, defense_witness: 0 });
      const deniedBefore = await serverApp.inject({ method: 'DELETE', url: path });
      expect(deniedBefore.statusCode).toBe(403);

      await links.link(lead, secret.process.id, { personId: person.id, role: 'defense_witness' });
      const after = await serverApp.inject(`${path}/processes`);
      const summaryAfter = await serverApp.inject('/people/summary');
      expect(after.json()).toEqual(before.json());
      expect(summaryAfter.json().byRole).toEqual(summaryBefore.json().byRole);
      expect((await serverApp.inject({ method: 'DELETE', url: path })).json()).toEqual(deniedBefore.json());
      const leadResponse = await leadApp.inject(`${path}/processes`);
      expect(leadResponse.json().processes.map((process: { role: string }) => process.role).sort()).toEqual(['defense_witness', 'victim']);
      expect((await leadApp.inject('/people/summary')).json().byRole).toMatchObject({ victim: 1, defense_witness: 1 });
      expect((await otherApp.inject(`${path}/processes`)).statusCode).toBe(404);
      expect((await otherApp.inject('/people/summary')).json().byRole).toMatchObject({ victim: 0, defense_witness: 0 });
    } finally {
      await Promise.all([serverApp.close(), leadApp.close(), otherApp.close()]);
    }

    await expect(people.remove(lead, person.id)).rejects.toBeInstanceOf(PersonHasLinksError);
    await links.unlink(lead, open.process.id, person.id);
    await links.unlink(lead, secret.process.id, person.id);
    await people.remove(lead, person.id);
    await expect(people.detail(lead, person.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_audit_events
      WHERE resource_type = 'person' AND resource_id = ? AND action_code = 'person.deleted'`, [person.id]);
    expect(Number(audit[0]!.total)).toBe(1);
  });

  it('rolls back unlink when the audit actor cannot be written and records a successful unlink exactly once (REI-822)', async () => {
    const processes = new ProcessService(pool);
    const links = new ProcessPeopleService(pool);
    const { process } = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000822'), confidentialityLevel: 0, legalPriorities: [] });
    const person = await people.create(lead, { fullName: 'Vínculo Sintético 822' });
    await links.link(lead, process.id, { personId: person.id, role: 'victim', provisionalId: 'Identificação sintética' });

    // A chave estrangeira do ator força a falha real do INSERT, após o DELETE na mesma conexão.
    await expect(links.unlink(sessionFor('actor-without-assignment'), process.id, person.id)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    expect((await links.list(lead, process.id)).people).toMatchObject([{ personId: person.id }]);

    await links.unlink(lead, process.id, person.id);
    expect((await links.list(lead, process.id)).people).toEqual([]);
    await expect(links.unlink(lead, process.id, person.id)).rejects.toBeInstanceOf(ProcessPersonLinkNotFoundError);
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT actor_subject AS actor, event_data AS data FROM law_audit_events
      WHERE organization_id = ? AND unit_id = ? AND resource_type = 'process' AND resource_id = ? AND action_code = 'process.person.unlinked'`,
    [lead.tenant.organizationId, lead.tenant.unitId, process.id]);
    expect(audit).toEqual([{ actor: lead.subject, data: { personId: person.id } }]);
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
    // Infância e Juventude (31/12/2026): na apuração de ato infracional quem responde é o adolescente, e a idade não impede o vínculo.
    const youth = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000710'), defendantName: 'Parte 710', confidentialityLevel: 0, legalPriorities: [] });
    await pool.execute("UPDATE law_processes SET competence_code = 'infancia' WHERE organization_id = ? AND unit_id = ? AND process_id = ?", [lead.tenant.organizationId, lead.tenant.unitId, youth.process.id]);
    expect((await links.link(lead, youth.process.id, { personId: minor.id, role: 'defendant' })).role).toBe('defendant');
  });

  it('unifica duas pessoas preservando todos os vínculos, audita e desfaz pela foto (REI-842)', async () => {
    const merges = new PersonMergeService(pool, SECRET);
    const processes = new ProcessService(pool);
    const links = new ProcessPeopleService(pool);
    const company = await people.create(lead, { nature: 'legal', fullName: 'Empresa Unificação Sintética' });
    const survivor = await people.create(lead, { fullName: 'Maria Sintética Unificada', birthDate: '1980-02-03',
      documents: [{ type: 'cpf', number: '84284284258' }], phones: [{ number: '73999990001' }] });
    const absorbed = await people.create(lead, { fullName: 'Maria Souza Unificada', birthDate: '1980-02-03',
      documents: [{ type: 'rg', number: '998877', issuer: 'SSP/BA' }], phones: [{ number: '73999990001' }, { number: '73999990002' }],
      emails: [{ address: 'maria.unificada@exemplo.test' }], companies: [{ companyId: company.id, role: 'Sócia' }] });
    const first = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000842'), defendantName: 'Réu 842 A', confidentialityLevel: 0, legalPriorities: [] });
    const second = await processes.createOrReuse(lead, 'lead', { cnj: cnjOf('9000843'), defendantName: 'Réu 842 B', confidentialityLevel: 0, legalPriorities: [] });
    await links.link(lead, first.process.id, { personId: absorbed.id, role: 'victim', provisionalId: 'Identificação sintética' });
    await links.link(lead, second.process.id, { personId: survivor.id, role: 'victim' });

    const signals = await merges.duplicates(lead, survivor.id, 'lead');
    expect(signals).toEqual([expect.objectContaining({ id: absorbed.id, reasons: ['name_birth_date'] })]);

    const merge = await merges.merge(lead, survivor.id, { absorbedId: absorbed.id, reason: 'Mesma pessoa, conferida pelo RG nos autos' });
    expect(merge.moved).toEqual({ documents: 1, phones: 1, emails: 1, processes: 1, affiliations: 1 });
    await expect(people.detail(lead, absorbed.id)).rejects.toBeInstanceOf(PersonNotFoundError);
    const merged = await people.detail(lead, survivor.id, 'lead');
    expect(merged.documents.map((document) => document.type)).toEqual(['cpf', 'rg']);
    expect(merged.phones.map((phone) => phone.number)).toEqual(['73999990001', '73999990002']);
    expect(merged.phones.filter((phone) => phone.primary)).toHaveLength(1);
    expect(merged.emails).toEqual([{ address: 'maria.unificada@exemplo.test' }]);
    expect(merged.companies).toEqual([{ companyId: company.id, companyName: company.fullName, role: 'Sócia' }]);
    const linked = await people.processesOf(lead, 'lead', survivor.id);
    expect(linked.processes.map((process) => process.cnj).sort()).toEqual([first.process.cnj, second.process.cnj].sort());
    const [audit] = await pool.execute<RowDataPacket[]>(`SELECT event_data AS data FROM law_audit_events
      WHERE resource_type = 'person' AND resource_id = ? AND action_code = 'person.merged'`, [survivor.id]);
    expect(JSON.parse(JSON.stringify(audit[0]!.data))).toMatchObject({ mergeId: merge.id, absorbedId: absorbed.id });
    expect(JSON.stringify(audit[0]!.data)).not.toContain('conferida');

    const undone = await merges.undo(lead, merge.id);
    expect(undone.undoneAt).not.toBeNull();
    const back = await people.detail(lead, absorbed.id, 'lead');
    expect(back).toMatchObject({ fullName: 'Maria Souza Unificada', birthDate: '1980-02-03',
      phones: [{ number: '73999990001' }, { number: '73999990002' }], emails: [{ address: 'maria.unificada@exemplo.test' }],
      companies: [{ companyId: company.id, role: 'Sócia' }] });
    expect(await people.revealDocuments(lead, absorbed.id, 'lead')).toEqual([{ type: 'rg', number: '998877', issuer: 'SSP/BA' }]);
    expect((await people.processesOf(lead, 'lead', absorbed.id)).processes.map((process) => process.cnj)).toEqual([first.process.cnj]);
    const restored = await people.detail(lead, survivor.id, 'lead');
    expect(restored.documents.map((document) => document.type)).toEqual(['cpf']);
    expect(restored.phones.map((phone) => phone.number)).toEqual(['73999990001']);
    expect(restored.companies).toEqual([]);
    expect((await people.processesOf(lead, 'lead', survivor.id)).processes.map((process) => process.cnj)).toEqual([second.process.cnj]);
    await expect(merges.undo(lead, merge.id)).rejects.toBeInstanceOf(PersonMergeAlreadyUndoneError);
    expect((await merges.list(lead, survivor.id)).map((entry) => entry.id)).toEqual([merge.id]);

    // CPFs diferentes não são a mesma pessoa sem conferência: a unificação é recusada e nada muda.
    const other = await people.create(lead, { fullName: 'Maria Outra Unificada', documents: [{ type: 'cpf', number: '84384384319' }] });
    const refused = await merges.merge(lead, survivor.id, { absorbedId: other.id, reason: 'Teste de documentos diferentes' }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(PersonMergeConflictError);
    expect((refused as PersonMergeConflictError).refusal).toBe('documents');
    await expect(people.detail(lead, other.id)).resolves.toBeTruthy();
  });
});
