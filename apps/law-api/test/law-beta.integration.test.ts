import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLawDatabase } from '../src/database.js';
import { BetaReminder, betaPeriod, recordCheckin, replaceBetaUnits } from '../src/law-beta.js';

const integration = process.env.LAW_MYSQL_INTEGRATION === '1' ? describe : describe.skip;
const issuer = 'https://cloud.synthetic.test';
const zone = 'America/Bahia';

integration('período beta no MySQL', { timeout: 30_000 }, () => {
  let pool: Pool;
  const unit = { organizationId: `beta-${randomUUID().slice(0, 8)}`, unitId: 'vara-1' };
  const member = (subject: string) => ({ issuer, subject, ...unit });
  const reminded = async () => {
    const [rows] = await pool.execute<Array<RowDataPacket & { subject: string; dedupe: string }>>(`SELECT recipient_subject AS subject, dedupe_key AS dedupe FROM law_system_notices
      WHERE organization_id = ? AND notice_type = 'beta_reminder' ORDER BY dedupe_key, recipient_subject`, [unit.organizationId]);
    return rows.map(({ subject, dedupe }) => `${subject} ${dedupe}`);
  };

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    await pool.execute("INSERT INTO law_organizations (organization_id, display_name, status) VALUES (?, 'Comarca Sintética', 'active')", [unit.organizationId]);
    await pool.execute("INSERT INTO law_units (organization_id, unit_id, display_name, status) VALUES (?, ?, 'Vara Sintética', 'active')", [unit.organizationId, unit.unitId]);
    for (const [subject, status, since] of [['USR_ANTIGA', 'active', '2026-12-01'], ['USR_NOVA', 'active', '2027-01-04'], ['USR_SUSPENSA', 'suspended', '2026-12-01']]) {
      await pool.execute(`INSERT INTO law_user_unit_assignments (issuer, subject, organization_id, unit_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [issuer, subject, unit.organizationId, unit.unitId, status, `${since} 12:00:00`]);
    }
  });
  afterAll(async () => {
    await replaceBetaUnits(pool, []);
    await pool.execute('DELETE FROM law_user_unit_assignments WHERE organization_id = ?', [unit.organizationId]);
    await pool?.end();
  });

  it('mostra o período só entre o primeiro e o último dia, e a lista nova substitui a antiga', async () => {
    await replaceBetaUnits(pool, [{ ...unit, startsOn: '2026-12-29', endsOn: '2027-03-29' }]);
    expect(await betaPeriod(pool, unit, '2026-12-28')).toBeNull();
    expect(await betaPeriod(pool, unit, '2026-12-29')).toEqual({ startsOn: '2026-12-29', endsOn: '2027-03-29', daysLeft: 90 });
    expect((await betaPeriod(pool, unit, '2027-03-29'))?.daysLeft).toBe(0);
    expect(await betaPeriod(pool, unit, '2027-03-30')).toBeNull();
    await replaceBetaUnits(pool, []);
    expect(await betaPeriod(pool, unit, '2026-12-29')).toBeNull();
  });

  it('lembra uma vez por quinzena quem já usa há uma semana e não opinou', async () => {
    await replaceBetaUnits(pool, [{ ...unit, startsOn: '2026-12-29', endsOn: '2027-03-29' }]);
    const reminder = new BetaReminder(pool);
    await reminder.runInZone(zone, new Date('2027-01-04T10:00:00Z'));
    expect(await reminded()).toEqual([]);
    for (const day of ['2027-01-05', '2027-01-06', '2027-01-10', '2027-01-11']) await reminder.runInZone(zone, new Date(`${day}T10:00:00Z`));
    expect(await reminded()).toEqual(['USR_ANTIGA beta:2027-01-05', 'USR_NOVA beta:2027-01-11']);

    // A opinião do dia 8 adia o lembrete para o dia 22, e o seguinte só vem outra quinzena depois.
    await recordCheckin(pool, member('USR_ANTIGA'));
    await pool.execute("UPDATE law_beta_checkins SET checked_at = '2027-01-08 12:00:00' WHERE subject = 'USR_ANTIGA' AND organization_id = ?", [unit.organizationId]);
    for (const day of ['2027-01-19', '2027-01-21', '2027-01-22', '2027-01-23', '2027-01-24', '2027-01-25', '2027-02-04']) await reminder.runInZone(zone, new Date(`${day}T10:00:00Z`));
    expect(await reminded()).toEqual(['USR_ANTIGA beta:2027-01-05', 'USR_NOVA beta:2027-01-11', 'USR_ANTIGA beta:2027-01-22', 'USR_NOVA beta:2027-01-25']);
  });
});
