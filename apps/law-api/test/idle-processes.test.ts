import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { LawAlertLimits } from '@fokus/contracts';
import type { Pool } from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_LIMITS, registerAlertLimitRoutes } from '../src/alert-limits.js';
import type { AuthorizationSnapshot } from '../src/authorization.js';
import { countIdle, idleLevel, idleOf, matchesIdle, movementTreeOf, registerJudicialActRoute, type IdleEntry, type IdleSource } from '../src/idle-processes.js';
import { ProcessListService, summarizeProcesses } from '../src/processes.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

// Recorte da tabela de movimentos do CNJ, com um ciclo de propósito (900 ↔ 901).
const tree = movementTreeOf([
  { code: 1, parentCode: null }, { code: 3, parentCode: 1 }, { code: 11009, parentCode: 1 }, { code: 193, parentCode: 1 },
  { code: 11010, parentCode: 11009 }, { code: 353, parentCode: 3 }, { code: 25, parentCode: 3 }, { code: 12098, parentCode: 25 }, { code: 219, parentCode: 193 },
  { code: 48, parentCode: 14 }, { code: 14974, parentCode: 48 }, { code: 14975, parentCode: 14974 }, { code: 51, parentCode: 48 }, { code: 85, parentCode: 48 },
  { code: 900, parentCode: 901 }, { code: 901, parentCode: 900 },
]);
const today = '2026-12-28';
const context = { tree, limits: DEFAULT_ALERT_LIMITS, today, zone: 'America/Bahia' };
const daysAgo = (days: number) => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const entry = (days: number, title: string, code: number | null = null): IdleEntry => ({ date: daysAgo(days), title, code });
const idle = (entries: IdleEntry[], more: Partial<IdleSource> = {}) => idleOf({ manualSituation: null, manualAct: null, entries, ...more }, context);

describe('processos parados: último ato do juiz', () => {
  it('conta do último despacho, decisão ou sentença, reconhecidos pelo código do CNJ, e ignora atos da secretaria', () => {
    expect(idle([entry(5, 'Petição', 85), entry(10, 'Conclusão', 51), entry(72, 'Mero expediente', 11010), entry(200, 'Procedência', 219)]))
      .toEqual({ state: 'counted', days: 72, since: daysAgo(72), act: 'Mero expediente', basis: 'datajud', level: 'attention', mark: 60, pause: null });
  });
  it('sem código, usa o título, e não confunde a peça da secretaria que cita o ato', () => {
    expect(idle([entry(3, 'Conclusos para despacho'), entry(4, 'Juntada de decisão'), entry(5, 'Publicada a sentença'), entry(65, 'Proferida decisão')])).toMatchObject({ days: 65, level: 'attention' });
  });
  it('sem nenhum ato, conta do andamento mais antigo e diz de onde veio a data', () => {
    expect(idle([entry(20, 'Petição', 85), entry(130, 'Distribuição')])).toMatchObject({ days: 130, basis: 'first_movement', act: null, level: 'official' });
  });
  it('sem informação alguma, o estado é desconhecido, nunca em dia', () => {
    expect(idle([])).toEqual({ state: 'unknown', days: null, since: null, act: null, basis: null, level: null, mark: null, pause: null });
    expect(idle([{ date: null, title: 'Despacho' }]).state).toBe('unknown');
  });
  it('o ato registrado pela unidade vale quando é o mais recente', () => {
    const manualAct = { on: daysAgo(10), kind: 'decision' as const };
    expect(idle([entry(110, 'Decisão', 3)], { manualAct })).toMatchObject({ days: 10, act: 'Decisão', basis: 'manual', level: null });
    expect(idle([entry(2, 'Mero expediente', 11010)], { manualAct })).toMatchObject({ days: 2, basis: 'datajud' });
    expect(idle([], { manualAct: { on: daysAgo(101), kind: 'order' } })).toMatchObject({ days: 101, level: 'over', mark: 100 });
  });
  it('o dia do ato sai do fuso da unidade', () => {
    expect(idle([{ date: daysAgo(60), at: `${daysAgo(60)}T02:00:00.000Z`, code: 11010, title: 'Mero expediente' }]).days).toBe(61);
  });
});

