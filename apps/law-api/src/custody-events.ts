import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { lawShortName, type LawCustodyEvent, type LawCustodyEventKind, type LawCustodyType } from '@fokus/contracts';

/**
 * Histórico da prisão (Jorge, 31/12/2026). As decisões ficam em linhas próprias, e o tipo, o local e a base da revisão que
 * `law_person_custodies` guarda são recalculados delas. A prisão anterior ao histórico, ou alterada por uma versão que não o
 * conhecia, tem as linhas que faltam montadas do próprio registro.
 */
type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
type Tenant = { organizationId: string; unitId: string };
/** `id` nulo: a linha foi montada na leitura e ainda não está gravada. */
export type CustodyEvent = Omit<LawCustodyEvent, 'by' | 'removable'> & { actKey: string | null; fromReview: boolean; by: string | null; /** Quem registra a linha nova. */ author?: { issuer: string; subject: string } };
export type HeldCustody = { type: LawCustodyType; startedOn: string; reviewBaseOn: string; facility: string | null };

const blank = { id: null, type: null, facility: null, restartsReview: false, act: null, actKey: null, note: null, fromReview: false, by: null };
const inOrder = (events: CustodyEvent[]) => events.map((event, index) => ({ event, index }))
  .sort((a, b) => a.event.on.localeCompare(b.event.on) || Number(b.event.kind === 'start') - Number(a.event.kind === 'start') || a.index - b.index).map(({ event }) => event);

/** As linhas gravadas com as que faltam: o início e a última decisão, que antes era só uma data. */
export function completeEvents(custody: HeldCustody, stored: readonly CustodyEvent[]): CustodyEvent[] {
  const events = [...stored];
  if (!events.some((event) => event.kind === 'start')) events.unshift({ ...blank, kind: 'start', on: custody.startedOn, type: custody.type, facility: custody.facility });
  if (custody.reviewBaseOn > custody.startedOn && !events.some((event) => event.restartsReview && event.on >= custody.reviewBaseOn)) {
    events.push({ ...blank, kind: 'earlier', on: custody.reviewBaseOn, restartsReview: true });
  }
  return inOrder(events);
}

/** O que vale hoje, segundo o histórico. Sem decisão que reinicie a revisão, ela conta do início da prisão. */
export function currentCustody(events: readonly CustodyEvent[]): HeldCustody {
  const ordered = inOrder([...events]);
  const start = ordered.find((event) => event.kind === 'start')!;
  const last = <T>(pick: (event: CustodyEvent) => T | null) => ordered.reduce<T | null>((found, event) => pick(event) ?? found, null);
  return { startedOn: start.on, type: last((event) => event.type)!, facility: last((event) => event.facility), reviewBaseOn: last((event) => (event.restartsReview ? event.on : null)) ?? start.on };
}

export async function loadCustodyEvents(db: Queryable, tenant: Tenant, custodyIds: readonly string[], lock = false): Promise<Map<string, CustodyEvent[]>> {
  const found = new Map<string, CustodyEvent[]>();
  if (custodyIds.length === 0) return found;
  const [rows] = await db.execute<Array<RowDataPacket & { custodyId: string; id: string; kind: LawCustodyEventKind; on: string; type: LawCustodyType | null; facility: string | null; restarts: number; act: string | null; actKey: string | null; note: string | null; fromReview: number; by: string | null }>>(`
    SELECT e.custody_id AS custodyId, e.event_id AS id, e.kind, DATE_FORMAT(e.occurred_on, '%Y-%m-%d') AS \`on\`, e.custody_type AS type, e.facility, e.restarts_review AS restarts,
      e.movement_title AS act, e.movement_key AS actKey, e.note, e.from_review AS fromReview,
      (SELECT a.display_name FROM law_user_unit_assignments AS a WHERE a.organization_id = e.organization_id AND a.unit_id = e.unit_id AND a.issuer = e.created_by_issuer AND a.subject = e.created_by_subject LIMIT 1) AS \`by\`
    FROM law_person_custody_events AS e WHERE e.organization_id = ? AND e.unit_id = ? AND e.custody_id IN (${custodyIds.map(() => '?').join(', ')})
    ORDER BY e.occurred_on, e.created_at, e.event_id${lock ? ' FOR UPDATE OF e' : ''}`, [tenant.organizationId, tenant.unitId, ...custodyIds]);
  for (const { custodyId, restarts, fromReview, by, ...row } of rows) {
    found.set(custodyId, [...(found.get(custodyId) ?? []), { id: row.id, kind: row.kind, on: row.on, type: row.type, facility: row.facility, act: row.act, actKey: row.actKey, note: row.note,
      restartsReview: Number(restarts) === 1, fromReview: Number(fromReview) === 1, by: lawShortName(by) || null }]);
  }
  return found;
}

/** Deixa gravadas exatamente as linhas dadas. `author` é de quem registra as novas; as montadas na leitura ficam sem autor. */
export async function storeCustodyEvents(connection: PoolConnection, tenant: Tenant, custodyId: string, before: readonly CustodyEvent[], after: readonly CustodyEvent[]): Promise<void> {
  const scope = [tenant.organizationId, tenant.unitId];
  const kept = new Set(after.map((event) => event.id));
  for (const event of before) {
    if (event.id && !kept.has(event.id)) await connection.execute('DELETE FROM law_person_custody_events WHERE organization_id = ? AND unit_id = ? AND event_id = ? AND custody_id = ?', [...scope, event.id, custodyId]);
  }
  for (const event of after) {
    if (event.id) {
      await connection.execute('UPDATE law_person_custody_events SET occurred_on = ?, custody_type = ?, facility = ? WHERE organization_id = ? AND unit_id = ? AND event_id = ? AND custody_id = ?',
        [event.on, event.type, event.facility, ...scope, event.id, custodyId]);
      continue;
    }
    await connection.execute(`INSERT INTO law_person_custody_events (organization_id, unit_id, event_id, custody_id, kind, occurred_on, custody_type, facility, restarts_review, movement_key, movement_title, note, from_review, created_by_issuer, created_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...scope, randomUUID(), custodyId, event.kind, event.on, event.type, event.facility, event.restartsReview, event.actKey, event.act, event.note, event.fromReview,
      event.author?.issuer ?? null, event.author?.subject ?? null]);
  }
}

/** Como a tela mostra. O início e o que a tarefa de revisão registrou não se excluem por aqui. */
export const shownEvent = ({ id, kind, on, type, facility, restartsReview, act, note, by, fromReview }: CustodyEvent): LawCustodyEvent =>
  ({ id, kind, on, type, facility, restartsReview, act, note, by, removable: id !== null && kind !== 'start' && !fromReview });
export const newEvent = (event: Partial<CustodyEvent> & Pick<CustodyEvent, 'kind' | 'on'>): CustodyEvent => ({ ...blank, ...event });
