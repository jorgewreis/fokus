import type { LawSession } from '@fokus/auth';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { Pool } from 'mysql2/promise';
import {
  defaultLawCentralLayout,
  defaultLawHomeLayout,
  type LawHomeLayout,
  defaultLawTaskListPreferences,
  isLawCentralLayout,
  isLawHomeLayout,
  isLawHomeUnitDefault,
  type LawHomeUnitDefault,
  isLawTaskListPreferences,
  type LawCentralLayout,
  type LawTaskListQuery,
} from '@fokus/contracts';
import type { AuthorizationSnapshot, LawRole } from '../src/authorization.js';
import { describeDue, localDayBounds, progressOf, registerWorkListingRoutes, WorkListingService, namedDayBounds, withLockedCards } from '../src/work-listing.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

/** Aplicação de rota com sessão, gate de permissão e handler de erros, como em produção; o serviço é substituído pelo teste. */
function routeApp(permissions: AuthorizationSnapshot['permissions'], role: LawRole = 'server'): FastifyInstance {
  return buildRouteTestApp({ authorization: syntheticAuthorization(permissions, { role }) });
}

describe('task listing deadlines', () => {
  it('delimits the day in America/Bahia, not in UTC', () => {
    // 01:30 UTC on the 5th is still the evening of the 4th in Bahia.
    expect(localDayBounds(new Date('2026-12-05T01:30:00.000Z'))).toEqual({
      start: new Date('2026-12-04T03:00:00.000Z'), end: new Date('2026-12-05T03:00:00.000Z'),
    });
  });

  it('classifies due dates by calendar day and never marks closed tasks as overdue', () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    expect(describeDue(new Date('2026-12-04T02:59:59.000Z'), false, now)).toEqual({ dueStatus: 'overdue', daysUntilDue: -1 });
    expect(describeDue(new Date('2026-12-04T03:00:00.000Z'), false, now)).toEqual({ dueStatus: 'today', daysUntilDue: 0 });
    expect(describeDue(new Date('2026-12-05T03:00:00.000Z'), false, now)).toEqual({ dueStatus: 'upcoming', daysUntilDue: 1 });
    expect(describeDue(new Date('2026-12-01T12:00:00.000Z'), true, now)).toMatchObject({ dueStatus: 'closed' });
    expect(describeDue(null, false, now)).toEqual({ dueStatus: 'upcoming', daysUntilDue: null });
  });

  it('reports progress as the completed share of countable tasks', () => {
    expect(progressOf(1, 3)).toBe(33);
    expect(progressOf(0, 0)).toBe(0);
  });
});

describe('task list preferences', () => {
  it('requires every column once and keeps the essential ones visible', () => {
    const base = defaultLawTaskListPreferences();
    expect(isLawTaskListPreferences(base)).toBe(true);
    const hide = (id: string) => ({ ...base, columns: base.columns.map((column) => column.id === id ? { id, visible: false } : column) });
    expect(isLawTaskListPreferences(hide('stage'))).toBe(true);
    expect(isLawTaskListPreferences(hide('cnj'))).toBe(false);
    expect(isLawTaskListPreferences({ ...base, columns: base.columns.map(() => base.columns[0]) })).toBe(false);
    expect(isLawTaskListPreferences({ ...base, theme: 'sepia' })).toBe(false);
  });
});

describe('central layout', () => {
  it('starts with every widget visible and accepts placements inside the grid', () => {
    const base = defaultLawCentralLayout();
    expect(isLawCentralLayout(base)).toBe(true);
    const hidden = { ...base, widgets: base.widgets.map((widget, index) => (index === 0 ? { ...widget, visible: false } : widget)) };
    expect(isLawCentralLayout(hidden)).toBe(true);
  });

  it('refuses duplicated, missing, out-of-grid or fully hidden widgets', () => {
    const base = defaultLawCentralLayout();
    const [first, second, ...rest] = base.widgets;
    expect(isLawCentralLayout({ ...base, widgets: [first, first, ...rest] })).toBe(false);
    expect(isLawCentralLayout({ ...base, widgets: [first, second] })).toBe(false);
    expect(isLawCentralLayout({ ...base, widgets: [{ ...first, x: 11, w: 3 }, second, ...rest] })).toBe(false);
    expect(isLawCentralLayout({ ...base, widgets: [{ ...first, w: 1 }, second, ...rest] })).toBe(false);
    expect(isLawCentralLayout({ ...base, widgets: base.widgets.map((widget) => ({ ...widget, visible: false })) })).toBe(false);
    expect(isLawCentralLayout({ ...base, version: 1 })).toBe(false);
  });
});

