import type { LawSession } from '@fokus/auth';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { canReadProcessInScope, type LawRole, type ProcessAccess } from './authorization.js';
import { absentSubjectsOn, unitToday } from './unit-calendar.js';
import { addCivilDays, civilDaysBetween } from './unit-time-zone.js';

/**
 * Distribuição dentro do setor (Jorge, 23/12/2026): recebe quem teve menos pontos nos últimos 30 dias, com a tarefa concluída ou não, para que
 * terminar rápido não traga mais trabalho. Quem está afastado hoje não recebe, e os dias de afastamento da janela não contam: a comparação é
 * de pontos por dia presente. A ordem da fila só desempata.
 */
export const DISTRIBUTION_WINDOW_DAYS = 30;

export type Load = { subject: string; points: number; absentDays: number };

/** Do menos ao mais carregado; empatados ficam na ordem da fila, que é a da lista. */
export function byLightestLoad(loads: readonly Load[]): string[] {
  const rate = (load: Load) => load.points / Math.max(1, DISTRIBUTION_WINDOW_DAYS - load.absentDays);
  return loads.map((load, position) => ({ ...load, position })).sort((one, other) => rate(one) - rate(other) || one.position - other.position).map((load) => load.subject);
}

/** Dias da janela cobertos por ao menos um afastamento; períodos que se sobrepõem contam uma vez. */
export function absentDaysIn(periods: readonly { from: string; to: string }[], first: string, last: string): number {
  let total = 0;
  let next = first;
  for (const period of [...periods].sort((one, other) => one.from.localeCompare(other.from))) {
    const from = period.from > next ? period.from : next;
    const to = period.to < last ? period.to : last;
    if (from > to) continue;
    total += civilDaysBetween(from, to) + 1;
    next = addCivilDays(to, 1);
  }
  return total;
}

/** Quem do setor recebe a próxima tarefa. Sem fila, o responsável e depois o suplente. Undefined: ninguém presente pode receber. */
export async function sectorAssignee(connection: PoolConnection, session: LawSession, spaceId: string, sectorId: string,
  process: ProcessAccess & { processId: string }): Promise<string | undefined> {
  const tenant = [session.tenant.organizationId, session.tenant.unitId];
  // Uma distribuição por vez no espaço: a seguinte só escolhe depois que a tarefa desta está gravada, e conta os pontos dela.
  await connection.execute('SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ? FOR UPDATE', [...tenant, spaceId]);
  const [sectors] = await connection.execute<Array<RowDataPacket & { responsible: string | null; deputy: string | null }>>(`SELECT responsible_subject AS responsible, deputy_subject AS deputy
    FROM law_sectors WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND sector_id = ? AND status = 'active' LIMIT 1`, [...tenant, spaceId, sectorId]);
  if (!sectors[0]) return undefined;
  const [members] = await connection.execute<Array<RowDataPacket & { subject: string; role: LawRole; position: number | null }>>(`SELECT r.subject, r.role_code AS role, q.position
    FROM law_user_unit_roles AS r
    JOIN law_user_unit_assignments AS a ON a.issuer = r.issuer AND a.subject = r.subject AND a.organization_id = r.organization_id AND a.unit_id = r.unit_id AND a.status = 'active'
    LEFT JOIN law_sector_queue AS q ON q.organization_id = r.organization_id AND q.unit_id = r.unit_id AND q.space_id = ? AND q.sector_id = ? AND q.subject = r.subject
    WHERE r.organization_id = ? AND r.unit_id = ? AND r.issuer = ? AND r.status = 'active' ORDER BY q.position`, [spaceId, sectorId, ...tenant, session.issuer]);
  const today = await unitToday(connection, session.tenant);
  const absent = await absentSubjectsOn(connection, session.tenant, today);
  const available = async (member: { subject: string; role: LawRole } | undefined) => Boolean(member) && !absent.has(member!.subject)
    && canReadProcessInScope(connection, process, { ...session, subject: member!.subject }, member!.role);
  const queue = members.filter((member) => member.position !== null);

  if (queue.length) {
    const first = addCivilDays(today, 1 - DISTRIBUTION_WINDOW_DAYS);
    const marks = queue.map(() => '?').join(', ');
    const subjects = queue.map((member) => member.subject);
    const [points] = await connection.execute<Array<RowDataPacket & { subject: string; points: number }>>(`SELECT wi.assignee_subject AS subject, SUM(v.task_points) AS points
      FROM law_work_items AS wi
      JOIN law_work_item_production_values AS v ON v.organization_id = wi.organization_id AND v.unit_id = wi.unit_id AND v.space_id = wi.space_id AND v.work_item_id = wi.work_item_id
      JOIN law_workflow_states AS state ON state.organization_id = wi.organization_id AND state.unit_id = wi.unit_id AND state.space_id = wi.space_id
        AND state.workflow_id = wi.workflow_id AND state.state_id = wi.state_id AND state.category <> 'cancelled'
      WHERE wi.organization_id = ? AND wi.unit_id = ? AND wi.assignee_issuer = ? AND wi.assignee_subject IN (${marks})
        AND wi.created_at >= TIMESTAMPADD(DAY, ${-DISTRIBUTION_WINDOW_DAYS}, CURRENT_TIMESTAMP(3)) GROUP BY wi.assignee_subject`, [...tenant, session.issuer, ...subjects]);
    const [absences] = await connection.execute<Array<RowDataPacket & { subject: string; startsOn: string; endsOn: string }>>(`SELECT subject, DATE_FORMAT(starts_on, '%Y-%m-%d') AS startsOn,
        DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn FROM law_staff_absences WHERE organization_id = ? AND unit_id = ? AND subject IN (${marks}) AND starts_on <= ? AND ends_on >= ?`,
    [...tenant, ...subjects, today, first]);
    const received = new Map(points.map((row) => [row.subject, Number(row.points)]));
    const order = byLightestLoad(queue.map(({ subject }) => ({ subject, points: received.get(subject) ?? 0,
      absentDays: absentDaysIn(absences.filter((row) => row.subject === subject).map((row) => ({ from: row.startsOn, to: row.endsOn })), first, today) })));
    for (const subject of order) if (await available(queue.find((member) => member.subject === subject))) return subject;
  }
  for (const subject of [sectors[0].responsible, sectors[0].deputy]) {
    if (subject && await available(members.find((member) => member.subject === subject))) return subject;
  }
  return undefined;
}
