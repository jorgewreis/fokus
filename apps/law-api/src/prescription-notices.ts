import type { Pool, RowDataPacket } from 'mysql2/promise';
import { readAlertLimits } from './alert-limits.js';
import type { AuthorizationService } from './authorization.js';
import { hasLawPermission } from './authorization.js';
import { unitCharges } from './charge-records.js';
import { emit, type NoticeRecipient } from './domain-events.js';
import { PenalChangeService } from './penal-watch.js';
import { formatCnjNumber, idlesOf } from './processes.js';
import { membersAbleTo } from './system-notices.js';
import { activeUnitsIn, civilDaysBetween, zonedDay } from './unit-time-zone.js';

/**
 * Avisos de prescrição a quem define os prazos e a quem confere a conta (Jorge, 28/12/2026), uma vez por dia, no fuso da unidade: quando o risco fica alto, no último
 * aviso e quando o prazo vence pela conta. Cada etapa avisa uma vez por data de prazo: mudou a data, avisa de novo. O título não leva nome
 * nem crime, e o aviso é do processo, então só chega a quem o lê.
 */
export class PrescriptionNotifier {
  constructor(private readonly pool: Pool, private readonly authorization: AuthorizationService) {}

  /** Uma unidade com falha não deixa as outras sem aviso. */
  async runInZone(zone: string, now: Date = new Date()): Promise<number> {
    let created = 0; const failures: unknown[] = [];
    for (const unit of await activeUnitsIn(this.pool, zone)) {
      try { created += await this.runUnit(unit, zonedDay(now, zone)); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, `${failures.length} unidades sem aviso de prescrição`);
    return created;
  }

  private async runUnit({ organizationId, unitId }: { organizationId: string; unitId: string }, today: string): Promise<number> {
    const unit = { organizationId, unitId };
    let recipients: NoticeRecipient[] | null = null;
    const chiefs = async () => (recipients ??= await membersAbleTo(this.pool, this.authorization, unit, (snapshot) => hasLawPermission(snapshot, 'process.alerts.manage') && hasLawPermission(snapshot, 'process.read')));
    let created = await this.lawNotices(unit, chiefs);
    let reviewing: NoticeRecipient[] | null = null;
    // O risco interessa também a quem confere a conta, como o gabinete; a mudança na lei, só a quem a confirma.
    const watchers = async () => (reviewing ??= await membersAbleTo(this.pool, this.authorization, unit, (snapshot) => hasLawPermission(snapshot, 'process.read')
      && (hasLawPermission(snapshot, 'process.alerts.manage') || hasLawPermission(snapshot, 'process.prescription.review'))));
    const limits = await readAlertLimits(this.pool, unit);
    // Cada imputação conta por si: o prazo vencido de um réu não pode calar o aviso do outro. Datas iguais no mesmo processo dão um aviso só.
    const charges = await unitCharges(this.pool, unit, { today, limits }, (ids) => idlesOf(this.pool, unit, ids));
    const found = [...charges].flatMap(([processId, items]) => items.flatMap(({ prescription: item }) => {
      if (!item.limitOn || (item.state !== 'expired' && item.risk !== 'high')) return [];
      const left = civilDaysBetween(today, item.limitOn);
      return [{ processId, limitOn: item.limitOn, left, step: item.state === 'expired' ? 'expired' : left <= limits.prescription_last ? 'last' : 'high' }];
    }));
    const due = [...new Map(found.map((item) => [`${item.processId}:${item.step}:${item.limitOn}`, item])).values()];
    if (due.length === 0) return created;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; digits: string }>>(`SELECT process_id AS id, cnj_digits AS digits FROM law_processes
      WHERE organization_id = ? AND unit_id = ? AND process_id IN (${due.map(() => '?').join(', ')})`, [organizationId, unitId, ...due.map((item) => item.processId)]);
    const numbers = new Map(rows.map((row) => [row.id, formatCnjNumber(row.digits)]));
    for (const { processId, limitOn, left, step } of due) {
      const date = limitOn.split('-').reverse().join('/');
      created += await emit(this.pool, {
        ...unit, type: 'prescription', recipients: await watchers(), processId, link: `/processos/${numbers.get(processId) ?? ''}?aba=imputacoes`, dedupeKey: `prescription:${processId}:${step}:${limitOn}`,
        title: step === 'expired' ? `O prazo de prescrição de um processo terminou em ${date}, pela conta. Confira.`
          : `Um processo tem risco alto de prescrição: ${left === 0 ? 'o prazo termina hoje' : left === 1 ? 'falta 1 dia' : `faltam ${left} dias`} (${date}).`,
      });
    }
    return created;
  }

  /** Mudança na lei à espera de confirmação e lei que o sistema não consegue ler: um aviso por ocorrência. */
  private async lawNotices(unit: { organizationId: string; unitId: string }, chiefs: () => Promise<NoticeRecipient[]>): Promise<number> {
    const { changes, failing } = await new PenalChangeService(this.pool).pending(unit);
    if (changes.length === 0 && failing.length === 0) return 0;
    const base = { ...unit, type: 'prescription' as const, link: '/sistema/unidade#un-laws-title', recipients: await chiefs() };
    let created = 0;
    for (const id of changes) created += await emit(this.pool, { ...base, dedupeKey: `penal-change:${id}`, title: 'Uma lei penal acompanhada mudou. Confira a pena proposta em Sistema › Unidade.' });
    if (failing.length > 0) created += await emit(this.pool, { ...base, dedupeKey: `penal-watch-failing:${new Date().toISOString().slice(0, 7)}`, title: 'O sistema não consegue ler uma lei no Planalto há mais de três dias. Veja em Sistema › Unidade.' });
    return created;
  }
}