describe('processos parados: pausas', () => {
  it('a suspensão continua valendo depois de uma petição, e termina com o levantamento', () => {
    const suspended = [entry(300, 'Por réu citado por edital', 12098)];
    expect(idle([entry(5, 'Petição', 85), ...suspended])).toMatchObject({ state: 'paused', pause: 'suspended', level: null, days: 300 });
    expect(idle([entry(5, 'Petição', 85), entry(20, 'Por julgamento definitivo', 14975), ...suspended])).toMatchObject({ state: 'counted', level: 'official' });
  });
  it('reconhece arquivamento e recurso, e não trata remessa ao Ministério Público como recurso', () => {
    expect(idle([entry(5, 'Arquivamento definitivo')])).toMatchObject({ state: 'paused', pause: 'archived' });
    expect(idle([entry(5, 'Remetidos os autos em grau de recurso ao Tribunal')])).toMatchObject({ state: 'paused', pause: 'appeal' });
    expect(idle([entry(5, 'Remetidos os autos ao Ministério Público'), entry(95, 'Decisão', 3)])).toMatchObject({ state: 'counted', level: 'near' });
    expect(idle([entry(5, 'Suspensão do prazo'), entry(95, 'Decisão', 3)]).state).toBe('counted');
  });
  it('a situação escolhida pela unidade prevalece sobre os andamentos', () => {
    expect(idle([entry(95, 'Decisão', 3)], { manualSituation: 'Suspenso' })).toMatchObject({ state: 'paused', pause: 'suspended' });
    expect(idle([entry(95, 'Por réu citado por edital', 12098)], { manualSituation: 'Em andamento' })).toMatchObject({ state: 'counted', level: 'near' });
  });
});

describe('processos parados: faixas', () => {
  it('passa de 60, chega perto de 100, passa de 100 e passa de 120', () => {
    const levels = [60, 61, 89, 90, 100, 101, 120, 121].map((days) => idleLevel(days, DEFAULT_ALERT_LIMITS).level);
    expect(levels).toEqual([null, 'attention', 'attention', 'near', 'near', 'over', 'over', 'official']);
  });
  it('segue os prazos que a unidade definiu', () => {
    const limits: LawAlertLimits = { idle_attention: 30, idle_near: 40, idle_over: 45, idle_official: 90 };
    expect([31, 40, 46, 91].map((days) => idleLevel(days, limits))).toEqual([
      { level: 'attention', mark: 30 }, { level: 'near', mark: 45 }, { level: 'over', mark: 45 }, { level: 'official', mark: 90 },
    ]);
  });
  it('o filtro e a contagem usam o mesmo critério', () => {
    const items = [idle([entry(70, 'Decisão', 3)]), idle([entry(95, 'Decisão', 3)]), idle([entry(105, 'Decisão', 3)]), idle([entry(130, 'Decisão', 3)]), idle([]), idle([entry(1, 'Arquivamento')])];
    expect(countIdle(items)).toEqual({ attention: 4, near: 1, over: 2, official: 1, paused: 1, unknown: 1 });
    expect(matchesIdle(items[2]!, 'near')).toBe(false);
  });
});

const session = { issuer: 'https://cloud.synthetic.test', subject: 'lead', tenant: { organizationId: 'synthetic-org', unitId: 'synthetic-unit' } } as LawSession;
type Reply = (sql: string, values: unknown[]) => unknown[] | undefined;
function fakePool(reply: Reply) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const execute = async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return [reply(sql, values) ?? (sql.trimStart().startsWith('SELECT') ? [] : { affectedRows: 1 }), []]; };
  const connection = { execute, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined };
  return { pool: { execute, getConnection: async () => connection } as unknown as Pool, calls };
}
const row = (id: string, days: number | null, more: object = {}) => ({
  processId: id, cnjDigits: '00000010020268050001', className: null, confidentialityLevel: 0, createdAt: '2026-01-01T00:00:00Z', manualSituation: null, subjectNames: null,
  lastConsultedAt: null, lastConsultedSource: null, hasNews: 0, datajudEntries: days === null ? null : JSON.stringify([{ date: new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10), title: 'Proferida decisão' }]), ...more,
});

describe('Acervo e painel', () => {
  it('com o filtro de parados, a lista vira fila, sem LIMIT no SQL, com total e página do recorte', async () => {
    const { pool, calls } = fakePool((sql) => (sql.includes('SELECT p.process_id AS processId') ? [row('a', 70), row('b', 5), row('c', 150), row('d', null), row('e', 110)] : undefined));
    const list = await new ProcessListService(pool).list(session, 'lead', { limit: 2, idle: 'attention' });
    expect(list.processes.map((item) => item.id)).toEqual(['c', 'e']);
    expect(list).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(calls.find((call) => call.sql.includes('SELECT p.process_id AS processId'))!.sql).not.toContain('LIMIT 2');
    expect((await new ProcessListService(pool).list(session, 'lead', { limit: 50, idle: 'unknown' })).processes.map((item) => item.id)).toEqual(['d']);
  });
  it('o processo com o ato registrado à mão sai da lista de parados', async () => {
    const { pool } = fakePool((sql) => (sql.includes('SELECT p.process_id AS processId') ? [row('a', 150, { manualActOn: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), manualActKind: 'order' })] : undefined));
    expect((await new ProcessListService(pool).list(session, 'lead', { limit: 50, idle: 'attention' })).total).toBe(0);
  });
  it('o resumo conta só as linhas do filtro', () => {
    const summary = summarizeProcesses([row('a', null, { className: 'X' }), row('b', null)] as never, new Date(), { class: 'X' }, context);
    expect(summary.idle).toEqual({ attention: 0, near: 0, over: 0, official: 0, paused: 0, unknown: 1 });
  });
});

