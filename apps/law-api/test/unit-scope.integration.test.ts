import { randomUUID } from 'node:crypto';
import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CentralDeadlinesService } from '../src/central-deadlines.js';
import { CentralHistoryService } from '../src/central-history.js';
import { CentralSnapshotService } from '../src/central-snapshots.js';
import { createLawDatabase } from '../src/database.js';
import { MessagePreviewService } from '../src/messages.js';
import { NotificationService, NotificationWorkspaceNotFoundError } from '../src/notifications.js';
import { SignatureService } from '../src/signatures.js';
import { UnitTimeZoneResolver } from '../src/unit-time-zone.js';
import { ListingWorkspaceNotFoundError, WorkListingService } from '../src/work-listing.js';

/**
 * REI-830: escopo agregado da unidade (`all`) e fuso por unidade, no MySQL isolado. Duas unidades: A, em Salvador, com
 * dois espaços; B, em Manaus (UTC-04:00), com um. Os prazos ficam colados nas viradas de dia das duas zonas.
 */
const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Unit scope integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;

const issuer = 'https://cloud.synthetic.test';
const org = 'synthetic-org';
const unitA = 'rei830-unit-a';
const unitB = 'rei830-unit-b';
const unitC = 'rei830-unit-c';
const [spaceA1, spaceA2, spaceB1] = ['rei830-a1', 'rei830-a2', 'rei830-b1'];
// 00:30 de 15/12 em Salvador; 23:30 de 14/12 em Manaus.
const NOW = new Date('2026-12-15T03:30:00.000Z');

const sessionFor = (subject: string, unitId: string): LawSession => ({
  issuer, subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: org, unitId },
});

let cnjSequence = 8300000;
const nextCnj = () => `${String(cnjSequence++).padStart(7, '0')}0020268050001`;