describe('task listing routes', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());

  async function build(permissions: AuthorizationSnapshot['permissions']) {
    const calls: LawTaskListQuery[] = [];
    app = routeApp(permissions);
    const service = new WorkListingService({} as Pool);
    service.listTasks = async (_session, _role, _spaceId, query) => { calls.push(query); return {} as never; };
    service.listWorkspaces = async () => [];
    registerWorkListingRoutes(app, {} as Pool, service);
    await app.ready();
    return calls;
  }

  it('coerces the query, applies page defaults and never caches', async () => {
    const calls = await build(['work.read']);
    const response = await app.inject('/workspaces/space/tasks?mine=true&due=overdue&page=2');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(calls).toEqual([{ mine: true, due: 'overdue', page: 2, pageSize: 25 }]);
  });

  it('rejects oversized pages and unknown filters values', async () => {
    const calls = await build(['work.read']);
    expect((await app.inject('/workspaces/space/tasks?pageSize=101')).statusCode).toBe(400);
    expect((await app.inject('/workspaces/space/tasks?due=someday')).statusCode).toBe(400);
    expect(calls).toEqual([]);
  });

  it('lets an auditor choose a workspace without opening its tasks', async () => {
    await build(['audit.read']);
    expect((await app.inject('/workspaces')).statusCode).toBe(200);
    expect((await app.inject('/workspaces/space/tasks')).statusCode).toBe(403);
  });

  it('denies listing without work.read and members without work.assign', async () => {
    await build([]);
    expect((await app.inject('/workspaces/space/tasks')).statusCode).toBe(403);
    expect((await app.inject('/workspaces')).statusCode).toBe(403);
    await app.close();
    await build(['work.read']);
    expect((await app.inject('/workspaces/space/members')).statusCode).toBe(403);
  });
});

describe('central layout routes', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());

  async function build() {
    const saved: LawCentralLayout[] = [];
    app = routeApp(['work.read']);
    const service = new WorkListingService({} as Pool);
    service.readCentralLayout = async () => defaultLawCentralLayout();
    service.saveCentralLayout = async (_session, layout) => { saved.push(layout); };
    registerWorkListingRoutes(app, {} as Pool, service);
    await app.ready();
    return saved;
  }

  it('returns the stored or default layout and saves a valid one', async () => {
    const saved = await build();
    const read = await app.inject('/me/view-preferences/central');
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual(defaultLawCentralLayout());
    const layout = defaultLawCentralLayout();
    expect((await app.inject({ method: 'PUT', url: '/me/view-preferences/central', payload: layout })).statusCode).toBe(204);
    expect(saved).toEqual([layout]);
  });

  it('rejects a layout the schema does not accept, without saving it', async () => {
    const saved = await build();
    const layout = defaultLawCentralLayout();
    const response = await app.inject({ method: 'PUT', url: '/me/view-preferences/central', payload: { ...layout, widgets: [{ ...layout.widgets[0], id: 'unknown' }] } });
    expect(response.statusCode).toBe(400);
    expect(saved).toEqual([]);
  });
});

describe('theme preference (REI-888)', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app.close(); });

  it('reads null before any choice, saves a valid one for any profile and refuses the rest', async () => {
    let stored: string | null = null;
    const pool = { execute: async (sql: string, values: unknown[]) => {
      if (sql.startsWith('INSERT')) { stored = (JSON.parse(String(values.at(-1))) as { choice: string }).choice; return [{}]; }
      return [stored ? [{ choice: stored }] : []];
    } } as unknown as Pool;
    app = routeApp([]);
    registerWorkListingRoutes(app, pool, new WorkListingService(pool));
    await app.ready();
    const url = '/me/view-preferences/theme';
    expect((await app.inject(url)).json()).toEqual({ choice: null });
    expect((await app.inject({ method: 'PUT', url, payload: { choice: 'dark' } })).statusCode).toBe(204);
    expect((await app.inject(url)).json()).toEqual({ choice: 'dark' });
    expect((await app.inject({ method: 'PUT', url, payload: { choice: 'sepia' } })).statusCode).toBe(400);
    expect((await app.inject(url)).json()).toEqual({ choice: 'dark' });
  });
});

