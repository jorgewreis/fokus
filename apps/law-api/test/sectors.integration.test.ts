import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { NotificationService } from '../src/notifications.js';
import { PeopleService, PersonCompanyInvalidError, PersonTaxIdTakenError } from '../src/people.js';
import { ProcessService } from '../src/processes.js';
import { SectorInUseError, SectorInvalidError, SectorNameTakenError, SectorNotFoundError, SectorPersonInAnotherSectorError, SectorPersonNotFoundError, SectorService } from '../src/sectors.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Sector integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const space = 'sectors-synthetic';
const sessionFor = (subject: string): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
});

integration('sectors in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let sectors: SectorService;
  const lead = sessionFor('lead-synthetic');
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    sectors = new SectorService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'sectors', 'Sectors', 'active')`, ['synthetic-org', 'synthetic-unit', space]);
  }, 60_000);
  afterAll(async () => pool?.end());

  it('starts every space with Cartório and Gabinete, once', async () => {
    const fresh = 'sectors-defaults-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'sector-defaults', 'Defaults', 'active')`, ['synthetic-org', 'synthetic-unit', fresh]);
    const first = await sectors.list(lead, fresh);
    expect(first.map((sector) => [sector.name, sector.headTitle])).toEqual([['Cartório', 'Diretor de Secretaria'], ['Gabinete', 'Magistrado']]);
    expect(first.every((sector) => sector.health === 'no_responsible')).toBe(true);
    await sectors.archive(lead, fresh, first[1]!.id);
    expect((await sectors.list(lead, fresh)).map((sector) => [sector.name, sector.status])).toEqual([['Cartório', 'active'], ['Gabinete', 'archived']]);
  });

  it('keeps responsible, deputy and the ordered queue, and flags a sector nobody serves', async () => {
    const seeded = await sectors.list(lead, space);
    expect(seeded.map((sector) => sector.name)).toEqual(['Cartório', 'Gabinete']);
    const complete = await sectors.update(lead, space, seeded[0]!.id, { name: 'Cartório', headTitle: 'Diretor de Secretaria', responsibleSubject: 'lead-synthetic', deputySubject: 'server-synthetic',
      queue: ['server-synthetic', 'lead-synthetic'] });
    expect(complete).toMatchObject({ name: 'Cartório', status: 'active', health: 'complete', inUse: 0 });
    expect(complete.queue.map((member) => member.subject)).toEqual(['server-synthetic', 'lead-synthetic']);

    const alone = await sectors.update(lead, space, seeded[1]!.id, { name: 'Gabinete', headTitle: 'Magistrado', responsibleSubject: 'lead-synthetic', deputySubject: null, queue: [] });
    expect(alone.health).toBe('no_deputy');
    const empty = await sectors.create(lead, space, { name: 'Secretaria', headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] });
    expect(empty.health).toBe('no_responsible');

    const changed = await sectors.update(lead, space, complete.id, { name: 'Cartório', headTitle: 'Diretor de Secretaria', responsibleSubject: 'lead-synthetic', deputySubject: 'server-synthetic',
      queue: ['lead-synthetic'] });
    expect(changed.queue.map((member) => member.subject)).toEqual(['lead-synthetic']);
    const audit = await pool.execute<RowDataPacket[]>(`SELECT action_code FROM law_audit_events WHERE resource_type = 'sector' AND resource_id = ? ORDER BY occurred_at, action_code`, [complete.id]);
    expect(audit[0].map((row) => row.action_code)).toEqual(['work.sector.updated', 'work.sector.updated']);
  });

  it('lets a servidor serve one sector only, while the lead may serve several (REI-702)', async () => {
    const fresh = 'sectors-one-each-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'sector-one-each', 'One each', 'active')`, ['synthetic-org', 'synthetic-unit', fresh]);
    // server-synthetic já é suplente do Cartório do outro espaço: em qualquer lugar da unidade, só um setor.
    await expect(sectors.create(lead, fresh, { name: 'Secretaria', headTitle: null, responsibleSubject: null, deputySubject: 'server-synthetic', queue: [] }))
      .rejects.toBeInstanceOf(SectorPersonInAnotherSectorError);
    await expect(sectors.create(lead, fresh, { name: 'Secretaria', headTitle: null, responsibleSubject: null, deputySubject: null, queue: ['server-synthetic'] }))
      .rejects.toMatchObject({ subject: 'server-synthetic', sector: 'Cartório' });
    // A chefia responde por mais de um setor.
    const created = await sectors.create(lead, fresh, { name: 'Secretaria', headTitle: null, responsibleSubject: 'lead-synthetic', deputySubject: null, queue: ['lead-synthetic'] });
    expect(created.responsible?.subject).toBe('lead-synthetic');
    // Quem está no mesmo setor pode ser salvo de novo sem conflito consigo mesmo.
    await expect(sectors.update(lead, space, (await sectors.list(lead, space))[0]!.id, { name: 'Cartório', headTitle: 'Diretor de Secretaria',
      responsibleSubject: 'lead-synthetic', deputySubject: 'server-synthetic', queue: ['lead-synthetic', 'server-synthetic'] })).resolves.toMatchObject({ name: 'Cartório' });
  });

  it('registers the full person, keeps documents sealed, refuses a repeated CPF and summarizes the registry (REI-701)', async () => {
    const people = new PeopleService(pool, 'synthetic-person-secret-with-at-least-32-bytes');
    const before = await people.summary(lead);
    const ana = await people.create(lead, {
      fullName: 'Pessoa Rei701 Ana', birthDate: '1990-05-17', birthplace: 'Salvador/BA',
      documents: [{ type: 'cpf', number: '52998224725' }, { type: 'rg', number: '1234567', issuer: 'SSP/BA' }],
      addresses: [{ street: 'Rua Sintética', number: '10', city: 'Ilhéus', state: 'BA', postalCode: '45650000' }],
      phones: [{ number: '73999990000', label: 'Celular' }], emails: [{ address: 'ana@exemplo.test' }],
    });
    expect(ana).toMatchObject({ birthDate: '1990-05-17', birthplace: 'Salvador/BA', phones: [{ number: '73999990000', label: 'Celular' }] });
    // Desde a REI-842 a ficha devolve o documento mascarado; o número inteiro só sai pela revelação auditada.
    expect(ana.documents.map((document) => document.number)).toEqual(['***.***.*47-25', '***67']);
    expect((await people.revealDocuments(lead, ana.id, 'lead')).map((document) => document.number)).toEqual(['52998224725', '1234567']);
    const [stored] = await pool.execute<RowDataPacket[]>(
      `SELECT number_ciphertext AS sealed, tax_id_hmac AS hmac FROM law_person_documents WHERE person_id = ? ORDER BY position`, [ana.id]);
    expect(Buffer.from(stored[0]!.sealed as Buffer).toString('latin1')).not.toContain('52998224725');
    expect(stored[1]!.hmac).toBeNull();
    const [kinds] = await pool.execute<RowDataPacket[]>(`SELECT person_kind AS kind FROM law_people WHERE person_id = ?`, [ana.id]);
    expect(kinds[0]!.kind).toBeNull();

    await expect(people.create(lead, { fullName: 'Pessoa Rei701 Repetida', documents: [{ type: 'cpf', number: '52998224725' }] }))
      .rejects.toBeInstanceOf(PersonTaxIdTakenError);
    expect((await people.update(lead, ana.id, { documents: [{ type: 'cpf', number: '52998224725' }] })).documents).toHaveLength(1);
    await people.create(lead, { fullName: 'Pessoa Rei701 Bruno' });
    await people.create(lead, { fullName: 'Pessoa Rei701 100% Caio' });
    expect((await people.list(lead, { query: 'rei701' })).map((person) => person.fullName))
      .toEqual(['Pessoa Rei701 100% Caio', 'Pessoa Rei701 Ana', 'Pessoa Rei701 Bruno']);
    expect(await people.list(lead, { query: 'Rei701_' })).toEqual([]);
    const company = await people.create(lead, {
      nature: 'legal', fullName: 'Empresa Rei701 Ltda', tradeName: 'Rei701', birthDate: '2001-03-01',
      documents: [{ type: 'cnpj', number: '11222333000181' }],
    });
    await expect(people.create(lead, { nature: 'legal', fullName: 'Empresa Rei701 Repetida', documents: [{ type: 'cnpj', number: '11222333000181' }] }))
      .rejects.toBeInstanceOf(PersonTaxIdTakenError);
    const linked = await people.update(lead, ana.id, { companies: [{ companyId: company.id, role: 'Sócia' }] });
    expect(Date.parse(linked.updatedAt)).toBeGreaterThan(Date.parse(ana.updatedAt));
    expect(linked.companies).toEqual([{ companyId: company.id, companyName: 'Empresa Rei701 Ltda', role: 'Sócia' }]);
    expect((await people.detail(lead, company.id)).members).toEqual([{ personId: ana.id, fullName: 'Pessoa Rei701 Ana', role: 'Sócia' }]);
    await expect(people.update(lead, ana.id, { companies: [{ companyId: ana.id }] })).rejects.toBeInstanceOf(PersonCompanyInvalidError);
    expect((await people.list(lead, { query: 'rei701', nature: 'legal' })).map((person) => person.fullName)).toEqual(['Empresa Rei701 Ltda']);
    const after = await people.summary(lead);
    expect(after.total - before.total).toBe(4);
    expect(after.natural - before.natural).toBe(3);
    expect(after.legal - before.legal).toBe(1);
    expect(after.recent - before.recent).toBe(4);
  });

  it('refuses invalid people, repeated names and the same person twice', async () => {
    await expect(sectors.create(lead, space, { name: 'Outro', headTitle: null, responsibleSubject: 'ninguém', deputySubject: null, queue: [] })).rejects.toBeInstanceOf(SectorPersonNotFoundError);
    await expect(sectors.create(lead, space, { name: 'Cartório', headTitle: 'Diretor de Secretaria', responsibleSubject: null, deputySubject: null, queue: [] })).rejects.toBeInstanceOf(SectorNameTakenError);
    await expect(sectors.create(lead, space, { name: 'Dupla', headTitle: null, responsibleSubject: 'lead-synthetic', deputySubject: 'lead-synthetic', queue: [] })).rejects.toBeInstanceOf(SectorInvalidError);
  });

  it('never deletes: archives, and a sector used by an expedition keeps its name', async () => {
    const processes = new ProcessService(pool);
    const expeditions = new ExpeditionService(pool);
    await expeditions.initializeCatalog(lead, space);
    const sequence = '9000777';
    const cnj = `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
    await processes.createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético de setores', confidentialityLevel: 0, legalPriorities: [] });
    await expeditions.create(lead, 'lead', space, {
      processCnj: cnj, origin: 'Audiência', priority: 'medium', determinationTitle: 'Intimação',
      tasks: [{ title: 'Intimar', assigneeSubject: 'server-synthetic', dueAt: '2099-01-10T12:00:00.000Z' }],
    }, undefined, { type: 'Intimação', fulfillmentSector: 'Secretaria', originSector: 'Cartório' });
    const list = await sectors.list(lead, space);
    const used = list.find((sector) => sector.name === 'Secretaria')!;
    expect(used.inUse).toBe(1);
    await expect(sectors.update(lead, space, used.id, { name: 'Secretaria Geral', headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] }))
      .rejects.toBeInstanceOf(SectorInUseError);

    await sectors.archive(lead, space, used.id);
    expect((await sectors.list(lead, space)).find((sector) => sector.id === used.id)?.status).toBe('archived');
    await expect(sectors.archive(lead, space, used.id)).rejects.toBeInstanceOf(SectorNotFoundError);
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_sectors WHERE sector_id = ?`, [used.id]);
    expect(Number(rows[0]!.total)).toBe(1);
  });

  it('tells the chief, the same day, about an active sector nobody serves (REI-684)', async () => {
    const fresh = 'sectors-notice-synthetic';
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'sector-notice', 'Notice', 'active')`, ['synthetic-org', 'synthetic-unit', fresh]);
    const notices = new NotificationService(pool);
    const seeded = await sectors.list(lead, fresh);
    const unattended = async (canConfirm: boolean) => (await notices.list(lead, 'lead', fresh, canConfirm)).items.filter((item) => item.type === 'sector_unattended');
    expect((await unattended(true)).map((item) => [item.title, item.sector?.headTitle]).sort()).toEqual([['Cartório', 'Diretor de Secretaria'], ['Gabinete', 'Magistrado']]);
    expect(await unattended(false)).toHaveLength(0);
    await sectors.update(lead, fresh, seeded.find((sector) => sector.name === 'Gabinete')!.id, { name: 'Gabinete', headTitle: 'Magistrado',
      responsibleSubject: 'lead-synthetic', deputySubject: null, queue: [] });
    expect((await unattended(true)).map((item) => item.title)).toEqual(['Cartório']);
    // A pessoa indicada deixa de constar: a nova lacuna é um aviso novo, mesmo que o anterior tenha sido lido.
    const first = (await unattended(true))[0]!;
    await notices.markRead(lead, 'lead', fresh, true, [first.key]);
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'suspended' WHERE organization_id = ? AND unit_id = ? AND subject = ?`, ['synthetic-org', 'synthetic-unit', 'lead-synthetic']);
    const again = (await unattended(true)).filter((item) => item.title === 'Gabinete');
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'active' WHERE organization_id = ? AND unit_id = ? AND subject = ?`, ['synthetic-org', 'synthetic-unit', 'lead-synthetic']);
    expect(again).toHaveLength(1);
    expect(again[0]!.read).toBe(false);
    await sectors.archive(lead, fresh, seeded.find((sector) => sector.name === 'Cartório')!.id);
    expect(await unattended(true)).toHaveLength(0);
  });
});
