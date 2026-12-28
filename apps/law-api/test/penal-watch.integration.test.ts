import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthorizationService } from '../src/authorization.js';
import { createLawDatabase } from '../src/database.js';
import { PENAL_CATALOG, years } from '../src/penal-catalog.js';
import { unitCatalog } from '../src/penal-overrides.js';
import { articleOf } from '../src/penal-text.js';
import { PENAL_SOURCES, PenalChangeNotFoundError, PenalChangeService, PenalDecisionError, PenalWatcher, type SourceCode } from '../src/penal-watch.js';
import { PrescriptionNotifier } from '../src/prescription-notices.js';
import { unitToday } from '../src/unit-calendar.js';
import { unitTimeZones } from '../src/unit-time-zone.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Penal watch integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};

/** Páginas fictícias com todos os artigos acompanhados, sem pena, e o art. 155 do Código Penal como o teste quiser. */
const pageOf = (code: SourceCode, theft: string) => [...new Set([...PENAL_SOURCES[code].rules, ...PENAL_CATALOG.filter((item) => item.law === code).map(articleOf)])]
  .map((article) => `<p>Art. ${article}. ${code === 'cp' && article === '155' ? `Subtrair coisa alheia:</p><p>Pena - reclusão, de ${theft}, e multa.` : `Texto fictício ${article}.`}</p>`).join('');

