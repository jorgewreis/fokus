import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { parseInitialLoadInput, type InitialLoadEntity, type InitialLoadInput, type InitialLoadReport } from '../src/initial-load-input.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Initial load integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;

const issuer = 'https://cloud.synthetic.test';
const organizationId = 'initial-load-org';
const unitId = 'initial-load-unit';
const appDir = fileURLToPath(new URL('..', import.meta.url));
const exampleText = await readFile(new URL('../scripts/initial-load.example.json', import.meta.url), 'utf8');
const cnjFor = (sequence: string) => `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

/** O exemplo versionado, apontado para a unidade do teste, com registros ruins de propósito para o relatório de pulados. */
function syntheticInput(): InitialLoadInput {
  const input = parseInitialLoadInput(JSON.parse(exampleText.replaceAll('https://dev.fokuscloud.com.br', issuer)
    .replaceAll('"tjba"', `"${organizationId}"`).replaceAll('1vcrime-ilheus', unitId)));
  const space = input.spaces[0]!.spaceId;
  input.members.push(
    { subject: 'USRsintetico0099', profiles: ['perfil-inexistente'] }, // members[6]: unknown_profile
    { subject: 'USR 0098', profiles: ['server'] }, // members[7]: invalid_subject
  );
  input.sectors.push(
    { spaceId: space, name: 'Distribuição', responsible: 'USRdesconhecido', deputy: null }, // sectors[2]: unknown_user
    { spaceId: space, name: 'Secretaria', responsible: null, deputy: null, queue: ['USRsintetico0004'] }, // sectors[3]: servidor já no Cartório
    { spaceId: 'espaco-inexistente', name: 'Arquivo', responsible: null, deputy: null }, // sectors[4]: unknown_space
  );
  input.taskModels.push({ spaceId: space, name: 'Modelo de pessoa desconhecida', points: 1, minimumPriority: 'low', maximumDays: 2,
    rules: [{ criterion: 'user', assigneeSubject: 'USRdesconhecido' }] }); // taskModels[3]: unknown_user
  input.processes.push(
    { cnj: '9069301-00.2026.8.05.0001', confidentialityLevel: 0 }, // processes[6]: invalid_cnj
    { ...input.processes[0]! }, // processes[7]: duplicate
    { cnj: cnjFor('9069307'), confidentialityLevel: 2 }, // processes[8]: sigilo, sem fila
  );
  return input;
}

const personalValues = (input: InitialLoadInput): string[] => [
  ...input.members.flatMap((member) => [member.subject, member.displayName ?? '']),
  ...input.processes.flatMap((process) => [process.cnj, process.cnj.replace(/\D/g, ''), process.defendantName ?? '']),
].filter((value) => value.length >= 4);

/** Pessoa da Vara (chefia e administração no arquivo) usada para simular o que é feito pela tela depois da carga. */
const director: LawSession = { issuer, subject: 'USRsintetico0002', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: { organizationId, unitId } };

const outcomes = (report: InitialLoadReport, entity: InitialLoadEntity) => {
  const { created, kept, updated, skipped } = report.counts[entity];
  return { created, kept, updated, skipped };
};

integration('initial load in isolated MySQL (REI-693)', { timeout: 180_000 }, () => {
  let pool: Pool;
  let run: typeof import('../src/initial-load.js').runInitialLoad;
  let unitError: typeof import('../src/initial-load.js').InitialLoadUnitError;
  let workDir: string;

  /** Soma de verificação de todas as tabelas: qualquer linha gravada, alterada ou apagada muda o resultado. */
  const snapshot = async (): Promise<string> => {
    const [tables] = await pool.query<RowDataPacket[]>(`SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name`);
    const [sums] = await pool.query<RowDataPacket[]>(`CHECKSUM TABLE ${tables.map((table) => `\`${String(table.name)}\``).join(', ')}`);
    return JSON.stringify(sums.map((row) => [row.Table, row.Checksum]));
  };

  beforeAll(async () => {
    // Importado só aqui: o executor fala com o MySQL e é coberto por esta suíte, não pela cobertura dos testes unitários.
    ({ runInitialLoad: run, InitialLoadUnitError: unitError } = await import('../src/initial-load.js'));
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    await pool.execute(`INSERT INTO law_organizations (organization_id, display_name) VALUES (?, 'Organização sintética da carga')`, [organizationId]);
    await pool.execute(`INSERT INTO law_units (organization_id, unit_id, display_name) VALUES (?, ?, 'Vara sintética da carga')`, [organizationId, unitId]);
    await pool.execute("INSERT INTO law_unit_competences (organization_id, unit_id, competence_code) VALUES (?, ?, 'criminal')", [organizationId, unitId]);
    await pool.execute(`INSERT INTO law_module_entitlements (organization_id, module_code, status) VALUES (?, 'fokus_law', 'active')`, [organizationId]);
    workDir = await mkdtemp(join(tmpdir(), 'rei693-'));
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    if (workDir) await rm(workDir, { recursive: true, force: true });
  });

  it('refuses a unit that does not exist and writes nothing', async () => {
    const before = await snapshot();
    await expect(run(pool, { ...syntheticInput(), unitId: 'unidade-inexistente' }, { dryRun: false, sampleSize: 5 })).rejects.toBeInstanceOf(unitError);
    // Prioridade criminal em unidade sem a competência: para antes de gravar qualquer coisa.
    const status = (value: string) => pool.execute('UPDATE law_unit_competences SET status = ? WHERE organization_id = ?', [value, organizationId]);
    await status('removed');
    await expect(run(pool, syntheticInput(), { dryRun: false, sampleSize: 5 })).rejects.toThrow('Importe a competência');
    await status('active');
    expect(await snapshot()).toBe(before);
  });

  it('rehearses with --dry-run: counts what would change and writes nothing', async () => {
    const before = await snapshot();
    const report = await run(pool, syntheticInput(), { dryRun: true, sampleSize: 5 });
    expect(await snapshot()).toBe(before);
    expect(report).toMatchObject({ mode: 'dry-run', systemPrincipal: 'not_written', verification: null });
    expect(outcomes(report, 'members')).toEqual({ created: 6, kept: 0, updated: 0, skipped: 2 });
    expect(outcomes(report, 'sectors')).toEqual({ created: 2, kept: 0, updated: 0, skipped: 3 });
    expect(outcomes(report, 'processes')).toEqual({ created: 7, kept: 0, updated: 0, skipped: 2 });
    expect(outcomes(report, 'consultations')).toEqual({ created: 4, kept: 0, updated: 0, skipped: 5 });
    expect(outcomes(report, 'processSectors')).toEqual({ created: 2, kept: 1, updated: 0, skipped: 0 });
  });

  it('loads every entity, reports what was skipped, and verifies counts and a sample through the services', async () => {
    const input = syntheticInput();
    const report = await run(pool, input, { dryRun: false, sampleSize: 100 });
    expect(report.mode).toBe('apply');
    expect(report.systemPrincipal).toBe('created');
    expect(outcomes(report, 'members')).toEqual({ created: 6, kept: 0, updated: 0, skipped: 2 });
    expect(outcomes(report, 'spaces')).toEqual({ created: 1, kept: 0, updated: 0, skipped: 0 });
    expect(outcomes(report, 'taskCatalogs')).toEqual({ created: 1, kept: 0, updated: 0, skipped: 0 });
    expect(outcomes(report, 'sectors')).toEqual({ created: 2, kept: 0, updated: 0, skipped: 3 });
    expect(outcomes(report, 'taskModels')).toEqual({ created: 3, kept: 0, updated: 0, skipped: 1 });
    expect(outcomes(report, 'expeditionTemplates')).toEqual({ created: 2, kept: 0, updated: 0, skipped: 0 });
    expect(outcomes(report, 'processes')).toEqual({ created: 7, kept: 0, updated: 0, skipped: 2 });
    expect(outcomes(report, 'processSectors')).toEqual({ created: 2, kept: 1, updated: 0, skipped: 0 });
    expect(outcomes(report, 'consultations')).toEqual({ created: 4, kept: 0, updated: 0, skipped: 5 });
    for (const count of Object.values(report.counts)) expect(count.created + count.kept + count.updated + count.skipped).toBe(count.input);

    expect(report.skipped.map((item) => `${item.ref}:${item.entity}:${item.reason}`)).toEqual([
      'members[6]:members:unknown_profile', 'members[7]:members:invalid_subject',
      'processes[4]:consultations:confidential_not_queued', 'processes[5]:consultations:confidential_not_queued',
      'processes[6]:processes:invalid_cnj', 'processes[6]:consultations:parent_not_loaded',
      'processes[7]:processes:duplicate', 'processes[7]:consultations:parent_not_loaded',
      'processes[8]:consultations:confidential_not_queued',
      'sectors[2]:sectors:unknown_user', 'sectors[3]:sectors:person_in_another_sector', 'sectors[4]:sectors:unknown_space',
      'taskModels[3]:taskModels:unknown_user',
    ]);

    // Verificação: contagem pelo banco igual ao carregado e amostra (aqui, todos) relida pelos serviços sem diferença.
    expect(report.verification?.ok).toBe(true);
    expect(report.verification?.counts.every((count) => count.expected === count.found)).toBe(true);
    expect(report.verification?.counts.find((count) => count.entity === 'processes')).toMatchObject({ expected: 7, found: 7 });
    expect(report.verification?.sample).toHaveLength(6 + 1 + 1 + 2 + 3 + 2 + 7 + 3 + 4);
    expect(report.verification?.sample.every((item) => item.ok)).toBe(true);

    // Sigilo > 0: cadastrado, mas nunca na fila do DataJud (mesma regra de CourtConsultationService.request).
    const [queue] = await pool.execute<RowDataPacket[]>(`SELECT p.confidentiality_level AS level, c.status, c.requested_by_subject AS subject
      FROM law_court_consultations AS c JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
      WHERE c.organization_id = ? AND c.unit_id = ?`, [organizationId, unitId]);
    expect(queue).toHaveLength(4);
    expect(queue.every((row) => row.level === 0 && row.status === 'pending' && row.subject === 'system/initial-load')).toBe(true);
    const [restricted] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_processes WHERE organization_id = ? AND unit_id = ? AND confidentiality_level > 0`,
      [organizationId, unitId]);
    expect(Number(restricted[0]!.total)).toBe(3);
    // Grau 2 a 5 cadastrado como administrador: a inclusão automática do criador tem prazo (REI-533), não fica aberta.
    const [inclusions] = await pool.execute<RowDataPacket[]>(`SELECT valid_until AS validUntil FROM law_process_inclusions
      WHERE organization_id = ? AND unit_id = ? AND included_subject = 'system/initial-load'`, [organizationId, unitId]);
    expect(inclusions).toHaveLength(2);
    for (const row of inclusions) expect(new Date(row.validUntil as Date).getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);

    // A auditoria aponta o ator técnico, que fica suspenso, sem papel e fora da lista de membros.
    const [actors] = await pool.execute<RowDataPacket[]>(`SELECT DISTINCT actor_subject AS subject FROM law_audit_events WHERE organization_id = ? AND unit_id = ?`,
      [organizationId, unitId]);
    expect(actors.map((row) => row.subject)).toEqual(['system/initial-load']);
    const [runs] = await pool.execute<RowDataPacket[]>(`SELECT resource_id AS id FROM law_audit_events WHERE organization_id = ? AND unit_id = ? AND action_code = 'unit.initial_load.applied'`,
      [organizationId, unitId]);
    expect(runs.map((row) => row.id)).toEqual([report.inputSha256]);
    const [system] = await pool.execute<RowDataPacket[]>(`SELECT a.status, (SELECT COUNT(*) FROM law_user_unit_roles AS r WHERE r.issuer = a.issuer AND r.subject = a.subject
      AND r.organization_id = a.organization_id AND r.unit_id = a.unit_id) AS roles FROM law_user_unit_assignments AS a
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.subject = 'system/initial-load'`, [organizationId, unitId]);
    expect(system).toEqual([expect.objectContaining({ status: 'suspended', roles: 0 })]);
    const { AuthorizationService } = await import('../src/authorization.js');
    const members = await new AuthorizationService(pool, 'synthetic-secret').listUnitMembers(director);
    expect(members.map((member) => member.subject).sort()).toEqual(input.members.slice(0, 6).map((member) => member.subject).sort());

    // O relatório só leva contagens e posições: nenhum subject, nome ou número de processo.
    const text = JSON.stringify(report);
    for (const value of personalValues(input)) expect(text).not.toContain(value);
  });

  it('changes nothing when the same file runs again', async () => {
    const before = await snapshot();
    const report = await run(pool, syntheticInput(), { dryRun: false, sampleSize: 100 });
    expect(await snapshot()).toBe(before);
    expect(report.systemPrincipal).toBe('kept');
    for (const [entity, count] of Object.entries(report.counts)) {
      expect({ entity, created: count.created, updated: count.updated }).toEqual({ entity, created: 0, updated: 0 });
    }
    expect(outcomes(report, 'processes')).toEqual({ created: 0, kept: 7, updated: 0, skipped: 2 });
    expect(outcomes(report, 'consultations')).toEqual({ created: 0, kept: 4, updated: 0, skipped: 5 });
    expect(report.verification?.ok).toBe(true);
    const dry = await run(pool, syntheticInput(), { dryRun: true, sampleSize: 5 });
    expect(await snapshot()).toBe(before);
    expect(Object.values(dry.counts).every((count) => count.created === 0 && count.updated === 0)).toBe(true);
  });

  it('seeds once: what the screen changed after the load, or what the file changes later, is kept', async () => {
    const [{ SectorService }, { SectorMoveService }, { TaskModelService }] = await Promise.all([
      import('../src/sectors.js'), import('../src/sector-moves.js'), import('../src/task-models.js')]);
    const space = syntheticInput().spaces[0]!.spaceId;
    const processId = async (cnj: string) => {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT process_id AS id FROM law_processes WHERE organization_id = ? AND unit_id = ? AND cnj_digits = ?`,
        [organizationId, unitId, cnj.replace(/\D/g, '')]);
      return String(rows[0]!.id);
    };
    const versions = async () => {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM law_task_model_versions WHERE organization_id = ? AND unit_id = ?`, [organizationId, unitId]);
      return Number(rows[0]!.total);
    };

    // Pela tela, depois da carga: o processo do Gabinete volta ao Cartório, a fila do Cartório muda de ordem e um modelo ganha versão nova.
    const moves = new SectorMoveService(pool);
    const sectorsService = new SectorService(pool);
    const resolved = (await moves.resolve(director.tenant))!;
    const moved = await processId(syntheticInput().processes[1]!.cnj);
    await moves.move(director, moved, resolved.entry.id);
    const cartorio = (await sectorsService.list(director, space)).find((row) => row.name === 'Cartório')!;
    await sectorsService.update(director, space, cartorio.id, { name: 'Cartório', headTitle: cartorio.headTitle, responsibleSubject: 'USRsintetico0002',
      deputySubject: 'USRsintetico0003', queue: ['USRsintetico0004', 'USRsintetico0003'] });
    const models = new TaskModelService(pool);
    const edited = (await models.list(director, space)).find((row) => row.name === syntheticInput().taskModels[1]!.name)!;
    const editedTerms = edited.versions.find((entry) => entry.number === edited.currentVersion)!;
    await models.publishVersion(director, space, edited.id, { name: edited.name, points: editedTerms.points === 5 ? 4 : 5, minimumPriority: editedTerms.minimumPriority,
      maximumDays: editedTerms.maximumDays, overdueDaysPerLevel: editedTerms.overdueDaysPerLevel, rules: editedTerms.rules });

    // O arquivo também muda: outro prazo num modelo e outra fila no Gabinete.
    const changed = syntheticInput();
    changed.taskModels[0] = { ...changed.taskModels[0]!, maximumDays: changed.taskModels[0]!.maximumDays + 3 };
    changed.sectors[1] = { ...changed.sectors[1]!, queue: ['USRsintetico0006', 'USRsintetico0005'] };
    const versionsBefore = await versions();
    const before = await snapshot();
    for (const input of [syntheticInput(), changed]) {
      const report = await run(pool, input, { dryRun: false, sampleSize: 100 });
      expect(await snapshot()).toBe(before);
      for (const [entity, count] of Object.entries(report.counts)) {
        expect({ entity, created: count.created, updated: count.updated }).toEqual({ entity, created: 0, updated: 0 });
      }
      expect(outcomes(report, 'processSectors')).toEqual({ created: 0, kept: 3, updated: 0, skipped: 0 });
      expect(report.verification?.ok).toBe(true);
      const codes = report.warnings.map((line) => line.split(' - ')[0]);
      expect(codes).toEqual(expect.arrayContaining(['sectors[0]: sector_differs_kept', 'taskModels[1]: task_model_differs_kept',
        'processes[1]: process_sector_differs_kept']));
      if (input === changed) expect(codes).toEqual(expect.arrayContaining(['sectors[1]: sector_differs_kept', 'taskModels[0]: task_model_differs_kept']));
    }
    expect(await versions()).toBe(versionsBefore);
    expect((await moves.current(director.tenant, moved))?.id).toBe(resolved.entry.id);
    const queue = (await sectorsService.list(director, space)).find((row) => row.name === 'Cartório')!.queue.map((person) => person.subject);
    expect(queue).toEqual(['USRsintetico0004', 'USRsintetico0003']);
  });

  it('never queues a process whose stored level or file level is confidential', async () => {
    const { ProcessService } = await import('../src/processes.js');
    const cnj = cnjFor('9069308');
    // Cadastrado pela tela sem sigilo; a planilha diz grau 3.
    await new ProcessService(pool).createOrReuse(director, 'lead', { cnj, confidentialityLevel: 0 });
    const input = syntheticInput();
    input.processes.push({ cnj, confidentialityLevel: 3 }); // processes[9]
    const report = await run(pool, input, { dryRun: false, sampleSize: 100 });
    expect(report.skipped).toContainEqual({ entity: 'consultations', ref: 'processes[9]', reason: 'confidential_not_queued' });
    expect(report.warnings.map((line) => line.split(' - ')[0])).toContain('processes[9]: confidentiality_differs_kept');
    expect(outcomes(report, 'processes')).toMatchObject({ created: 0, updated: 0 });
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT p.confidentiality_level AS level, COUNT(c.process_id) AS queued FROM law_processes AS p
      LEFT JOIN law_court_consultations AS c ON c.organization_id = p.organization_id AND c.unit_id = p.unit_id AND c.process_id = p.process_id
      WHERE p.organization_id = ? AND p.unit_id = ? AND p.cnj_digits = ? GROUP BY p.confidentiality_level`, [organizationId, unitId, cnj.replace(/\D/g, '')]);
    expect(rows).toEqual([expect.objectContaining({ level: 0, queued: 0 })]);
  });

  it('skips a suspended member by default and reactivates only with reactivateSuspended', async () => {
    const status = async () => {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT status FROM law_user_unit_assignments WHERE organization_id = ? AND unit_id = ? AND subject = 'USRsintetico0006'`,
        [organizationId, unitId]);
      return rows[0]!.status as string;
    };
    await pool.execute(`UPDATE law_user_unit_assignments SET status = 'suspended' WHERE organization_id = ? AND unit_id = ? AND subject = 'USRsintetico0006'`,
      [organizationId, unitId]);
    const before = await snapshot();
    const skipped = await run(pool, syntheticInput(), { dryRun: false, sampleSize: 0 });
    expect(await snapshot()).toBe(before);
    expect(skipped.skipped).toContainEqual({ entity: 'members', ref: 'members[5]', reason: 'member_suspended' });
    expect(await status()).toBe('suspended');

    const reactivated = await run(pool, syntheticInput(), { dryRun: false, sampleSize: 100, reactivateSuspended: true });
    expect(outcomes(reactivated, 'members')).toEqual({ created: 0, kept: 5, updated: 1, skipped: 2 });
    expect(await status()).toBe('active');
    expect(reactivated.verification?.ok).toBe(true);
  });

  it('keeps the profiles a person already has: the file never changes them, not even the administration', async () => {
    const profilesOf = async (subject: string) => {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT profile_key AS code FROM law_user_unit_role_profiles WHERE organization_id = ? AND unit_id = ?
        AND subject = ? ORDER BY profile_key`, [organizationId, unitId, subject]);
      return rows.map((row) => row.code as string);
    };
    const differs = (report: InitialLoadReport) => report.warnings.map((line) => line.split(' - ')[0]).filter((code) => code?.endsWith('profiles_differ_kept'));
    // Pela tela, depois da carga: a chefia dá a administração a USRsintetico0005, que no arquivo é só servidora.
    const { AuthorizationService } = await import('../src/authorization.js');
    await new AuthorizationService(pool, 'synthetic-secret').setMemberProfiles(director, 'USRsintetico0005', ['server', 'administrator']);
    // O arquivo também muda: tira a administração do diretor, o que antes deixaria a unidade com um administrador só.
    const changed = syntheticInput();
    changed.members[1] = { ...changed.members[1]!, profiles: ['lead'] };
    const before = await snapshot();
    for (const [input, warned] of [[syntheticInput(), ['members[4]']], [changed, ['members[1]', 'members[4]']]] as const) {
      for (const dryRun of [true, false]) {
        const report = await run(pool, input, { dryRun, sampleSize: 100 });
        expect(await snapshot()).toBe(before);
        expect(outcomes(report, 'members')).toEqual({ created: 0, kept: 6, updated: 0, skipped: 2 });
        expect(differs(report)).toEqual(warned.map((ref) => `${ref}: profiles_differ_kept`));
        if (!dryRun) expect(report.verification?.ok).toBe(true);
      }
    }
    expect(await profilesOf('USRsintetico0005')).toEqual(['administrator', 'server']);
    expect(await profilesOf('USRsintetico0002')).toEqual(['administrator', 'lead']);

    // Quem está lotado mas ainda não tem perfil na unidade recebe o do arquivo.
    for (const table of ['law_user_unit_role_profiles', 'law_user_unit_roles']) {
      await pool.execute(`DELETE FROM ${table} WHERE organization_id = ? AND unit_id = ? AND subject = 'USRsintetico0006'`, [organizationId, unitId]);
    }
    const filled = await run(pool, syntheticInput(), { dryRun: false, sampleSize: 100 });
    expect(outcomes(filled, 'members')).toEqual({ created: 0, kept: 5, updated: 1, skipped: 2 });
    expect(differs(filled)).toEqual(['members[4]: profiles_differ_kept']);
    expect(await profilesOf('USRsintetico0006')).toEqual(['server']);
    expect(filled.verification?.ok).toBe(true);

    // Lotação antiga, só com o papel principal de administrador e sem linhas de perfil: vale como administradora, e o
    // arquivo (que diz servidor) não tira a administração; a carga só grava a linha de perfil que faltava.
    await pool.execute(`DELETE FROM law_user_unit_role_profiles WHERE organization_id = ? AND unit_id = ? AND subject = 'USRsintetico0006'`, [organizationId, unitId]);
    await pool.execute(`UPDATE law_user_unit_roles SET role_code = 'administrator', profile_code = NULL WHERE organization_id = ? AND unit_id = ?
      AND subject = 'USRsintetico0006'`, [organizationId, unitId]);
    const legacy = await run(pool, syntheticInput(), { dryRun: false, sampleSize: 100 });
    expect(outcomes(legacy, 'members')).toEqual({ created: 0, kept: 5, updated: 1, skipped: 2 });
    expect(differs(legacy)).toEqual(['members[4]: profiles_differ_kept', 'members[5]: profiles_differ_kept']);
    expect(await profilesOf('USRsintetico0006')).toEqual(['administrator']);
    expect(legacy.verification?.ok).toBe(true);
  });

  it('runs as a script: validates the file, rehearses with --dry-run and writes the report', async () => {
    const exec = promisify(execFile);
    const script = ['--import', 'tsx', 'scripts/initial-load.ts'];
    const inputPath = join(workDir, 'entrada.json');
    const reportPath = join(workDir, 'relatorio.json');
    await writeFile(inputPath, JSON.stringify(syntheticInput()));
    const dry = await exec(process.execPath, [...script, '--input', inputPath, '--dry-run', '--report', reportPath], { cwd: appDir, env: process.env });
    expect(dry.stdout).toContain('(ensaio, nada gravado)');
    expect(dry.stdout).toContain('members[6]: unknown_profile');
    const written = JSON.parse(await readFile(reportPath, 'utf8')) as InitialLoadReport;
    expect(written.mode).toBe('dry-run');
    // Relatório que já existia com permissão aberta é fechado em 0600 (no Windows o modo POSIX não se aplica).
    await chmod(reportPath, 0o644);
    await exec(process.execPath, [...script, '--input', inputPath, '--dry-run', '--report', reportPath], { cwd: appDir, env: process.env });
    if (process.platform !== 'win32') expect((await stat(reportPath)).mode & 0o777).toBe(0o600);

    // Carga aplicada com o relatório apontando para uma pasta: código 3, e a mensagem diz que a carga foi aplicada.
    const applied = await exec(process.execPath, [...script, '--input', inputPath, '--report', workDir], { cwd: appDir, env: process.env })
      .then(() => null, (error: { code: number; stdout: string; stderr: string }) => error);
    expect(applied?.code).toBe(3);
    expect(applied?.stderr).toContain('a carga FOI aplicada; só a gravação do relatório falhou');
    expect(applied?.stdout).toContain('Verificação');
    for (const value of personalValues(syntheticInput())) expect(dry.stdout).not.toContain(value);

    const broken = join(workDir, 'quebrado.json');
    await writeFile(broken, JSON.stringify({ ...syntheticInput(), members: [{ subject: '123.456.789-09', profiles: 'server', cpf: '123.456.789-09' }] }));
    const failure = await exec(process.execPath, [...script, '--input', broken], { cwd: appDir, env: process.env }).then(() => null, (error: { code: number; stderr: string }) => error);
    expect(failure?.code).toBe(1);
    expect(failure?.stderr).toContain('members[0].cpf: campo desconhecido');
    expect(failure?.stderr).toContain('members[0].profiles: esperado lista, veio texto');
    expect(failure?.stderr).not.toContain('123.456.789-09');
  });
});