describe('rotas', () => {
  let app: FastifyInstance;
  afterEach(async () => app.close());
  const build = async (permissions: AuthorizationSnapshot['permissions'], reply: Reply = () => undefined) => {
    app = buildRouteTestApp({ session, authorization: syntheticAuthorization(permissions, { role: 'lead', roles: ['lead'], moduleEnabled: true }) });
    const db = fakePool(reply);
    registerAlertLimitRoutes(app, db.pool);
    registerJudicialActRoute(app, db.pool, async (_session, _role, cnj) => (cnj === 'existe' ? { id: 'p1' } : null), (cnj) => cnj !== 'invalido');
    await app.ready();
    return db;
  };
  const writes = (calls: Array<{ sql: string }>) => calls.filter((call) => /^\s*(INSERT|DELETE|UPDATE)/.test(call.sql));

  it('lê os prazos padrão e diz se a pessoa pode alterá-los', async () => {
    await build(['process.read']);
    const response = await app.inject({ method: 'GET', url: '/unit/alert-limits' });
    expect(response.json()).toEqual({ limits: { idle_attention: 60, idle_near: 90, idle_over: 100, idle_official: 120, prescription_last: 90, prescription_high: 180, prescription_medium: 365 }, canManage: false });
  });
  it('só quem tem a permissão altera, e a auditoria guarda o antes e o depois', async () => {
    const limits = { ...DEFAULT_ALERT_LIMITS, idle_over: 110 };
    await build(['process.read']);
    expect((await app.inject({ method: 'PUT', url: '/unit/alert-limits', payload: { limits } })).statusCode).toBe(403);
    await app.close();
    const db = await build(['process.read', 'process.alerts.manage']);
    expect((await app.inject({ method: 'PUT', url: '/unit/alert-limits', payload: { limits } })).statusCode).toBe(200);
    expect(writes(db.calls).filter((call) => call.sql.includes('law_unit_alert_limits'))).toHaveLength(1);
    const audit = db.calls.find((call) => call.sql.includes('INTO law_audit_events'))!;
    expect(audit.values[5]).toBe('unit.policy.alert_limits_changed');
    expect(JSON.parse(String(audit.values[8])).changes).toEqual({ idle_over: { from: 100, to: 110 } });
  });
  it('recusa prazos fora de ordem, ausentes, zerados ou em texto, sem gravar', async () => {
    const db = await build(['process.read', 'process.alerts.manage']);
    const put = async (limits: object) => (await app.inject({ method: 'PUT', url: '/unit/alert-limits', payload: { limits } })).statusCode;
    expect(await put({ ...DEFAULT_ALERT_LIMITS, idle_near: 100 })).toBe(422);
    expect(await put({ idle_attention: 60 })).toBe(400);
    expect(await put({ ...DEFAULT_ALERT_LIMITS, idle_attention: 0 })).toBe(400);
    expect(await put({ ...DEFAULT_ALERT_LIMITS, idle_attention: 'sessenta' })).toBe(400);
    expect(writes(db.calls)).toEqual([]);
  });
  it('registra o ato do juiz, recusa data futura, processo inexistente e corpo inválido', async () => {
    const db = await build(['process.create']);
    const put = async (cnj: string, act: unknown) => (await app.inject({ method: 'PUT', url: `/processes/${cnj}/judicial-act`, payload: { act } })).statusCode;
    expect(await put('existe', { on: '2999-01-01', kind: 'order' })).toBe(422);
    expect(await put('invalido', null)).toBe(422);
    expect(await put('outro', null)).toBe(404);
    expect(await put('existe', { on: '2026-12-01', kind: 'outro' })).toBe(400);
    expect(await put('existe', { on: '01/12/2026', kind: 'order' })).toBe(400);
    expect(writes(db.calls)).toEqual([]);
    expect(await put('existe', { on: '2026-12-01', kind: 'order' })).toBe(204);
    expect(writes(db.calls).map((call) => call.sql.match(/law_\w+/)![0])).toEqual(['law_process_judicial_acts', 'law_audit_events']);
  });
  it('quem não cadastra processo não registra o ato', async () => {
    await build(['process.read']);
    expect((await app.inject({ method: 'PUT', url: '/processes/existe/judicial-act', payload: { act: null } })).statusCode).toBe(403);
  });
});