integration('unit-wide scope and unit time zone in isolated MySQL', { timeout: 60_000 }, () => {
  let pool: Pool;
  const serverA = sessionFor('server-synthetic', unitA);
  const leadA = sessionFor('lead-synthetic', unitA);
  const serverB = sessionFor('server-synthetic', unitB);

  async function unit(unitId: string, zone: string): Promise<void> {
    await pool.execute(`INSERT INTO law_units (organization_id, unit_id, display_name, status, time_zone) VALUES (?, ?, ?, 'active', ?)`,
      [org, unitId, `Unidade ${unitId}`, zone]);
    for (const subject of ['lead-synthetic', 'server-synthetic']) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status, display_name)
        VALUES (?, ?, ?, ?, 'active', ?)`, [issuer, subject, org, unitId, subject]);
    }
  }

  async function space(unitId: string, spaceId: string, name: string): Promise<void> {
    await pool.execute(`INSERT INTO law_work_spaces (organization_id, unit_id, space_id, code, name, status) VALUES (?, ?, ?, ?, ?, 'active')`,
      [org, unitId, spaceId, spaceId, name]);
    await pool.execute(`INSERT INTO law_workflows (organization_id, unit_id, space_id, workflow_id, code, name, status)
      VALUES (?, ?, ?, 'wf', 'default', 'Fluxo', 'active')`, [org, unitId, spaceId]);
    await pool.execute(`INSERT INTO law_workflow_states (organization_id, unit_id, space_id, workflow_id, state_id, code, name, category, position, is_terminal)
      VALUES (?, ?, ?, 'wf', 'open', 'open', 'Aberta', 'open', 1, FALSE), (?, ?, ?, 'wf', 'done', 'done', 'Concluída', 'completed', 2, TRUE)`,
    [org, unitId, spaceId, org, unitId, spaceId]);
    await pool.execute(`INSERT INTO law_work_item_types (organization_id, unit_id, space_id, item_type_id, workflow_id, code, name, status)
      VALUES (?, ?, ?, 'task', 'wf', 'task', 'Tarefa', 'active')`, [org, unitId, spaceId]);
  }

  async function processIn(unitId: string, level: number): Promise<string> {
    const id = randomUUID();
    await pool.execute(`INSERT INTO law_processes (organization_id, unit_id, process_id, cnj_digits, defendant_name, confidentiality_level,
      created_by_issuer, created_by_subject) VALUES (?, ?, ?, ?, 'Réu sintético', ?, ?, 'lead-synthetic')`,
    [org, unitId, id, nextCnj(), level, issuer]);
    return id;
  }

  async function task(unitId: string, spaceId: string, id: string, processId: string, dueAt: string, options: { closed?: boolean; assignee?: string; level?: number } = {}): Promise<void> {
    await pool.execute(`INSERT INTO law_work_items (organization_id, unit_id, space_id, work_item_id, item_type_id, workflow_id, state_id,
      title, confidentiality_level, process_id, due_at, assignee_issuer, assignee_subject)
      VALUES (?, ?, ?, ?, 'task', 'wf', ?, ?, ?, ?, ?, ?, ?)`,
    [org, unitId, spaceId, id, options.closed ? 'done' : 'open', `Tarefa ${id}`, options.level ?? 0, processId, new Date(dueAt),
      options.assignee ? issuer : null, options.assignee ?? null]);
  }

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    await unit(unitA, 'America/Bahia');
    await unit(unitB, 'America/Manaus');
    await unit(unitC, 'Nada/Inexistente');
    await space(unitA, spaceA1, 'Criminal');
    await space(unitA, spaceA2, 'Cível');
    await space(unitB, spaceB1, 'Manaus');
    const publicA = await processIn(unitA, 0);
    const secretA = await processIn(unitA, 3);
    const publicB = await processIn(unitB, 0);
    // Salvador: o dia 15/12 vai de 03:00 UTC de 15/12 a 03:00 UTC de 16/12.
    await task(unitA, spaceA1, 'a1-overdue', publicA, '2026-12-15T02:59:59.000Z', { assignee: 'server-synthetic' });
    // O mesmo identificador nos dois espaços: o agregado distingue as tarefas pelo espaço.
    await task(unitA, spaceA1, 'rei830-same', publicA, '2026-12-15T03:00:00.000Z');
    await task(unitA, spaceA1, 'a1-secret', secretA, '2026-12-15T12:00:00.000Z', { level: 3, assignee: 'server-synthetic' });
    await task(unitA, spaceA2, 'rei830-same', publicA, '2026-12-16T02:59:00.000Z', { assignee: 'server-synthetic' });
    await task(unitA, spaceA2, 'a2-tomorrow', publicA, '2026-12-16T03:00:00.000Z');
    await task(unitA, spaceA2, 'a2-closed', publicA, '2026-12-14T10:00:00.000Z', { closed: true });
    // Manaus: o dia 14/12 vai de 04:00 UTC de 14/12 a 04:00 UTC de 15/12.
    await task(unitB, spaceB1, 'b1-today', publicB, '2026-12-15T03:59:00.000Z');
    await task(unitB, spaceB1, 'b1-tomorrow', publicB, '2026-12-15T04:00:00.000Z');
    await task(unitB, spaceB1, 'b1-overdue', publicB, '2026-12-14T03:59:00.000Z', { assignee: 'server-synthetic' });
  }, 60_000);
  afterAll(async () => pool?.end());

  it('keeps the document number of a task in its own space, even when both spaces use the same id', async () => {
    await pool.execute(`INSERT INTO law_sectors (organization_id, unit_id, space_id, sector_id, name) VALUES (?, ?, ?, 'sec', 'Cartório')`, [org, unitA, spaceA1]);
    await pool.execute(`INSERT INTO law_document_types (organization_id, unit_id, space_id, type_id, name) VALUES (?, ?, ?, 'oficio', 'Ofício')`, [org, unitA, spaceA1]);
    await pool.execute(`INSERT INTO law_document_counters (organization_id, unit_id, space_id, type_id, sector_id, year, last_number) VALUES (?, ?, ?, 'oficio', 'sec', 2026, 7)`, [org, unitA, spaceA1]);
    await pool.execute(`INSERT INTO law_document_numbers (organization_id, unit_id, space_id, type_id, sector_id, year, number, task_id, issued_by_issuer, issued_by_subject)
      VALUES (?, ?, ?, 'oficio', 'sec', 2026, 7, 'rei830-same', ?, 'lead-synthetic')`, [org, unitA, spaceA1, issuer]);
    const { items } = await new WorkListingService(pool, () => NOW).listTasks(leadA, 'lead', 'all', {});
    const same = Object.fromEntries(items.filter((item) => item.id === 'rei830-same').map((item) => [item.spaceId, item.document]));
    expect(same).toEqual({ [spaceA1]: { type: 'Ofício', number: '7/2026', cancelled: false, own: true }, [spaceA2]: null });
  });

  it('reads the zone of each unit and falls back to Salvador for an unknown one', async () => {
    const zones = new UnitTimeZoneResolver(pool);
    expect(await zones.zoneOf(serverA.tenant)).toBe('America/Bahia');
    expect(await zones.zoneOf(serverB.tenant)).toBe('America/Manaus');
    expect(await zones.zoneOf({ organizationId: org, unitId: unitC })).toBe('America/Bahia');
    const [columns] = await pool.execute<RowDataPacket[]>(`SELECT COLUMN_DEFAULT AS fallback, IS_NULLABLE AS nullable, CHARACTER_SET_NAME AS charset
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'law_units' AND COLUMN_NAME = 'time_zone'`);
    expect(columns[0]).toMatchObject({ fallback: 'America/Bahia', nullable: 'NO', charset: 'ascii' });
  });

  it('adds both spaces of the unit, keeps the other unit out and still hides the secret process', async () => {
    const listing = new WorkListingService(pool, () => NOW);
    const all = await listing.listTasks(serverA, 'server', 'all', {});
    // a1-secret é de processo sigiloso sem inclusão: não aparece nem conta para o servidor.
    expect(all.items.map((item) => `${item.spaceId}/${item.id}`).sort()).toEqual([
      `${spaceA1}/a1-overdue`, `${spaceA1}/rei830-same`, `${spaceA2}/a2-closed`, `${spaceA2}/a2-tomorrow`, `${spaceA2}/rei830-same`,
    ]);
    expect(all.visibleTotal).toBe(5);
    expect(all.quickCounts).toMatchObject({ overdue: 1, dueToday: 2 });
    // `nearest` (REI-893) ordena as tarefas uma a uma pelo prazo, sem agrupar por espaço ou expedição.
    const nearest = await listing.listTasks(serverA, 'server', 'all', { open: true, dueFrom: '2026-12-15', sort: 'nearest', pageSize: 2 });
    expect(nearest.items.map((item) => `${item.spaceId}/${item.id}`)).toEqual([`${spaceA1}/rei830-same`, `${spaceA2}/rei830-same`]);
    // Um grupo de tarefas avulsas por espaço, cada um com o seu espaço.
    expect(all.groups.map((group) => [group.spaceId, group.expeditionId, group.total]).sort()).toEqual([[spaceA1, null, 2], [spaceA2, null, 3]]);
    const lead = await listing.listTasks(leadA, 'lead', 'all', {});
    expect(lead.visibleTotal).toBe(6);
    expect(lead.quickCounts).toMatchObject({ overdue: 1, dueToday: 3 });

    // O espaço sozinho segue igual: só as tarefas dele.
    const single = await listing.listTasks(serverA, 'server', spaceA1, {});
    expect(single.items.map((item) => item.id).sort()).toEqual(['a1-overdue', 'rei830-same']);
    expect(single.quickCounts).toMatchObject({ overdue: 1, dueToday: 1 });
    expect(single.items.every((item) => item.spaceId === spaceA1)).toBe(true);

    // Filtros de prazo cortam o dia no fuso da unidade.
    const today = await listing.listTasks(serverA, 'server', 'all', { dueFrom: '2026-12-15', dueTo: '2026-12-15' });
    expect(today.items.map((item) => `${item.spaceId}/${item.id}`).sort()).toEqual([`${spaceA1}/rei830-same`, `${spaceA2}/rei830-same`]);
    const due = await listing.listTasks(serverA, 'server', 'all', { due: 'overdue' });
    expect(due.items.map((item) => item.id)).toEqual(['a1-overdue']);

    // O espaço de outra unidade não existe para esta sessão, nem no escopo agregado.
    await expect(listing.listTasks(serverA, 'server', spaceB1, {})).rejects.toBeInstanceOf(ListingWorkspaceNotFoundError);
    const other = await listing.listTasks(serverB, 'server', 'all', {});
    expect(other.items.every((item) => item.spaceId === spaceB1)).toBe(true);
    expect(other.items.map((item) => item.id).sort()).toEqual(['b1-overdue', 'b1-today', 'b1-tomorrow']);
  });

  it('keeps one theme per person across the units of the organization, with the latest choice winning (REI-888)', async () => {
    const listing = new WorkListingService(pool, () => NOW);
    // A última escolha é a de `updated_at` maior, com precisão de milissegundo: sem a pausa, duas gravações seguidas podem empatar.
    const nextMoment = () => new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(await listing.readTheme(serverA)).toEqual({ choice: null });
    await listing.saveTheme(serverA, 'dark');
    expect(await listing.readTheme(serverB)).toEqual({ choice: 'dark' });
    await nextMoment();
    await listing.saveTheme(serverB, 'light');
    expect(await listing.readTheme(serverA)).toEqual({ choice: 'light' });
    await nextMoment();
    await listing.saveTheme(serverA, 'dark');
    expect(await listing.readTheme(serverB)).toEqual({ choice: 'dark' });
    expect(await listing.readTheme(leadA)).toEqual({ choice: null });
    expect(await listing.readTheme({ ...serverA, tenant: { ...serverA.tenant, organizationId: 'another-org' } })).toEqual({ choice: null });
  });

  it('cuts the day in the zone of each unit', async () => {
    const listing = new WorkListingService(pool, () => NOW);
    const manaus = await listing.listTasks(serverB, 'server', 'all', {});
    // Em Manaus ainda é 14/12: b1-today (23:59 local) vence hoje e b1-tomorrow (00:00 de 15/12) é amanhã.
    expect(manaus.quickCounts).toMatchObject({ overdue: 1, dueToday: 1 });
    const byId = new Map(manaus.items.map((item) => [item.id, item]));
    expect(byId.get('b1-today')).toMatchObject({ dueStatus: 'today', daysUntilDue: 0 });
    expect(byId.get('b1-tomorrow')).toMatchObject({ dueStatus: 'upcoming', daysUntilDue: 1 });
    expect(byId.get('b1-overdue')).toMatchObject({ dueStatus: 'overdue', daysUntilDue: -1 });
    const salvador = new Map((await listing.listTasks(serverA, 'server', spaceA2, {})).items.map((item) => [item.id, item]));
    expect(salvador.get('rei830-same')).toMatchObject({ dueStatus: 'today', daysUntilDue: 0 });
    expect(salvador.get('a2-tomorrow')).toMatchObject({ dueStatus: 'upcoming', daysUntilDue: 1 });

    const deadlines = new CentralDeadlinesService(pool, () => NOW);
    const a = await deadlines.deadlines(serverA, 'server', 'all', 2);
    expect(a).toMatchObject({ spaceId: 'all', spaces: 2, timeZone: 'America/Bahia', from: '2026-12-14', to: '2026-12-15' });
    expect(a.days).toEqual([{ day: '2026-12-14', due: 2, open: 1 }, { day: '2026-12-15', due: 2, open: 2 }]);
    const b = await deadlines.deadlines(serverB, 'server', 'all', 2);
    expect(b).toMatchObject({ spaces: 1, timeZone: 'America/Manaus', from: '2026-12-13', to: '2026-12-14' });
    expect(b.days).toEqual([{ day: '2026-12-13', due: 1, open: 1 }, { day: '2026-12-14', due: 1, open: 1 }]);
  });

  it('records the snapshot day of each unit in its zone and adds the spaces in the history', async () => {
    await new CentralSnapshotService(pool).runDaily(NOW);
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT space_id AS spaceId, DATE_FORMAT(snapshot_day, '%Y-%m-%d') AS day,
        overdue, due_today AS dueToday FROM law_central_daily_snapshots WHERE organization_id = ? AND unit_id IN (?, ?) ORDER BY space_id`,
    [org, unitA, unitB]);
    // Os retratos não aplicam sigilo (comportamento anterior): a1-secret conta em a1.
    expect(rows).toEqual([
      { spaceId: spaceA1, day: '2026-12-15', overdue: 1, dueToday: 2 },
      { spaceId: spaceA2, day: '2026-12-15', overdue: 0, dueToday: 1 },
      { spaceId: spaceB1, day: '2026-12-14', overdue: 1, dueToday: 1 },
    ]);
    // Um dia em que só um dos espaços gravou não é lacuna no agregado.
    await pool.execute(`INSERT INTO law_central_daily_snapshots (organization_id, unit_id, space_id, snapshot_day, overdue, due_today, pending_confirmation)
      VALUES (?, ?, ?, '2026-12-14', 5, 0, 0)`, [org, unitA, spaceA2]);
    const history = await new CentralHistoryService(pool, () => NOW).history(serverA, 'all', 3);
    expect(history).toMatchObject({ spaceId: 'all', spaces: 2, from: '2026-12-13', to: '2026-12-15', timeZone: 'America/Bahia' });
    expect(history.days.map((day) => [day.day, day.unit])).toEqual([
      ['2026-12-13', null],
      ['2026-12-14', { overdue: 5, dueToday: 0, pendingConfirmation: 0 }],
      ['2026-12-15', { overdue: 1, dueToday: 3, pendingConfirmation: 0 }],
    ]);
    // O retrato pessoal também soma os espaços: o servidor tem a1-overdue, a1-secret e rei830-same (a2) abertas.
    expect(history.days[2]!.person).toEqual({ open: 3, overdue: 1, dueToday: 2, pendingConfirmation: 0 });
    const single = await new CentralHistoryService(pool, () => NOW).history(serverA, spaceA2, 3);
    expect(single.days.map((day) => day.unit?.overdue ?? null)).toEqual([null, 5, 0]);
  });

  it('brings the notices of every space, each with its space, and keeps reads per space', async () => {
    const notices = new NotificationService(pool);
    const list = await notices.list(serverA, 'server', 'all', false, NOW);
    const mine = list.items.filter((item) => item.type === 'overdue' || item.type === 'due_soon');
    expect(mine.map((item) => `${item.spaceId}/${item.workItemId}/${item.type}`).sort()).toEqual([
      `${spaceA1}/a1-overdue/overdue`, `${spaceA2}/rei830-same/due_soon`,
    ]);
    expect(list.items.some((item) => item.workItemId === 'a1-secret')).toBe(false);
    expect(list.items.some((item) => item.workItemId.startsWith('b1-'))).toBe(false);
    // Marcar lido exige o espaço do aviso.
    const target = mine.find((item) => item.spaceId === spaceA2)!;
    await expect(notices.markRead(serverA, 'server', 'all', false, [target.key])).rejects.toBeInstanceOf(NotificationWorkspaceNotFoundError);
    // A prévia e o envio de mensagens também recusam o agregado: o registro de entregas é por espaço real.
    await expect(new MessagePreviewService(pool, true).preview(serverA, 'server', 'all', false)).rejects.toBeInstanceOf(NotificationWorkspaceNotFoundError);
    await notices.markRead(serverA, 'server', spaceA2, false, [target.key], NOW);
    const after = await notices.list(serverA, 'server', 'all', false, NOW);
    expect(after.items.find((item) => item.key === target.key && item.spaceId === spaceA2)?.read).toBe(true);
    expect(after.unread).toBe(list.unread - 1);
    // Avisos com prazo no fuso de Manaus: b1-overdue venceu em 13/12 local.
    const manaus = await notices.list(serverB, 'server', 'all', false, NOW);
    expect(manaus.items.find((item) => item.workItemId === 'b1-overdue')).toMatchObject({ type: 'overdue', spaceId: spaceB1, daysUntilDue: -1 });

    expect(await new SignatureService(pool).pending(serverA, 'server', 'all')).toEqual([]);
  });
});