describe('home layout preferences', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app.close(); });

  async function build(permissions: AuthorizationSnapshot['permissions']) {
    const saved: LawHomeLayout[] = [];
    app = routeApp(permissions);
    const service = new WorkListingService({} as Pool);
    service.readHomeLayout = async () => defaultLawHomeLayout();
    service.saveHomeLayout = async (_session, layout) => { saved.push(layout); };
    registerWorkListingRoutes(app, {} as Pool, service);
    await app.ready();
    return saved;
  }

  it('is open to any reader of a module and saves a valid layout, even an empty one', async () => {
    const saved = await build(['person.read']);
    expect((await app.inject('/me/view-preferences/home')).json()).toEqual(defaultLawHomeLayout());
    expect((await app.inject({ method: 'PUT', url: '/me/view-preferences/home', payload: { version: 1, cards: [] } })).statusCode).toBe(204);
    expect(saved).toEqual([{ version: 1, cards: [] }]);
  });

  it('reads a layout and a unit default saved in the old row scale already converted (REI-892)', async () => {
    const session = { issuer: 'https://cloud.synthetic.test', subject: 's', tenant: { organizationId: 'org', unitId: 'unit' } } as LawSession;
    const old = { version: 1, cards: [{ id: 'exp.overdue', x: 0, y: 0, w: 3, h: 2 }] };
    const pool = (stored: unknown, unit: unknown) => ({ execute: async (sql: string) => [sql.includes('law_home_unit_defaults')
      ? (unit ? [{ layout: unit, locked_cards: ['exp.overdue'] }] : []) : (stored ? [{ preferences: stored }] : [])] }) as unknown as Pool;
    const converted = { version: 2, cards: [{ id: 'exp.overdue', x: 0, y: 0, w: 3, h: 3 }] };
    expect(await new WorkListingService(pool(old, null)).readHomeLayout(session)).toEqual(converted);
    expect(await new WorkListingService(pool(null, old)).readHomeLayout(session)).toEqual(converted);
    expect(await new WorkListingService(pool({ version: 1, cards: [] }, converted)).readHomeLayout(session)).toEqual(converted);
    app = routeApp(['work.read']);
  });

  it('refuses a profile that reads nothing', async () => {
    const saved = await build(['unit.policies.manage']);
    expect((await app.inject('/me/view-preferences/home')).statusCode).toBe(403);
    expect(saved).toEqual([]);
  });

  it('rejects a repeated or unknown card, or one outside the grid, without saving', async () => {
    const saved = await build(['work.read']);
    const card = defaultLawHomeLayout().cards[0]!;
    expect(isLawHomeLayout({ version: 1, cards: [card, { ...card, x: 6 }] })).toBe(false);
    for (const cards of [[{ ...card, id: 'unknown' }], [{ ...card, x: 11 }]]) {
      const response = await app.inject({ method: 'PUT', url: '/me/view-preferences/home', payload: { version: 1, cards } });
      expect(response.statusCode).toBe(400);
    }
    expect(saved).toEqual([]);
  });

  it('saves a filter only on the number cards of Expedições, with at least one valid criterion', async () => {
    const saved = await build(['work.read']);
    const overdue = { id: 'exp.overdue', x: 0, y: 0, w: 3, h: 2 };
    const filtered = (filter: unknown, id = 'exp.overdue') => ({ version: 1, cards: [{ ...overdue, id, filter }] });
    expect(isLawHomeLayout(filtered({ type: 'ciencia', priority: 'high', stage: 'aberta' }))).toBe(true);
    for (const invalid of [{}, { priority: 'huge' }, { type: '' }, { stage: 'x'.repeat(81) }, 'high', null]) {
      expect(isLawHomeLayout(filtered(invalid))).toBe(false);
      expect((await app.inject({ method: 'PUT', url: '/me/view-preferences/home', payload: filtered(invalid) })).statusCode).toBe(400);
    }
    // O servidor descarta critérios desconhecidos antes de validar, então a validação do contrato os recusa por conta própria.
    expect(isLawHomeLayout(filtered({ assignee: 'someone' }))).toBe(false);
    // Cada cartão só aceita os critérios do seu módulo, e listas não têm número a filtrar.
    expect(isLawHomeLayout(filtered({ type: 'ciencia' }, 'proc.total'))).toBe(false);
    expect(isLawHomeLayout(filtered({ situation: 'Suspenso', class: 'Ação penal' }, 'proc.total'))).toBe(true);
    expect(isLawHomeLayout(filtered({ situation: 'Suspenso' }, 'proc.noSituation'))).toBe(false);
    expect(isLawHomeLayout(filtered({ class: 'Ação penal' }, 'proc.noSituation'))).toBe(true);
    expect(isLawHomeLayout(filtered({ situation: 'Suspenso' }, 'exp.overdue'))).toBe(false);
    expect(isLawHomeLayout(filtered({ document: 'cpf' }, 'pes.legal'))).toBe(true);
    expect(isLawHomeLayout(filtered({ document: 'titulo' }, 'pes.total'))).toBe(false);
    expect(isLawHomeLayout(filtered({ document: 'cpf' }, 'proc.restricted'))).toBe(false);
    expect(isLawHomeLayout(filtered({ situation: 'x' }, 'proc.situations'))).toBe(false);
    expect(isLawHomeLayout(filtered({ type: 'ciencia' }, 'exp.deadlines'))).toBe(false);
    expect((await app.inject({ method: 'PUT', url: '/me/view-preferences/home', payload: filtered({ priority: 'urgent' }) })).statusCode).toBe(204);
    expect(saved.at(-1)?.cards[0]).toMatchObject({ id: 'exp.overdue', filter: { priority: 'urgent' } });
  });
});

