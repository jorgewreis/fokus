import type { Pool, RowDataPacket } from 'mysql2/promise';

/**
 * Correção única dos horários gravados antes de a conexão ser fixada em UTC (REI-940).
 *
 * Com o servidor do MySQL em -03:00 e a API lendo e gravando em UTC, havia dois tipos de valor trocado:
 * - TIMESTAMP enviado pela API: o banco entendia o texto em UTC como hora local e guardava um instante três horas à frente;
 * - DATETIME carimbado pelo banco, ou copiado de um TIMESTAMP lido por engano: ficava com a hora local, três horas atrás.
 * TIMESTAMP carimbado pelo banco sempre foi guardado certo e não muda. O deslocamento vem do próprio servidor: em UTC é zero.
 */
type Correction = {
  table: string; key: readonly string[]; column: string; kind: 'timestamp' | 'datetime';
  /** Condição para colunas que os dois gravavam. `t` é a linha; `:offset` vira o deslocamento em minutos. */
  only?: string;
  /** A coluna muda sozinha a cada UPDATE e precisa ficar como estava. */
  keepsUpdatedAt?: true;
};

const UNIT = ['organization_id', 'unit_id'] as const;
const SPACE = [...UNIT, 'space_id'] as const;
const CONSULTATION = { table: 'law_court_consultations', key: [...UNIT, 'process_id', 'source'], kind: 'timestamp' } as const;
const WORK_ITEM = { table: 'law_work_items', key: [...SPACE, 'work_item_id'], kind: 'timestamp', keepsUpdatedAt: true } as const;
/** O relógio do banco não carimba o futuro: o que está adiante de agora veio da API. */
const inFuture = (column: string) => `t.${column} > CURRENT_TIMESTAMP(3)`;

export const CLOCK_CORRECTIONS: readonly Correction[] = [
  { ...CONSULTATION, column: 'consulted_at' },
  { ...CONSULTATION, column: 'claimed_at' },
  { ...CONSULTATION, column: 'movement_next_at' },
  { ...CONSULTATION, column: 'next_attempt_at', only: inFuture('next_attempt_at') },
  { ...CONSULTATION, column: 'requested_at', only: inFuture('requested_at') },
  { table: 'law_process_inclusions', key: ['inclusion_id'], column: 'valid_until', kind: 'timestamp' },
  { table: 'law_notification_first_seen', key: [...SPACE, 'subject', 'issuer', 'notification_key'], column: 'first_seen_at', kind: 'timestamp' },
  { ...WORK_ITEM, column: 'deadline_started_at' },
  // Quem confirma a pessoa indicada grava pela API, com auditoria no mesmo instante; quem inicia a tarefa, pelo banco.
  { ...WORK_ITEM, column: 'assignment_confirmed_at', only: `EXISTS (SELECT 1 FROM law_audit_events AS a
      WHERE a.organization_id = t.organization_id AND a.unit_id = t.unit_id AND a.resource_type = 'work_item'
        AND a.resource_id = CONVERT(t.work_item_id USING utf8mb4) COLLATE utf8mb4_bin AND a.action_code = 'work.assignment.confirmed'
        AND a.occurred_at BETWEEN TIMESTAMPADD(MINUTE, :offset, t.assignment_confirmed_at) - INTERVAL 5 SECOND
          AND TIMESTAMPADD(MINUTE, :offset, t.assignment_confirmed_at) + INTERVAL 5 SECOND)` },
  { table: 'law_unit_invitations', key: ['invitation_id'], column: 'expires_at', kind: 'timestamp' },
  { table: 'law_unit_profile', key: UNIT, column: 'source_updated_at', kind: 'timestamp' },
  { table: 'law_unit_subscription', key: UNIT, column: 'source_updated_at', kind: 'timestamp' },
  // Só os itens datados por uma sincronização, que usa o início dela. Vem antes da correção desse início.
  { table: 'law_cnj_table_items', key: ['kind', 'code'], column: 'synced_at', kind: 'timestamp',
    only: 't.synced_at IN (SELECT r.started_at FROM law_cnj_sync_runs AS r)' },
  { table: 'law_cnj_sync_runs', key: ['run_id'], column: 'started_at', kind: 'timestamp' },
  { table: 'law_audit_archive_runs', key: ['run_id'], column: 'archived_before', kind: 'timestamp' },
  { table: 'law_audit_archive_runs', key: ['run_id'], column: 'started_at', kind: 'timestamp' },
  { table: 'law_task_model_tracking', key: [...SPACE, 'task_id'], column: 'stage_entered_at', kind: 'datetime' },
  // O estorno antes da conclusão: a tabela exige que ele nunca seja anterior a ela.
  { table: 'law_production_completions', key: [...SPACE, 'completion_event_id'], column: 'reversed_at', kind: 'datetime' },
  { table: 'law_production_completions', key: [...SPACE, 'completion_event_id'], column: 'completed_at', kind: 'datetime' },
  { table: 'law_production_reversals', key: [...SPACE, 'completion_event_id'], column: 'reversed_at', kind: 'datetime' },
];

