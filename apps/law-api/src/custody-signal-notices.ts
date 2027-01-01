import type { Pool } from 'mysql2/promise';
import type { LawCustodySignal, LawCustodySignalKind } from '@fokus/contracts';
import type { AuthorizationService } from './authorization.js';
import { hasLawPermission } from './authorization.js';
import { emit } from './domain-events.js';
import { readCustodySignals } from './processes.js';
import { membersAbleTo } from './system-notices.js';
import { activeUnitsIn } from './unit-time-zone.js';

/** Uma frase por tipo, sem nome nem número de processo. */
export function custodySignalTitle(kind: LawCustodySignalKind, count: number): string {
  const where = count === 1 ? 'em 1 processo' : `em ${count} processos`;
  return kind === 'arrest' ? `O DataJud indica prisão ${where} sem réu preso na ficha. Confira.` : `O DataJud indica soltura ${where} com réu ainda preso na ficha. Confira.`;
}

/**
 * Aviso de prisão ou soltura sem registro (Jorge, 01/01/2027), a quem define os alertas: chefia e magistrada. Uma vez por dia, no fuso da unidade,
 * e só quando surge andamento mais novo que o do último aviso: a lista que continua igual não avisa de novo.
 */
export class CustodySignalNotifier {
  constructor(private readonly pool: Pool, private readonly authorization: AuthorizationService) {}

  /** Uma unidade com falha não deixa as outras sem aviso. */
  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    let created = 0; const failures: unknown[] = [];
    for (const { organizationId, unitId } of await activeUnitsIn(this.pool, zone)) {
      try { created += await this.runUnit({ organizationId, unitId }, now); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `${failures.length} unidades sem aviso de prisão sem registro`);
    return created;
  }

  private async runUnit(unit: { organizationId: string; unitId: string }, now: Date): Promise<number> {
    const signals = [...await readCustodySignals(this.pool, unit, null, now)];
    if (signals.length === 0) return 0;
    const recipients = await membersAbleTo(this.pool, this.authorization, unit, (snapshot) => hasLawPermission(snapshot, 'process.alerts.manage') && hasLawPermission(snapshot, 'process.read'));
    if (recipients.length === 0) return 0;
    let created = 0;
    for (const kind of ['arrest', 'release'] as const) {
      const found = signals.filter(([, signal]) => signal.kind === kind);
      if (found.length === 0) continue;
      const order = ([processId, signal]: [string, LawCustodySignal]) => `${signal.on}:${processId}`;
      const newest = found.map(order).sort().at(-1)!;
      created += await emit(this.pool, { ...unit, type: 'custody_signal', recipients, link: `/processos/acervo?prisao=${kind}`, dedupeKey: `custody-signal:${kind}:${newest}`, title: custodySignalTitle(kind, found.length) });
    }
    return created;
  }
}
