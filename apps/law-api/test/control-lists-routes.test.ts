import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { LawControlList, LawPersonCustodies } from '@fokus/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { ControlListService, ControlRecordDuplicateError, ControlRecordInvalidError, normalizedFields, normalizedValues, registerControlListRoutes } from '../src/control-lists.js';
import { CustodyAlreadyActiveError, CustodyService, registerCustodyRoutes } from '../src/custodies.js';
import { topicsOf } from '../src/audit-text.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const cnj = '0000001-02.2026.8.05.0001';
const list: LawControlList = { id: 'list-1', name: 'Lista', description: null, source: 'manual', reviewDays: 90, alertDays: 15, reviewSector: null, report: null, fields: [], closeReasons: ['Término'], archived: false, counts: { active: 0, overdue: 0, upcoming: 0 } };
const input = { name: 'Lista', description: null, source: 'manual', reviewDays: 90, alertDays: 15, fields: [], closeReasons: ['Término'] };
const custodies: LawPersonCustodies = { personId: 'p1', fullName: 'Pessoa Fictícia', detained: true, situation: 'released', custodies: [], restrictedActive: true, reviewDays: null };
const pool = { query: vi.fn(), execute: vi.fn() } as unknown as Pool;

describe('rotas de listas de controle e prisões', () => {
  let app: FastifyInstance;
  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });
  const build = (permissions: AuthorizationSnapshot['permissions']) => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerControlListRoutes(app, pool);
    registerCustodyRoutes(app, pool, async () => ({ id: 'proc-1' }), (value) => value === cnj);
  };

  it('só a gestão do catálogo configura, e a leitura exige as três consultas', async () => {
    build(['work.read', 'process.read']);
    expect((await app.inject('/control-lists')).statusCode).toBe(403);
    await app.close();
    vi.spyOn(ControlListService.prototype, 'lists').mockResolvedValue([list]);
    build(['work.read', 'work.update', 'process.read', 'person.read']);
    expect((await app.inject('/control-lists')).json()).toEqual({ lists: [list] });
    expect((await app.inject({ method: 'POST', url: '/control-lists', payload: input })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/control-lists/list-1', payload: input })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/control-lists/list-1/archive' })).statusCode).toBe(403);
  });

  it('confere o corpo e traduz o conflito', async () => {
    vi.spyOn(ControlListService.prototype, 'include').mockRejectedValue(new ControlRecordDuplicateError());
    build(['work.update', 'process.read', 'person.read', 'work.catalog.manage']);
    const record = { cnj, personId: 'p1', baseOn: '2026-12-01', reason: 'Decisão', values: {} };
    const url = '/control-lists/list-1/records';
    expect((await app.inject({ method: 'POST', url, payload: { ...record, baseOn: '01/12/2026' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url, payload: { ...record, reason: '   ' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url, payload: { ...record, values: { '../x': 'a' } } })).statusCode).toBe(400);
    const taken = await app.inject({ method: 'POST', url, payload: record });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ error: 'control_record_already_active' });
    expect((await app.inject({ method: 'POST', url: '/control-lists', payload: { ...input, reviewDays: 0 } })).statusCode).toBe(400);
  });

  it('registra a prisão só com permissão de alterar o processo', async () => {
    vi.spyOn(CustodyService.prototype, 'read').mockResolvedValue(custodies);
    vi.spyOn(CustodyService.prototype, 'create').mockResolvedValueOnce().mockRejectedValueOnce(new CustodyAlreadyActiveError());
    const url = `/processes/${cnj}/people/p1/custodies`;
    const payload = { origin: 'process', type: 'preventive', startedOn: '2026-12-01' };
    build(['process.read', 'person.read']);
    expect((await app.inject(url)).json()).toEqual(custodies);
    expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(403);
    await app.close();
    build(['process.create', 'person.read']);
    expect((await app.inject({ method: 'POST', url, payload: { ...payload, type: 'civil' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url, payload })).json()).toEqual(custodies);
    expect((await app.inject({ method: 'POST', url, payload })).json()).toEqual({ error: 'custody_already_active' });
    expect((await app.inject({ method: 'POST', url: url.replace(cnj, '123'), payload })).json()).toEqual({ error: 'invalid_cnj' });
  });

  it('confere colunas, valores e o assunto da auditoria', () => {
    const fields = normalizedFields([{ label: ' Área ', type: 'option', options: ['A', 'B', 'A'] }, { label: 'Visto', type: 'boolean' }, { label: 'Dia', type: 'date' }], []);
    expect(fields.map(({ label, options }) => [label, options])).toEqual([['Área', ['A', 'B']], ['Visto', []], ['Dia', []]]);
    const [area, seen, date] = fields.map((field) => field.id) as [string, string, string];
    expect(normalizedValues(fields, { [area]: 'A', [seen]: false, [date]: '2026-02-28' })).toEqual({ [area]: 'A', [seen]: false, [date]: '2026-02-28' });
    for (const wrong of [{ [area]: 'C' }, { [seen]: 'sim' }, { [date]: '2026-02-30' }, { [date]: '1234-56-78' }, { desconhecida: 'x' }]) expect(() => normalizedValues(fields, wrong)).toThrow(ControlRecordInvalidError);
    expect(() => normalizedFields([{ id: area, label: 'Área', type: 'text' }], fields)).toThrow();
    expect(() => normalizedFields([{ label: 'A', type: 'text' }, { label: 'a', type: 'text' }], [])).toThrow();
    for (const action of ['work.control_list.created', 'work.control_list.record_closed']) expect(topicsOf(action)).toEqual(['expeditions']);
    for (const action of ['process.custody.ended', 'process.priority_applied']) expect(topicsOf(action)).toEqual(['processes']);
  });
});