describe('home unit default and locked cards', () => {
  const base = defaultLawHomeLayout();
  const unitDefault: LawHomeUnitDefault = { version: 1, cards: base.cards, locked: ['exp.overdue'] };
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function build(permissions: AuthorizationSnapshot['permissions']) {
    const saved: LawHomeUnitDefault[] = [];
    let cleared = 0;
    app = routeApp(permissions, 'lead');
    const service = new WorkListingService({} as Pool);
    service.readHomeSettings = async (_session, canManage) => ({ locked: unitDefault.locked, canManage });
    service.saveUnitDefault = async (_session, value) => { saved.push(value); };
    service.clearUnitDefault = async () => { cleared += 1; };
    registerWorkListingRoutes(app, {} as Pool, service);
    await app.ready();
    return { saved, cleared: () => cleared };
  }

  it('accepts only a default whose locked cards are all in it', () => {
    expect(isLawHomeUnitDefault(unitDefault)).toBe(true);
    expect(isLawHomeUnitDefault({ ...unitDefault, locked: ['proc.restricted'] })).toBe(false);
    expect(isLawHomeUnitDefault({ ...unitDefault, locked: ['exp.overdue', 'exp.overdue'] })).toBe(false);
    expect(isLawHomeUnitDefault({ ...unitDefault, locked: undefined })).toBe(false);
  });

  it('accepts a custom title and rejects an empty, padded or too long one', () => {
    const card = base.cards[0]!;
    expect(isLawHomeLayout({ version: 1, cards: [{ ...card, title: 'Atrasadas da minha seção' }] })).toBe(true);
    for (const title of ['', ' sobra', 'x'.repeat(61)]) expect(isLawHomeLayout({ version: 1, cards: [{ ...card, title }] })).toBe(false);
  });

  it('puts back, at the end, a locked card the layout no longer has', () => {
    const without = { ...base, cards: base.cards.filter((card) => card.id !== 'exp.overdue') };
    const restored = withLockedCards(without, unitDefault);
    expect(restored.cards.at(-1)).toMatchObject({ id: 'exp.overdue', x: 0 });
    expect(isLawHomeLayout(restored)).toBe(true);
    expect(withLockedCards(base, unitDefault)).toBe(base);
    expect(withLockedCards(without, null)).toBe(without);
  });

  it('tells who may manage, and lets only them save or clear the unit default', async () => {
    const manager = await build(['work.read', 'work.catalog.manage']);
    expect((await app.inject('/home/settings')).json()).toEqual({ locked: ['exp.overdue'], canManage: true });
    expect((await app.inject({ method: 'PUT', url: '/home/unit-default', payload: unitDefault })).statusCode).toBe(204);
    expect(manager.saved).toEqual([unitDefault]);
    expect((await app.inject({ method: 'DELETE', url: '/home/unit-default' })).statusCode).toBe(204);
    expect(manager.cleared()).toBe(1);
    await app.close();
    const reader = await build(['work.read']);
    expect((await app.inject('/home/settings')).json().canManage).toBe(false);
    expect((await app.inject({ method: 'PUT', url: '/home/unit-default', payload: unitDefault })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/home/unit-default' })).statusCode).toBe(403);
    expect(reader.saved).toEqual([]);
  });
});

describe('a named day of the court', () => {
  it('starts and ends at midnight in America/Bahia', () => {
    expect(namedDayBounds('2026-12-31')).toEqual({ start: new Date('2026-12-31T03:00:00.000Z'), end: new Date('2027-01-01T03:00:00.000Z') });
    expect(() => namedDayBounds('2026-13-01')).toThrow(TypeError);
  });
});

