import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { ExpeditionService } from '../src/expeditions.js';
import { DocumentNumberService, DocumentTypeNameTakenError, NumberingStartedError, NumberSectorMissingError, NumberSectorRequiredError } from '../src/document-numbers.js';
import { ProcessService } from '../src/processes.js';
import { WorkListingService } from '../src/work-listing.js';
import { SectorService } from '../src/sectors.js';
import { TaskModelInvalidError, TaskModelService } from '../src/task-models.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Document number integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const space = 'document-numbers-synthetic';
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

integration('document numbers per sector', { timeout: 30_000 }, () => {
  let pool: Pool; let models: TaskModelService; let expeditions: ExpeditionService; let numbers: DocumentNumberService;
  let sectors: { cartorio: string; gabinete: string }; let templateId: string; let typeId: string;
  const server: LawSession = { ...lead, subject: 'server-synthetic' };
  const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric' }).format(new Date()));
  const cnj = syntheticCnj('9700092');
  const base = { points: 3, minimumPriority: 'low' as const, rules: [{ criterion: 'user' as const, assigneeSubject: 'server-synthetic' }] };
  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    models = new TaskModelService(pool); expeditions = new ExpeditionService(pool);
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status)
      VALUES (?, ?, ?, 'document-numbers', 'Document numbers', 'active')`, [tenant.organizationId, tenant.unitId, space]);
    await expeditions.initializeCatalog(lead, space);
    await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj, defendantName: 'Réu sintético da numeração', confidentialityLevel: 0 });
    numbers = new DocumentNumberService(pool);
    const service = new SectorService(pool);
    const found = await service.list(lead, space);
    sectors = { cartorio: found.find((sector) => sector.name === 'Cartório')!.id, gabinete: found.find((sector) => sector.name === 'Gabinete')!.id };
    typeId = (await numbers.types(lead, space))[0]!.id;
    const model = await models.create(lead, space, { ...base, name: 'Expedir ofício', maximumDays: 2, numberTypeId: typeId });
    templateId = (await expeditions.createTemplate(lead, space, { name: 'Ofício', tasks: [{ title: model.name, dueInDays: 2, taskModelId: model.id }, { title: 'Enviar', dueInDays: 1 }] })).id;
  }, 60_000);
  afterAll(async () => pool?.end());
  const create = async () => { const item = await expeditions.createFromTemplate(lead, 'lead', space, { processCnj: cnj, origin: 'Ofício', priority: 'medium', templateId }); return { id: item.id, task: item.tasks[0]!.id }; };
  const conclude = (session: LawSession, role: 'lead' | 'server', task: string, sectorId?: string) => expeditions.transitionTask(session, role, space, task, 'completed', false, sectorId);
  const documentOf = async (id: string) => (await expeditions.get(lead, 'lead', space, id))!.document;
  const board = () => numbers.list(lead, 'lead', space, undefined, undefined);

  it('starts with Ofício, accepts other types, and refuses an unknown one in the task model', async () => {
    expect((await numbers.types(lead, space)).map((type) => type.name)).toEqual(['Ofício']);
    await numbers.createType(lead, space, 'Mandado');
    await expect(numbers.createType(lead, space, 'mandado')).rejects.toBeInstanceOf(DocumentTypeNameTakenError);
    await expect(models.create(lead, space, { ...base, name: 'Tipo inexistente', maximumDays: 1, numberTypeId: '00000000-0000-4000-8000-000000000000' })).rejects.toBeInstanceOf(TaskModelInvalidError);
  });

  it('numbers by the sector of the server, and by the one the lead chooses, each with its own count', async () => {
    const first = await create();
    const listed = await new WorkListingService(pool).listTasks(lead, 'lead', space, {} as never);
    expect(listed.items.find((item) => item.id === first.task)).toMatchObject({ numbers: 'Ofício', document: null });
    // Fora de qualquer setor, o servidor não numera, e a tarefa continua aberta.
    await expect(conclude(server, 'server', first.task)).rejects.toBeInstanceOf(NumberSectorMissingError);
    expect((await expeditions.get(lead, 'lead', space, first.id))!.tasks[0]!.stage).not.toBe('completed');
    await new SectorService(pool).update(lead, space, sectors.cartorio, { name: 'Cartório', headTitle: null, responsibleSubject: null, deputySubject: null, queue: ['server-synthetic'] });

    await numbers.start(lead, space, typeId, sectors.cartorio, 47);
    expect(await numbers.preview(server, 'server', space, first.task)).toEqual({ type: 'Ofício', issued: null, sector: { id: sectors.cartorio, name: 'Cartório' }, choices: null });
    // O setor que o servidor mandar não conta: vale o dele.
    await conclude(server, 'server', first.task, sectors.gabinete);
    expect(await documentOf(first.id)).toMatchObject({ type: 'Ofício', number: `48/${year}` });
    // A tarefa que gerou mostra o número como dela; a seguinte mostra o da expedição.
    const after = await new WorkListingService(pool).listTasks(lead, 'lead', space, {} as never);
    const shown = { type: 'Ofício', number: `48/${year}`, cancelled: false };
    const ofExpedition = after.items.filter((item) => item.expeditionId === first.id);
    expect(ofExpedition).toHaveLength(2);
    expect(ofExpedition.find((item) => item.id === first.task)!.document).toEqual({ ...shown, own: true });
    expect(ofExpedition.find((item) => item.id !== first.task)!.document).toEqual({ ...shown, own: false });
    expect((await expeditions.get(lead, 'lead', space, first.id))!.tasks.map((task) => task.document)).toEqual([shown, null]);
    await expect(numbers.start(lead, space, typeId, sectors.cartorio, 10)).rejects.toBeInstanceOf(NumberingStartedError);

    const second = await create();
    await expect(conclude(lead, 'lead', second.task)).rejects.toBeInstanceOf(NumberSectorRequiredError);
    expect((await numbers.preview(lead, 'lead', space, second.task))!).toMatchObject({ sector: { name: 'Cartório' }, choices: [{ name: 'Cartório' }, { name: 'Gabinete' }] });
    await conclude(lead, 'lead', second.task, sectors.gabinete);
    expect(await documentOf(second.id)).toMatchObject({ number: `1/${year}` });
    expect((await board()).counters.map((item) => [item.sector, item.last, item.editable])).toEqual([['Cartório', 48, false], ['Gabinete', 1, false]]);
  });

  it('numbers many conclusions at once without waiting for a second connection', async () => {
    const other = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    try {
      // Pool novo: o fuso da unidade ainda não está guardado, e cada conclusão o lê dentro da própria transação.
      const fresh = new ExpeditionService(other);
      const items: Array<Awaited<ReturnType<typeof create>>> = [];
      for (let index = 0; index < 24; index += 1) items.push(await create());
      await Promise.all(items.map((item) => fresh.transitionTask(lead, 'lead', space, item.task, 'completed', false, sectors.cartorio)));
      const issued = await Promise.all(items.map(async (item) => Number((await documentOf(item.id))!.number!.split('/')[0])));
      expect(new Set(issued).size).toBe(24);
      expect(Math.max(...issued) - Math.min(...issued)).toBe(23);
    } finally { await other.end(); }
  }, 60_000);

  it('gives consecutive numbers to simultaneous conclusions, and keeps the number of a cancelled expedition', async () => {
    const items = [await create(), await create(), await create()];
    await Promise.all(items.map((item) => conclude(lead, 'lead', item.task, sectors.gabinete)));
    const issued = await Promise.all(items.map(async (item) => (await documentOf(item.id))!.number));
    expect(issued.sort()).toEqual([2, 3, 4].map((number) => `${number}/${year}`));
    await expeditions.cancel(lead, 'lead', space, items[0]!.id, 'Engano', true);
    const next = await create();
    await conclude(lead, 'lead', next.task, sectors.gabinete);
    expect((await documentOf(next.id))!.number).toBe(`5/${year}`);
    const listed = (await board()).numbers;
    expect(listed.filter((item) => item.status === 'cancelled')).toHaveLength(1);
    expect(listed.every((item) => item.cnj === cnj)).toBe(true);
  });
});
