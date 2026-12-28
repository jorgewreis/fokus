import type { LawCourtEntry } from '@fokus/contracts';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { courtInstant } from './court-sources.js';
import { safeTimeZone } from './unit-time-zone.js';

/**
 * Correção única dos horários do DataJud já gravados. A fonte manda a hora local com a marca de UTC, e o Law a lia como UTC: na
 * Bahia, tudo aparecia três horas antes. A que vem sem hora chega como meia-noite e aparecia às 21h do dia anterior.
 * O dia guardado em `date` sempre foi o certo. As novidades e a mudança de setor comparam só dia e título, e por isso nada se repete.
 */

/** Corrige `at`; sem hora informada, fica só o dia. */
export const correctedEntry = (entry: LawCourtEntry, zone: string): LawCourtEntry => (entry.at ? { ...entry, at: courtInstant(entry.at, zone) } : entry);

/** A mesma correção na data de um vínculo: instante certo ou, sem hora informada, só o dia. */
const correctedAt = (at: string, zone: string): string => (at.includes('T') ? courtInstant(at, zone) ?? at.slice(0, 10) : at);

export type CourtTimeCorrection = { applied: boolean; consultations: number; links: number };
type UnitRow = RowDataPacket & { organizationId: string; unitId: string; timeZone: string | null };
type LinkRow = RowDataPacket & { spaceId: string; itemId: string; code: number; at: string; processId: string };
/** Tabela e coluna vêm só desta lista; nenhum valor externo entra no texto. */
const LINKS = [{ table: 'law_task_movement_links', item: 'work_item_id' }, { table: 'law_expedition_movements', item: 'expedition_id' }] as const;

/** Roda uma vez por banco, depois das migrações e antes de atender. Uma falha desfaz tudo e impede a partida. */
export async function correctCourtTimesOnce(pool: Pool): Promise<CourtTimeCorrection> {
  const connection = await pool.getConnection();
  try {
    const [locks] = await connection.query<Array<RowDataPacket & { acquired: number | null }>>("SELECT GET_LOCK('fokus-law-court-time-correction', 60) AS acquired");
    if (locks[0]?.acquired !== 1) throw new Error('Correção dos horários do DataJud: outra execução não terminou em 60 s.');
    try {
      const [done] = await connection.query<RowDataPacket[]>('SELECT 1 FROM law_court_time_correction_runs WHERE run_id = 1');
      if (done.length) return { applied: false, consultations: 0, links: 0 };
      let consultations = 0; let links = 0;
      await connection.beginTransaction();
      try {
        const [units] = await connection.query<UnitRow[]>('SELECT organization_id AS organizationId, unit_id AS unitId, time_zone AS timeZone FROM law_units');
        for (const unit of units) {
          const zone = safeTimeZone(unit.timeZone);
          const scope = [unit.organizationId, unit.unitId];
          const [rows] = await connection.execute<Array<RowDataPacket & { processId: string; entries: LawCourtEntry[] }>>(`SELECT process_id AS processId, result_entries AS entries
            FROM law_court_consultations WHERE organization_id = ? AND unit_id = ? AND source = 'datajud' AND result_entries IS NOT NULL FOR UPDATE`, scope);
          for (const { processId, entries } of rows) {
            if (!Array.isArray(entries) || !entries.some((entry) => entry?.at)) continue;
            await connection.execute(`UPDATE law_court_consultations SET result_entries = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND source = 'datajud'`,
              [JSON.stringify(entries.map((entry) => (entry ? correctedEntry(entry, zone) : entry))), ...scope, processId]);
            consultations += 1;
          }
          for (const { table, item } of LINKS) {
            // O instante só anda para a frente (ou para trás) por igual: na ordem certa, nenhuma chave nova encontra outra ainda não corrigida.
            const [found] = await connection.execute<LinkRow[]>(`SELECT space_id AS spaceId, ${item} AS itemId, movement_code AS code, movement_at AS at, process_id AS processId
              FROM ${table} WHERE organization_id = ? AND unit_id = ? AND movement_at LIKE '%T%' ORDER BY movement_at DESC FOR UPDATE`, scope);
            for (const link of found) {
              const at = correctedAt(link.at, zone);
              // Meia-noite e "só o dia" eram chaves diferentes do mesmo andamento e podem estar em duas tarefas. A chave é única
              // por processo: o segundo vínculo fica como está, em vez de impedir a partida.
              if (table === 'law_task_movement_links') {
                const [taken] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_task_movement_links
                  WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND movement_key = ? LIMIT 1`, [...scope, link.processId, `${link.code}:${at}`]);
                if (taken.length) continue;
              }
              await connection.execute(`UPDATE ${table} SET movement_key = ?, movement_at = ? WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND ${item} = ?`,
                [`${link.code}:${at}`, at, ...scope, link.spaceId, link.itemId]);
              links += 1;
            }
          }
        }
        await connection.query('INSERT INTO law_court_time_correction_runs (run_id, corrected_consultations, corrected_links) VALUES (1, ?, ?)', [consultations, links]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      return { applied: true, consultations, links };
    } finally {
      await connection.query("SELECT RELEASE_LOCK('fokus-law-court-time-correction')");
    }
  } finally { connection.release(); }
}
