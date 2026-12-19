import type { Pool, RowDataPacket } from 'mysql2/promise';
import { emit } from './domain-events.js';
import { activeUnitsIn, addCivilDays, civilDaysBetween, zonedDay } from './unit-time-zone.js';

/**
 * Avisos de vencimento da lotação (REI-845, E3, Decisão 4). Uma vez por dia, no fuso de cada unidade: aos 30, 7 e 1 dia do
 * último dia de validade, aviso à pessoa e aos administradores da unidade; no dia seguinte ao último dia, aviso de suspensão
 * aos administradores. Os avisos vão para a central (REI-840), que os entrega no sino e por e-mail conforme a preferência.
 * O título não leva o nome de ninguém (regra da central): o administrador vê quem é na tela de Usuários, que mostra a validade.
 * A chave de deduplicação inclui a data de validade: renovar a lotação gera avisos novos para a nova data.
 */
export const ACCESS_EXPIRY_NOTICE_DAYS = [30, 7, 1] as const;

const brDate = (day: string): string => day.split('-').reverse().join('/');
const inDays = (days: number): string => (days === 1 ? 'amanhã' : `em ${days} dias`);

type ExpiringRow = RowDataPacket & { issuer: string; subject: string; validUntil: string };

export class AccessExpiryNotifier {
  constructor(private readonly pool: Pool) {}

  /** Devolve quantos avisos novos foram gravados. Rodar de novo no mesmo dia não repete avisos. */
  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    const today = zonedDay(now, zone);
    const ahead = ACCESS_EXPIRY_NOTICE_DAYS.map((days) => addCivilDays(today, days));
    const yesterday = addCivilDays(today, -1);
    let created = 0;
    for (const unit of await activeUnitsIn(this.pool, zone)) {
      const [rows] = await this.pool.execute<ExpiringRow[]>(`SELECT a.issuer, a.subject,
          DATE_FORMAT(a.valid_until, '%Y-%m-%d') AS validUntil
        FROM law_user_unit_assignments AS a
        WHERE a.organization_id = ? AND a.unit_id = ? AND a.valid_until IN (?, ?, ?, ?)
          AND (a.status = 'active' OR a.valid_until = ?)
        ORDER BY a.valid_until, a.subject LIMIT 500`, [unit.organizationId, unit.unitId, ...ahead, yesterday, yesterday]);
      for (const row of rows) {
        const base = { organizationId: unit.organizationId, unitId: unit.unitId, type: 'access_lifecycle' as const, link: '/sistema/usuarios' };
        if (row.validUntil === yesterday) {
          created += await emit(this.pool, { ...base, recipients: 'unit_administrators', dedupeKey: `access-expired:${row.subject}:${row.validUntil}`,
            title: `Um acesso da unidade venceu em ${brDate(row.validUntil)} e foi suspenso. Veja em Sistema › Usuários.` });
          continue;
        }
        const days = civilDaysBetween(today, row.validUntil);
        created += await emit(this.pool, { ...base, link: '/minhas-sessoes', recipients: [{ issuer: row.issuer, subject: row.subject }],
          dedupeKey: `access-expiry:${row.subject}:${row.validUntil}:${days}`,
          title: `Seu acesso a esta unidade vence ${inDays(days)} (${brDate(row.validUntil)}). Fale com a administração para renovar.` });
        created += await emit(this.pool, { ...base, recipients: 'unit_administrators', dedupeKey: `access-expiry-admin:${row.subject}:${row.validUntil}:${days}`,
          title: `Um acesso da unidade vence ${inDays(days)} (${brDate(row.validUntil)}). Veja em Sistema › Usuários.` });
      }
    }
    return created;
  }
}
