import type { Pool, RowDataPacket } from 'mysql2/promise';
import { LAW_CUSTODY_SIGNALS, type LawCustodySignalKind } from '@fokus/contracts';
import type { AuthorizationService } from './authorization.js';
import { hasLawPermission } from './authorization.js';
import { emit } from './domain-events.js';
import { readCustodySignals } from './processes.js';
import { membersAbleTo } from './system-notices.js';
import { activeUnitsIn, zonedDay } from './unit-time-zone.js';

/** Uma frase por tipo, sem nome nem número de processo. */
export function custodySignalTitle(kind: LawCustodySignalKind, count: number): string {
  const where = count === 1 ? 'em 1 processo' : `em ${count} processos`;
  return kind === 'arrest' ? `O DataJud indica prisão ${where} sem réu preso na ficha. Confira.` : `O DataJud indica soltura ${where} com réu ainda preso na ficha. Confira.`;
}

/**
 * Aviso de prisão ou soltura sem registro (Jorge, 01/01/2027), a quem define os alertas: chefia e magistrada. Uma vez por dia, no fuso da unidade,
 * e só quando há andamento ainda não avisado, por mais antigo que seja: a lista que continua igual ou diminui não avisa de novo.
 */
export class CustodySignalNotifier {
  constructor(private readonly pool: Pool, private readonly authorization: AuthorizationService) {}

  /** Uma unidade com falha não deixa as outras sem aviso. */
  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    let created = 0; const failures: unknown[] = [];
    for (const { organizationId, unitId } of await activeUnitsIn(this.pool, zone)) {
      try { created += await this.runUnit({ organizationId, unitId }, zone, now); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `${failures.length} unidades sem aviso de prisão sem registro`);
    return created;
  }

  private async runUnit(unit: { organizationId: string; unitId: string }, zone: string, now: Date): Promise<number> {
    const signals = [...await readCustodySignals(this.pool, unit, null, now)];
    if (signals.length === 0) return 0;
    const recipients = await membersAbleTo(this.pool, this.authorization, unit, (snapshot) => hasLawPermission(snapshot, 'process.alerts.manage') && hasLawPermission(snapshot, 'process.read'));
    if (recipients.length === 0) return 0;
    const scope = [unit.organizationId, unit.unitId];
    const [rows] = await this.pool.execute<Array<RowDataPacket & { processId: string; kind: LawCustodySignalKind; key: string }>>(
      'SELECT process_id AS processId, signal_kind AS kind, movement_key AS `key` FROM law_custody_signal_notices WHERE organization_id = ? AND unit_id = ?', scope);
    const told = new Set(rows.map((row) => `${row.kind}:${row.processId}:${row.key}`));
    const today = zonedDay(now, zone);
    let created = 0;
    for (const kind of LAW_CUSTODY_SIGNALS) {
      const found = signals.filter(([, signal]) => signal.kind === kind);
      const fresh = found.filter(([processId, signal]) => !told.has(`${kind}:${processId}:${signal.key}`));
      if (fresh.length === 0) continue;
      const sent = await emit(this.pool, { ...unit, type: 'custody_signal', recipients, link: `/processos/acervo?prisao=${kind}`, dedupeKey: `custody-signal:${kind}:${today}`, title: custodySignalTitle(kind, found.length) });
      // Um aviso por dia e por tipo. O que não saiu hoje, ou não foi gravado, fica para amanhã, em vez de nunca sair.
      if (sent === 0) continue;
      created += sent;
      for (const [processId, signal] of fresh) await this.pool.execute(`INSERT INTO law_custody_signal_notices (organization_id, unit_id, process_id, signal_kind, movement_key) VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE movement_key = VALUES(movement_key), noticed_at = CURRENT_TIMESTAMP(3)`, [...scope, processId, kind, signal.key]);
    }
    return created;
  }
}
