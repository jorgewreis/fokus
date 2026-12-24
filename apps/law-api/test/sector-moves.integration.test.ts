import type { LawSession } from '@fokus/auth';
import type { LawSectorMoveAct } from '@fokus/contracts';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ProcessListService, ProcessService } from '../src/processes.js';
import { ExpeditionService } from '../src/expeditions.js';
import { MoveActIsStateError, MoveActMovementRepeatedError, MoveActsInvalidError, MoveActTemplateNotFoundError, MoveSectorNotFoundError, SectorMoveService } from '../src/sector-moves.js';
import { SectorIsEntryError, SectorService } from '../src/sectors.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Sector move integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const space = 'sector-moves-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' },
};
const act = (name: string, sectorId: string | null): LawSectorMoveAct => ({ act: name, enabled: true, sectorId, sectorArchived: false, templateId: null, movements: [], uses: 0 });
const input = ({ act: name, enabled: on, sectorId, templateId, movements }: LawSectorMoveAct) => ({ act: name, enabled: on, sectorId, templateId, movements: movements.map((item) => item.code) });
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('process sector moves in isolated MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  let moves: SectorMoveService;
  let processId: string;
  let ids: { cartorio: string; gabinete: string };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    moves = new SectorMoveService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'sector-moves', 'Moves', 'active')`, ['synthetic-org', 'synthetic-unit', space]);
    const sectors = await new SectorService(pool).list(lead, space);
    ids = { cartorio: sectors.find((sector) => sector.name === 'Cartório')!.id, gabinete: sectors.find((sector) => sector.name === 'Gabinete')!.id };
    const created = await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: cnjFor('9000683'), defendantName: 'Réu sintético de movimentação', confidentialityLevel: 0, legalPriorities: [] });
    processId = created.process.id;
  }, 60_000);
  afterAll(async () => pool?.end());

  it('starts every process in the Cartório and ships the default acts with their sectors', async () => {
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Cartório', since: null, origin: null });
    expect(await moves.listActs(lead.tenant)).toEqual([
      ...['Despacho', 'Sentença', 'Decisão interlocutória', 'Termo de audiência'].map((name) => act(name, ids.cartorio)), act('Conclusão', ids.gabinete),
      act('Decisão', ids.cartorio), ...['Audiência', 'Petição', 'Ofício', 'Interno da unidade'].map((name) => act(name, null)),
    ]);
  });

  it('leaves out the "Conclusos" that migration 088 registered, and refuses it as an act (REI-933)', async () => {
    await pool.execute(`INSERT INTO law_sector_move_acts (organization_id, unit_id, act, position) VALUES ('synthetic-org', 'synthetic-unit', 'Conclusos', 9)`);
    const acts = await moves.listActs(lead.tenant);
    expect(acts.map((item) => item.act)).not.toContain('Conclusos');
    expect(await moves.applyActs(lead.tenant, processId, ['Conclusos para sentença'], 'datajud')).toBe(false);
    await expect(moves.saveActs(lead, [...acts.map(input), { act: 'Conclusos', enabled: true, sectorId: ids.gabinete }])).rejects.toBeInstanceOf(MoveActIsStateError);
    expect(await moves.saveActs(lead, acts.map(input))).toEqual(acts);
  });

  it('moves manually, ignores the same sector and keeps the history', async () => {
    await moves.move(lead, processId, ids.gabinete);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Gabinete', origin: 'manual' });
    await moves.move(lead, processId, ids.gabinete);
    expect(await moves.history(lead.tenant, processId)).toHaveLength(1);
    await expect(moves.move(lead, processId, 'inexistente')).rejects.toBeInstanceOf(MoveSectorNotFoundError);
  });

  it('moves to the sector of the enabled act that a new movement cites, and only then', async () => {
    expect(await moves.applyActs(lead.tenant, processId, ['Juntada de petição'], 'datajud')).toBe(false);
    expect(await moves.applyActs(lead.tenant, processId, ['Expedição de despacho'], 'datajud')).toBe(true);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Cartório', origin: 'datajud', act: 'Despacho' });
    // Já no setor do ato: nada muda.
    expect(await moves.applyActs(lead.tenant, processId, ['Sentença'], 'model')).toBe(false);
    const history = await moves.history(lead.tenant, processId);
    expect(history.map((move) => [move.fromSector, move.toSector, move.origin])).toEqual([['Gabinete', 'Cartório', 'datajud'], ['Cartório', 'Gabinete', 'manual']]);
  });

  it('lets the chief disable an act and refuses repeated names', async () => {
    await moves.move(lead, processId, ids.gabinete);
    const saved = await moves.saveActs(lead, [{ act: 'Despacho', enabled: false }, { act: 'Sentença', enabled: true }]);
    // Sem o destino no pedido (versão anterior da tela), cada ato mantém o que tinha.
    expect(saved).toEqual([{ ...act('Despacho', ids.cartorio), enabled: false }, act('Sentença', ids.cartorio)]);
    expect(await moves.applyActs(lead.tenant, processId, ['Despacho'], 'datajud')).toBe(false);
    await expect(moves.saveActs(lead, [{ act: 'Despacho', enabled: true }, { act: 'despacho', enabled: true }])).rejects.toBeInstanceOf(MoveActsInvalidError);
    await expect(moves.saveActs(lead, [{ act: 'Despacho', enabled: true, sectorId: 'inexistente' }])).rejects.toBeInstanceOf(MoveSectorNotFoundError);
    await moves.saveActs(lead, [{ act: 'Despacho', enabled: true }, { act: 'Sentença', enabled: true }]);
  });

  it('sends the process to any sector of the unit, whatever its name, and stops when that sector is archived (REI-932)', async () => {
    const service = new SectorService(pool);
    const blank = { headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] };
    const custody = await service.create(lead, space, { name: 'Central de Custódia', ...blank });
    await moves.saveActs(lead, [{ act: 'Despacho', enabled: true, sectorId: ids.cartorio }, { act: 'Auto de prisão', enabled: true, sectorId: custody.id }]);
    expect(await moves.applyActs(lead.tenant, processId, ['Auto de prisão em flagrante'], 'model')).toBe(true);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Central de Custódia', origin: 'model', act: 'Auto de prisão' });
    // O nome muda, a regra fica.
    await service.update(lead, space, custody.id, { name: 'Núcleo de Garantias', ...blank });
    await moves.move(lead, processId, ids.gabinete);
    expect(await moves.applyActs(lead.tenant, processId, ['Auto de prisão'], 'datajud')).toBe(true);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Núcleo de Garantias' });
    await moves.move(lead, processId, ids.gabinete);
    await service.archive(lead, space, custody.id);
    expect(await moves.listActs(lead.tenant)).toContainEqual({ ...act('Auto de prisão', null), sectorArchived: true });
    expect(await moves.applyActs(lead.tenant, processId, ['Auto de prisão'], 'datajud')).toBe(false);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Gabinete' });
  });

  it('links an act to a model and to CNJ movements, and the code of the movement decides before its title', async () => {
    const template = await new ExpeditionService(pool).createTemplate(lead, space, { name: 'Expedição de ofício', tasks: [{ title: 'Minutar', dueInDays: 2 }] });
    const list = [{ act: 'Despacho', enabled: true, sectorId: ids.cartorio, templateId: template.id, movements: [11009] },
      { act: 'Conclusão', enabled: true, sectorId: ids.gabinete, templateId: null, movements: [51] }, { act: 'Petição', enabled: true, sectorId: null, movements: [85] }];
    const saved = await moves.saveActs(lead, list);
    expect(saved.map((item) => [item.act, item.templateId, item.movements.map((movement) => movement.code)]))
      .toEqual([['Despacho', template.id, [11009]], ['Conclusão', null, [51]], ['Petição', null, [85]]]);
    // O que não vem no pedido fica como estava.
    expect((await moves.saveActs(lead, list.map(({ act: name }) => ({ act: name, enabled: true }))))).toEqual(saved);
    await expect(moves.saveActs(lead, [list[0]!, { ...list[1]!, movements: [11009] }])).rejects.toBeInstanceOf(MoveActMovementRepeatedError);
    await expect(moves.saveActs(lead, [{ ...list[0]!, templateId: '00000000-0000-4000-8000-000000000000' }])).rejects.toBeInstanceOf(MoveActTemplateNotFoundError);

    await moves.move(lead, processId, ids.cartorio);
    expect(await moves.applyActs(lead.tenant, processId, [{ title: 'Remessa ao gabinete, após despacho', code: 51 }], 'datajud')).toBe(true);
    expect(await moves.current(lead.tenant, processId)).toMatchObject({ name: 'Gabinete', act: 'Conclusão' });
    // Ato sem setor não move, ainda que o título cite outro ato; o andamento seguinte ainda conta.
    const petition = { title: 'Petição após despacho', code: 85 };
    expect(await moves.applyActs(lead.tenant, processId, [petition], 'datajud')).toBe(false);
    expect(await moves.applyActs(lead.tenant, processId, [petition, 'Expedição de despacho'], 'datajud')).toBe(true);

    await new ExpeditionService(pool).archiveOrDeleteTemplate(lead, space, template.id, false);
    expect((await moves.listActs(lead.tenant))[0]).toMatchObject({ act: 'Despacho', templateId: null });
    // O modelo sugerido também pode ser excluído de vez.
    const unused = await new ExpeditionService(pool).createTemplate(lead, space, { name: 'Sem uso', tasks: [{ title: 'Minutar', dueInDays: 2 }] });
    await moves.saveActs(lead, [{ ...list[0]!, templateId: unused.id }, ...list.slice(1)]);
    await new ExpeditionService(pool).archiveOrDeleteTemplate(lead, space, unused.id, true);
    expect((await moves.listActs(lead.tenant))[0]).toMatchObject({ templateId: null });
    await moves.move(lead, processId, ids.cartorio);
    await moves.move(lead, processId, ids.gabinete);
  });

  it('keeps the entry sector by id: it survives a rename, is not archived and can be changed (REI-932)', async () => {
    const service = new SectorService(pool);
    const blank = { headTitle: null, responsibleSubject: null, deputySubject: null, queue: [] };
    const fresh = (await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: cnjFor('9000932'), defendantName: 'Réu sintético do setor inicial', confidentialityLevel: 0, legalPriorities: [] })).process.id;
    await service.update(lead, space, ids.cartorio, { name: 'Secretaria Judicial', ...blank });
    expect(await moves.current(lead.tenant, fresh)).toMatchObject({ id: ids.cartorio, name: 'Secretaria Judicial', since: null });
    await expect(service.archive(lead, space, ids.cartorio)).rejects.toBeInstanceOf(SectorIsEntryError);
    expect((await moves.setEntry(lead, ids.gabinete)).entry.id).toBe(ids.gabinete);
    expect(await moves.current(lead.tenant, fresh)).toMatchObject({ id: ids.gabinete, since: null });
    await expect(moves.setEntry(lead, 'inexistente')).rejects.toBeInstanceOf(MoveSectorNotFoundError);
    await moves.setEntry(lead, ids.cartorio);
    await service.update(lead, space, ids.cartorio, { name: 'Cartório', ...blank });
  });

  it('lists the sector of each process and filters by sector, counting unmoved ones as Cartório', async () => {
    const lists = new ProcessListService(pool);
    const { processes: all } = await lists.list(lead, 'lead', { limit: 100 });
    expect(all.find((item) => item.id === processId)?.sector).toMatchObject({ name: 'Gabinete', origin: 'manual' });
    expect((await lists.list(lead, 'lead', { limit: 100, sector: ids.gabinete })).processes.map((item) => item.id)).toContain(processId);
    expect((await lists.list(lead, 'lead', { limit: 100, sector: ids.cartorio })).processes.map((item) => item.id)).not.toContain(processId);
  });

  it('runs the process summary query on MySQL and counts the same processes as the list (REI-700)', async () => {
    const lists = new ProcessListService(pool);
    const { processes: all } = await lists.list(lead, 'lead', { limit: 100 });
    const summary = await lists.summary(lead, 'lead');
    expect(summary.total).toBe(all.length);
    expect(summary.situations.reduce((sum, item) => sum + item.value, 0)).toBe(summary.total);
  });

  it('walks the pages without repeating or skipping a process, and answers the last one past the end (REI-924)', async () => {
    const lists = new ProcessListService(pool);
    const processes = new ProcessService(pool);
    for (const sequence of ['9000924', '9000925', '9000926', '9000927']) {
      await processes.createOrReuse(lead, 'lead', { cnj: cnjFor(sequence), className: 'Classe sintética das páginas', defendantName: 'Réu sintético das páginas', confidentialityLevel: 0, legalPriorities: [] });
    }
    const only = { className: 'Classe sintética das páginas' };
    const whole = await lists.list(lead, 'lead', { limit: 100, ...only });
    expect(whole).toMatchObject({ total: 4, page: 1, pageSize: 100 });
    const first = await lists.list(lead, 'lead', { limit: 3, page: 1, ...only });
    const second = await lists.list(lead, 'lead', { limit: 3, page: 2, ...only });
    expect([...first.processes, ...second.processes].map((item) => item.id)).toEqual(whole.processes.map((item) => item.id));
    expect(await lists.list(lead, 'lead', { limit: 3, page: 9, ...only })).toEqual(second);
  });
});