export type ClockCorrectionResult = { applied: boolean; offsetMinutes: number; corrected: number };

/**
 * Roda uma vez por banco, antes de a API atender. Tudo numa transação: guarda o valor original, corrige e marca como feita.
 * Uma falha desfaz tudo e impede a partida: melhor a publicação falhar do que a API misturar horários certos e trocados.
 */
export async function correctClockOnce(pool: Pool): Promise<ClockCorrectionResult> {
  const connection = await pool.getConnection();
  try {
    const [locks] = await connection.query<Array<RowDataPacket & { acquired: number | null }>>("SELECT GET_LOCK('fokus-law-clock-correction', 60) AS acquired");
    if (locks[0]?.acquired !== 1) throw new Error('Correção de horários: outra execução não terminou em 60 s.');
    try {
      const [done] = await connection.query<Array<RowDataPacket & { minutes: number }>>('SELECT server_offset_minutes AS minutes FROM law_clock_correction_runs WHERE run_id = 1');
      if (done[0]) return { applied: false, offsetMinutes: Number(done[0].minutes), corrected: 0 };
      // O fuso do servidor, não o desta conexão, que já é UTC. O Brasil não tem horário de verão desde 2019.
      const [zone] = await connection.query<Array<RowDataPacket & { minutes: number | null }>>(`SELECT
        TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', @@GLOBAL.time_zone)) AS minutes`);
      const offset = zone[0]?.minutes;
      if (offset === null || offset === undefined) throw new Error('Correção de horários: o fuso do servidor MySQL não pôde ser lido.');
      const minutes = Number(offset);
      let corrected = 0;
      await connection.beginTransaction();
      try {
        if (minutes !== 0) for (const item of CLOCK_CORRECTIONS) corrected += await correct(connection, item, minutes);
        await connection.query('INSERT INTO law_clock_correction_runs (run_id, server_offset_minutes, corrected_values) VALUES (1, ?, ?)', [minutes, corrected]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      return { applied: true, offsetMinutes: minutes, corrected };
    } finally {
      await connection.query("SELECT RELEASE_LOCK('fokus-law-clock-correction')");
    }
  } finally { connection.release(); }
}

type Connection = Awaited<ReturnType<Pool['getConnection']>>;

/** Nomes de tabela e coluna vêm só da lista acima; nenhum valor externo entra no texto. */
async function correct(connection: Connection, item: Correction, offset: number): Promise<number> {
  const shift = item.kind === 'timestamp' ? offset : -offset;
  const moved = `TIMESTAMPADD(MINUTE, ${shift}, t.${item.column})`;
  const where = `t.${item.column} IS NOT NULL${item.only ? ` AND ${item.only.replaceAll(':offset', String(offset))}` : ''}`;
  const rowKey = `JSON_ARRAY(${item.key.map((column) => `t.${column}`).join(', ')})`;
  // As linhas ficam travadas da leitura até a gravação: a versão anterior ainda pode estar atendendo.
  const [rows] = await connection.query<RowDataPacket[]>(`SELECT ${item.key.map((column) => `t.${column}`).join(', ')} FROM ${item.table} AS t WHERE ${where} FOR UPDATE`);
  if (!rows.length) return 0;
  const [saved] = await connection.query(`INSERT INTO law_clock_corrections (source_table, source_column, row_key, old_value, new_value)
    SELECT '${item.table}', '${item.column}', ${rowKey}, t.${item.column}, ${moved} FROM ${item.table} AS t WHERE ${where}`);
  const [updated] = await connection.query(`UPDATE ${item.table} AS t SET t.${item.column} = ${moved}${item.keepsUpdatedAt ? ', t.updated_at = t.updated_at' : ''} WHERE ${where}`);
  const kept = Number((saved as { affectedRows: number }).affectedRows);
  const changed = Number((updated as { affectedRows: number }).affectedRows);
  if (kept !== changed) throw new Error(`Correção de horários: ${item.table}.${item.column} guardou ${kept} e mudou ${changed}.`);
  return changed;
}
