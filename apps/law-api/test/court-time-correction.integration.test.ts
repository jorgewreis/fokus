import type { LawSession } from '@fokus/auth';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { correctCourtTimesOnce } from '../src/court-time-correction.js';
import { createLawDatabase } from '../src/database.js';
import { ProcessService } from '../src/processes.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Court time correction integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const tenant = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const lead: LawSession = {
  issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic', cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
  mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant,
};
const syntheticCnj = (sequence: string) =>
  `${sequence}-${String(98n - (BigInt(`${sequence}2026805000100`) % 97n)).padStart(2, '0')}.2026.8.05.0001`;

integration('correção única dos horários do DataJud', { timeout: 30_000 }, () => {
  let pool: Pool;
  beforeAll(() => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
  });
  afterAll(async () => pool?.end());

  it('acerta a hora no fuso da unidade, tira a meia-noite sem hora, leva junto os vínculos e roda uma vez só', async () => {
    await pool.query('DELETE FROM law_court_time_correction_runs');
    const { process } = await new ProcessService(pool).createOrReuse(lead, 'lead', { cnj: syntheticCnj('9700291'), confidentialityLevel: 0 });
    const scope = [tenant.organizationId, tenant.unitId];
    const stored = [
      { date: '2026-12-10', at: '2026-12-10T14:00:00.000Z', code: 51, title: 'Conclusão' },
      { date: '2026-12-10', at: '2026-12-10T17:00:00.000Z', code: 51, title: 'Conclusão' },
      { date: '2026-12-09', at: '2026-12-09T00:00:00.000Z', code: 60, title: 'Expedição' },
      { date: '2026-12-08', at: null, code: null, title: 'Sem hora' }];
    await pool.execute(`INSERT INTO law_court_consultations (organization_id, unit_id, process_id, source, status, consulted_at, requested_by_issuer, requested_by_subject, result_entries, result_hash)
      VALUES (?, ?, ?, 'datajud', 'done', CURRENT_TIMESTAMP(3), ?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = 'done', result_entries = VALUES(result_entries), result_hash = VALUES(result_hash)`,
    [...scope, process.id, lead.issuer, lead.subject, JSON.stringify(stored), 'b'.repeat(64)]);
    const [items] = await pool.execute<RowDataPacket[]>('SELECT * FROM law_work_items WHERE organization_id = ? AND unit_id = ? LIMIT 1', scope);
    // A quarta e a quinta são o mesmo andamento, com e sem a meia-noite na chave.
    const copies = ['court-time-1', 'court-time-2', 'court-time-3', 'court-time-4', 'court-time-5'];
    const linked = [...stored.slice(0, 3), { code: 61, at: '2026-12-07' }, { code: 61, at: '2026-12-07T00:00:00.000Z' }];
    for (const [index, id] of copies.entries()) {
      const source = items[0]!;
      const columns = ['organization_id', 'unit_id', 'space_id', 'item_type_id', 'workflow_id', 'state_id', 'title', 'confidentiality_level'];
      await pool.execute(`INSERT INTO law_work_items (work_item_id, process_id, ${columns.join(', ')}) VALUES (?, ?, ${columns.map(() => '?').join(', ')})`, [id, process.id, ...columns.map((column) => source[column])]);
      const { code, at } = linked[index]!;
      await pool.execute(`INSERT INTO law_task_movement_links (organization_id, unit_id, space_id, work_item_id, process_id, movement_key, movement_code, movement_at, linked_by_issuer, linked_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, source.space_id, id, process.id, `${code}:${at}`, code, at, lead.issuer, lead.subject]);
    }
    await pool.execute(`INSERT INTO law_expedition_movements (organization_id, unit_id, space_id, expedition_id, process_id, movement_key, movement_code, movement_at, movement_title)
      VALUES (?, ?, ?, ?, ?, ?, 51, ?, 'Conclusão')`, [...scope, items[0]!.space_id, copies[0]!, process.id, '51:2026-12-10T14:00:00.000Z', '2026-12-10T14:00:00.000Z']);

    expect(await correctCourtTimesOnce(pool)).toMatchObject({ applied: true, links: 4 });
    const read = async () => {
      const [consulted] = await pool.execute<RowDataPacket[]>("SELECT result_entries AS entries, result_hash AS hash, has_news AS news FROM law_court_consultations WHERE process_id = ? AND source = 'datajud'", [process.id]);
      const [links] = await pool.execute<RowDataPacket[]>('SELECT movement_key AS `key`, movement_at AS at FROM law_task_movement_links WHERE process_id = ? ORDER BY work_item_id', [process.id]);
      const [origins] = await pool.execute<RowDataPacket[]>('SELECT movement_key AS `key` FROM law_expedition_movements WHERE process_id = ?', [process.id]);
      return { consulted: consulted[0]!, links: links.map(({ key, at }) => [key, at]), origins: origins.map(({ key }) => key) };
    };
    const corrected = await read();
    expect(corrected.consulted.entries.map((entry: { at: string | null }) => entry.at)).toEqual(['2026-12-10T17:00:00.000Z', '2026-12-10T20:00:00.000Z', null, null]);
    expect(corrected.consulted).toMatchObject({ hash: 'b'.repeat(64), news: 0 });
    expect(corrected.links).toEqual([['51:2026-12-10T17:00:00.000Z', '2026-12-10T17:00:00.000Z'], ['51:2026-12-10T20:00:00.000Z', '2026-12-10T20:00:00.000Z'], ['60:2026-12-09', '2026-12-09'],
      ['61:2026-12-07', '2026-12-07'], ['61:2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z']]);
    expect(corrected.origins).toEqual(['51:2026-12-10T17:00:00.000Z']);

    expect(await correctCourtTimesOnce(pool)).toEqual({ applied: false, consultations: 0, links: 0 });
    expect(await read()).toEqual(corrected);
  });
});
