import type { Pool } from 'mysql2/promise';
import type { LawAlertLimits, LawIdleFilter } from '@fokus/contracts';
import type { AuthorizationService } from './authorization.js';
import { hasLawPermission } from './authorization.js';
import { emit } from './domain-events.js';
import { waitingExpeditions } from './idle-expeditions.js';
import { countIdle } from './idle-processes.js';
import { unitIdles } from './processes.js';
import { membersAbleTo } from './system-notices.js';
import { activeUnitsIn, addCivilDays } from './unit-time-zone.js';

/** Quantos dias depois de passar do prazo o aviso ainda sai: cobre a rotina que falhou por um ou dois dias, sem inundar o sino na primeira execução. */
const CROSSING_WINDOW = 3;

/** Segunda-feira da semana do dia dado, em data civil. */
export function weekOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addCivilDays(day, -((weekday + 6) % 7));
}

/** Uma frase com as contagens. "Mais de" soma as faixas seguintes, como no painel. */
export function idleSummaryTitle(counts: Record<LawIdleFilter, number>, limits: LawAlertLimits, waiting: number): string {
  const parts = [`${counts.attention} há mais de ${limits.idle_attention} dias`, counts.near > 0 ? `${counts.near} perto de ${limits.idle_over}` : null,
    counts.over > 0 ? `${counts.over} há mais de ${limits.idle_over}` : null, counts.official > 0 ? `${counts.official} há mais de ${limits.idle_official}` : null].filter((part): part is string => part !== null);
  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)!}`;
  const expeditions = waiting === 0 ? 'Nenhum tem expedição em espera.' : waiting === 1 ? '1 deles tem expedição em espera.' : `${waiting} deles têm expedição em espera.`;
  return `Processos sem ato do juiz: ${list}. ${expeditions}`;
}

/**
 * Avisos de processos parados (Jorge, 28/12/2026), a quem define os prazos dos alertas: chefia e magistrada. Uma vez por dia, no fuso da unidade.
 * Sai um aviso por processo quando ele passa do limite e do prazo de referência, e um resumo por semana com as contagens. Os canais, como o
 * e-mail, seguem a preferência de cada pessoa. Os dois dizem se há expedição em espera, sem o nome dela. O título não leva nome nem número, e o aviso de processo só chega a quem o lê.
 */
export class IdleNotifier {
  constructor(private readonly pool: Pool, private readonly authorization: AuthorizationService) {}

  /** Uma unidade com falha não deixa as outras sem aviso. */
  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    let created = 0; const failures: unknown[] = [];
    for (const unit of await activeUnitsIn(this.pool, zone)) {
      try { created += await this.runUnit({ organizationId: unit.organizationId, unitId: unit.unitId }, now); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `${failures.length} unidades sem aviso de processos parados`);
    return created;
  }

  private async runUnit(unit: { organizationId: string; unitId: string }, now: Date): Promise<number> {
    const { context, items } = await unitIdles(this.pool, unit, now);
    const counts = countIdle(items.map((item) => item.idle));
    if (counts.attention === 0) return 0;
    const recipients = await membersAbleTo(this.pool, this.authorization, unit, (snapshot) => hasLawPermission(snapshot, 'process.alerts.manage') && hasLawPermission(snapshot, 'process.read'));
    if (recipients.length === 0) return 0;
    const base = { ...unit, type: 'idle_process' as const, recipients };
    const waiting = await waitingExpeditions(this.pool, unit, context.zone, now);
    let created = 0;
    for (const { processId, cnj, idle } of items) {
      if (idle.state !== 'counted' || idle.days === null || idle.mark === null || (idle.level !== 'over' && idle.level !== 'official')) continue;
      const past = idle.days - idle.mark;
      if (past < 1 || past > CROSSING_WINDOW) continue;
      created += await emit(this.pool, { ...base, processId, link: `/processos/${cnj}`, dedupeKey: `idle:${processId}:${idle.level}:${idle.since}`,
        title: `Um processo passou de ${idle.mark} dias sem despacho, decisão ou sentença. ${waiting.has(processId) ? 'Há' : 'Não há'} expedição em espera.` });
    }
    // O resumo vale para a semana: se a rotina falhar na segunda, sai no primeiro dia em que rodar.
    created += await emit(this.pool, { ...base, link: '/processos/acervo?parado=attention', dedupeKey: `idle-summary:${weekOf(context.today)}`, 
      title: idleSummaryTitle(counts, context.limits, items.filter((item) => item.idle.level !== null && waiting.has(item.processId)).length) });
    return created;
  }
}
