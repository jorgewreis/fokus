import type { LawBetaPeriod } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { emit, type NoticeRecipient } from './domain-events.js';
import { activeUnitsIn, addCivilDays, civilDaysBetween, zonedDay, zonedDayStart } from './unit-time-zone.js';

/**
 * Período beta das unidades (Jorge, 29/12/2026). Quem participa é decidido no backoffice do Fokus Cloud; aqui fica a cópia que acende o
 * destaque do menu e o lembrete quinzenal para a pessoa dizer o que está achando.
 */
type Queryable = Pick<Pool, 'execute'>;
type Unit = { organizationId: string; unitId: string };
export type BetaUnit = Unit & { startsOn: string; endsOn: string };

/** O primeiro lembrete espera uma semana de uso; os seguintes, uma quinzena desde o anterior ou desde a última opinião. */
export const FIRST_REMINDER_DAYS = 7;
export const REMINDER_EVERY_DAYS = 14;

const day = (value: Date | string): string => (value instanceof Date ? value.toISOString() : value).slice(0, 10);

/** O período em curso no dia dado, ou nulo antes do início e depois do fim. */
export async function betaPeriod(db: Queryable, unit: Unit, today: string): Promise<LawBetaPeriod | null> {
  const [rows] = await db.execute<Array<RowDataPacket & { startsOn: Date | string; endsOn: Date | string }>>(
    'SELECT starts_on AS startsOn, ends_on AS endsOn FROM law_beta_units WHERE organization_id = ? AND unit_id = ? AND starts_on <= ? AND ends_on >= ?',
    [unit.organizationId, unit.unitId, today, today]);
  const [row] = rows;
  return row ? { startsOn: day(row.startsOn), endsOn: day(row.endsOn), daysLeft: civilDaysBetween(today, day(row.endsOn)) } : null;
}

/** Troca a lista inteira pela do Cloud, numa transação só: quem saiu do beta perde o destaque na mesma hora. */
export async function replaceBetaUnits(pool: Pool, units: readonly BetaUnit[]): Promise<void> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('DELETE FROM law_beta_units');
    for (const unit of units) {
      await connection.execute('REPLACE INTO law_beta_units (organization_id, unit_id, starts_on, ends_on) VALUES (?, ?, ?, ?)', [unit.organizationId, unit.unitId, unit.startsOn, unit.endsOn]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/** A opinião foi enviada ao Cloud: o próximo lembrete conta a partir daqui. */
export async function recordCheckin(db: Queryable, member: NoticeRecipient & Unit): Promise<void> {
  await db.execute(`INSERT INTO law_beta_checkins (issuer, subject, organization_id, unit_id) VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE checked_at = CURRENT_TIMESTAMP(3)`, [member.issuer, member.subject, member.organizationId, member.unitId]);
}

/** A chave leva o dia do lembrete: ordena por data e mostra há quanto tempo a pessoa recebeu o último. */
const reminderKey = (today: string): string => `beta:${today}`;

/** Lembrete quinzenal a quem usa o Law numa unidade em período beta. Quem opinou há menos de uma quinzena não o recebe. */
export class BetaReminder {
  constructor(private readonly pool: Pool) {}

  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    const today = zonedDay(now, zone);
    let created = 0;
    for (const { organizationId, unitId } of await activeUnitsIn(this.pool, zone)) {
      const period = await betaPeriod(this.pool, { organizationId, unitId }, today);
      if (!period || civilDaysBetween(period.startsOn, today) < FIRST_REMINDER_DAYS) continue;
      const since = (days: number) => zonedDayStart(addCivilDays(today, -days), zone);
      // Quem entrou na unidade há menos de uma semana ainda não tem o que contar.
      const [recipients] = await this.pool.execute<Array<RowDataPacket & NoticeRecipient>>(`SELECT a.issuer, a.subject FROM law_user_unit_assignments AS a
        LEFT JOIN law_beta_checkins AS c ON c.issuer = a.issuer AND c.subject = a.subject AND c.organization_id = a.organization_id AND c.unit_id = a.unit_id
        WHERE a.organization_id = ? AND a.unit_id = ? AND a.status = 'active' AND (a.access_ends_at_ms IS NULL OR a.access_ends_at_ms > ?)
          AND a.created_at < ? AND (c.checked_at IS NULL OR c.checked_at < ?)
          AND NOT EXISTS (SELECT 1 FROM law_system_notices AS n WHERE n.organization_id = a.organization_id AND n.unit_id = a.unit_id
            AND n.recipient_issuer = a.issuer AND n.recipient_subject = a.subject AND n.dedupe_key LIKE 'beta:%' AND n.dedupe_key > ?)`,
      [organizationId, unitId, now.getTime(), since(FIRST_REMINDER_DAYS - 1), since(REMINDER_EVERY_DAYS - 1), reminderKey(addCivilDays(today, -REMINDER_EVERY_DAYS))]);
      created += await emit(this.pool, { type: 'beta_reminder', organizationId, unitId, recipients, link: '/sugestoes', dedupeKey: reminderKey(today),
        title: 'O que você está achando do Fokus Law? Conte com um toque ou envie uma sugestão.' });
    }
    return created;
  }
}