integration('acompanhamento das leis penais', { timeout: 60_000 }, () => {
  let pool: Pool; let service: PenalChangeService; let today: string; let theft = 'um a seis anos'; let created = ''; let broken: SourceCode | null = null; let truncated = false;
  const watcher = () => new PenalWatcher(pool, async (url) => {
    const code = (Object.keys(PENAL_SOURCES) as SourceCode[]).find((item) => PENAL_SOURCES[item].url === url)!;
    if (code === broken) return new Response('fora do ar', { status: 503 });
    return new Response(new TextEncoder().encode(truncated && code === 'cp' ? '<p>Art. 1. Só isto.</p>' : pageOf(code, theft) + (created && code === 'cp' ? `<p>Art. 155-A. Fato novo:</p><p>Pena - detenção, de ${created}.</p>` : '')), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  const pending = async () => (await service.read(tenant)).changes.filter((change) => change.decision === null);

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    service = new PenalChangeService(pool); today = await unitToday(pool, tenant);
  });
  afterAll(async () => pool?.end());

  it('a primeira leitura guarda o texto e, sem diferença, não propõe nada', async () => {
    expect((await service.read(tenant)).sources.every((source) => source.checkedAt === null && !source.failing)).toBe(true);
    expect(await watcher().run()).toBe(0);
    expect((await service.read(tenant)).sources.every((source) => source.checkedAt !== null)).toBe(true);
    expect(await watcher().runIfStale()).toBe(0);
  });

  it('página fora do ar ou incompleta não apaga a leitura boa nem vira mudança', async () => {
    broken = 'drogas'; truncated = true;
    await expect(watcher().run()).rejects.toThrow(/cp: página incompleta.*drogas: a fonte respondeu 503/);
    broken = null; truncated = false;
    expect(await pending()).toEqual([]);
    const { sources } = await service.read(tenant, Date.now() + 4 * 86_400_000);
    expect(sources.every((source) => source.failing)).toBe(true);
  });

  it('propõe a pena lida no texto novo, uma vez só', async () => {
    theft = 'dois a sete anos';
    expect(await watcher().run()).toBe(1); expect(await watcher().run()).toBe(0);
    const [change] = await pending();
    expect(change).toMatchObject({ article: '155', kind: 'penalty', law: 'Código Penal' });
    expect(change!.provisions.find((item) => item.code === 'cp-155')).toMatchObject({ currentMaxDays: years(6), minDays: years(2), maxDays: years(7), read: true });
    expect(change!.provisions.find((item) => item.code === 'cp-155-p-1')).toMatchObject({ read: false, maxDays: years(9) });
  });

  it('avisa a chefia uma vez e só muda a conta depois da confirmação', async () => {
    const notifier = new PrescriptionNotifier(pool, new AuthorizationService(pool, 'sem-cpf-neste-teste')); const zone = await unitTimeZones(pool).zoneOf(tenant);
    expect(await notifier.runInZone(zone)).toBeGreaterThan(0); expect(await notifier.runInZone(zone)).toBe(0);
    expect((await unitCatalog(pool, tenant)).find('cp-155')!.versions).toHaveLength(2);
    const [change] = await pending();
    const versions = [{ code: 'cp-155', name: 'Furto simples', minDays: years(2), maxDays: years(7) }];
    for (const wrong of [{ effectiveOn: null }, { effectiveOn: '2999-01-01' }, { effectiveOn: '2026-05-04' }, { by: ' ' }, { versions: [] }, { versions: [{ ...versions[0]!, code: 'cp-157' }] }, { versions: [{ ...versions[0]!, minDays: years(8) }] }]) {
      await expect(service.decide(lead, change!.id, { decision: 'applied', effectiveOn: today, by: 'Lei fictícia', versions, ...wrong }, today)).rejects.toBeInstanceOf(PenalDecisionError);
    }
    await service.decide(lead, change!.id, { decision: 'applied', effectiveOn: today, by: 'Lei fictícia', versions }, today);
    expect((await unitCatalog(pool, tenant)).find('cp-155')!.versions.at(-1)).toMatchObject({ from: today, max: years(7), by: 'Lei fictícia' });
    expect((await unitCatalog(pool, { organizationId: 'other-org', unitId: 'other-unit' })).find('cp-155')!.versions).toHaveLength(2);
    expect(await pending()).toEqual([]);
  });

  it('desfazer é decidir de novo, e a auditoria guarda as duas decisões', async () => {
    const change = (await service.read(tenant)).changes[0]!;
    await service.decide(lead, change.id, { decision: 'dismissed', effectiveOn: null, by: null, versions: [] }, today);
    expect((await unitCatalog(pool, tenant)).find('cp-155')!.versions).toHaveLength(2);
    await expect(service.decide(lead, 'nao-existe', { decision: 'dismissed', effectiveOn: null, by: null, versions: [] }, today)).rejects.toBeInstanceOf(PenalChangeNotFoundError);
    const [events] = await pool.execute<Array<RowDataPacket & { data: { changes: unknown } }>>("SELECT event_data AS data FROM law_audit_events WHERE action_code = 'unit.policy.penal_change_decided' AND resource_id = ? ORDER BY occurred_at", [change.id]);
    expect(events.map((event) => event.data.changes)).toEqual([{ decision: { from: null, to: 'applied' } }, { decision: { from: 'applied', to: 'dismissed' } }]);
  });

  it('artigo criado por lei nova segue acompanhado depois de confirmado', async () => {
    const decide = (id: string, name: string, max: number, effectiveOn: string) => service.decide(lead, id, { decision: 'applied', effectiveOn, by: 'Lei fictícia', versions: [{ code: 'cp-155-a', name, minDays: years(1), maxDays: years(max) }] }, today);
    created = 'um a dois anos'; expect(await watcher().run()).toBe(1);
    const [first] = await pending(); expect(first).toMatchObject({ article: '155-A', kind: 'new', provisions: [{ code: 'cp-155-a', name: '', currentMaxDays: null, maxDays: years(2) }] });
    created = 'um a três anos'; expect(await watcher().run()).toBe(1);
    // Sem o artigo confirmado, a mudança seguinte ainda pode criá-lo, já com a pena atual.
    expect((await pending()).find((change) => change.kind === 'penalty')).toMatchObject({ provisions: [{ name: '', currentMaxDays: null, maxDays: years(3) }] });
    await decide(first!.id, 'Fato novo', 2, '2026-06-01');
    const [second] = await pending(); expect(second).toMatchObject({ kind: 'penalty', provisions: [{ name: 'Fato novo', currentMaxDays: years(2), maxDays: years(3), read: true }] });
    await expect(decide(second!.id, 'Fato novo', 3, '2026-06-01')).rejects.toBeInstanceOf(PenalDecisionError);
    await decide(second!.id, 'Fato novo', 3, today); await decide(second!.id, 'Fato novo', 3, today);
    // A ordem das confirmações não importa: a mais antiga continua à espera depois da mais nova.
    await service.decide(lead, first!.id, { decision: 'dismissed', effectiveOn: null, by: null, versions: [] }, today); await decide(first!.id, 'Fato novo', 2, '2026-06-01');
    expect((await unitCatalog(pool, tenant)).find('cp-155-a')!.versions.map((version) => version.max)).toEqual([years(2), years(3)]);
    expect(await pending()).toEqual([]);
  });

  it('proposta que perdeu o sentido não esconde a que espera decisão', async () => {
    const insert = `INSERT INTO law_penal_changes (change_id, source_code, article, change_kind, after_text, fingerprint, detected_at) VALUES (?, 'cp', '155', ?, ?, ?, ?)`;
    await pool.execute(insert, ['espera', 'text', 'Art. 155. Texto fictício.', 'f'.repeat(64), new Date('2026-01-01T12:00:00Z')]);
    for (let index = 0; index < 101; index += 1) await pool.execute(insert, [`superada-${index}`, 'new', 'Pena - reclusão, de um a seis anos.', String(index).padStart(64, '0'), new Date('2026-02-01T12:00:00Z')]);
    expect((await pending()).map((change) => change.id)).toEqual(['espera']);
  });
});
