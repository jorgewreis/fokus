import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawAlertLimits, LawCharge, LawChargeInput, LawChargeSuspensionInput, LawProcessIdle, LawProcessPrescription } from '@fokus/contracts';
import { fineOf } from './minimum-wage.js';
import { findProvision, heinousnessOn, PENAL_LAWS, type FindProvision } from './penal-catalog.js';
import { unitCatalog } from './penal-overrides.js';
import { governingDate, prescriptionFingerprint, prescriptionOf, worstPrescription } from './prescription.js';

/** Leitura das imputações e das suspensões, com a prescrição calculada na hora. Quem grava é `charges.ts`. */
export type ChargeTenant = { organizationId: string; unitId: string };
type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

/** Campo do contrato, coluna e tipo. A mesma tabela serve à leitura, à inclusão e à alteração. */
export const CHARGE_COLUMNS: ReadonlyArray<readonly [field: keyof LawChargeInput, column: string, type?: 'date' | 'flag' | 'number']> = [
  ['provisionCode', 'provision_code'], ['crime', 'crime'], ['device', 'device'], ['manualMaxDays', 'manual_max_days', 'number'], ['factOn', 'fact_on', 'date'],
  ['termOn', 'term_on', 'date'], ['termReason', 'term_reason'], ['attempted', 'attempted', 'flag'], ['increase', 'increase_fraction'], ['decrease', 'decrease_fraction'],
  ['heinous', 'heinous'], ['sexualViolenceAgainstWoman', 'sexual_violence_against_woman', 'flag'], ['imprescriptible', 'imprescriptible', 'flag'],
  ['receivedOn', 'received_on', 'date'], ['pronouncedOn', 'pronounced_on', 'date'], ['pronouncementConfirmedOn', 'pronouncement_confirmed_on', 'date'],
  ['stage', 'stage'], ['expectedSentenceOn', 'expected_sentence_on', 'date'], ['sentenceKind', 'sentence_kind'], ['sentenceOn', 'sentence_on', 'date'],
  ['sentencePublishedOn', 'sentence_published_on', 'date'], ['appealDecisionOn', 'appeal_decision_on', 'date'], ['appliedDays', 'applied_days', 'number'], ['regime', 'regime'], ['fineOnly', 'fine_only', 'flag'], ['fineDays', 'fine_days', 'number'],
  ['fineNumerator', 'fine_numerator', 'number'], ['fineDenominator', 'fine_denominator', 'number'], ['finalForProsecutionOn', 'final_for_prosecution_on', 'date'],
  ['finalOn', 'final_on', 'date'], ['closeReason', 'close_reason'],
];

export type ChargeRecord = {
  id: string; processId: string; personId: string; fullName: string; birthDate: string | null; legalPerson: boolean;
  charge: LawChargeInput; reviewedOn: string | null; reviewedFingerprint: string | null;
  /** Instante da última gravação, em milissegundos: a tela o devolve ao alterar. */
  version: string;
};
export type SuspensionRecord = LawChargeSuspensionInput & { id: string; processId: string; personId: string };

const dated = (column: string) => `DATE_FORMAT(${column}, '%Y-%m-%d')`;
const CHARGE_SELECT = CHARGE_COLUMNS.map(([field, column, type]) => `${type === 'date' ? dated(`c.${column}`) : `c.${column}`} AS ${field}`).join(', ');

/** Com `processId`, só as do processo; sem ele, as da unidade que ainda contam, para a lista, o painel e os avisos. */
export async function loadCharges(db: Queryable, tenant: ChargeTenant, processId?: string): Promise<{ charges: ChargeRecord[]; suspensions: SuspensionRecord[] }> {
  const scope = [tenant.organizationId, tenant.unitId, ...(processId ? [processId] : [])];
  const [rows] = await db.execute<Array<RowDataPacket & Record<string, unknown>>>(`SELECT c.charge_id AS id, c.process_id AS processId, c.person_id AS personId, p.full_name AS fullName,
      ${dated('p.birth_date')} AS birthDate, p.person_nature AS nature, ${dated('c.reviewed_on')} AS reviewedOn, c.reviewed_fingerprint AS reviewedFingerprint,
      CAST(ROUND(UNIX_TIMESTAMP(c.updated_at) * 1000) AS CHAR) AS version, ${CHARGE_SELECT}
    FROM law_process_charges AS c
    JOIN law_people AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.person_id = c.person_id
    WHERE c.organization_id = ? AND c.unit_id = ?${processId ? ' AND c.process_id = ?' : ' AND c.close_reason IS NULL'} ORDER BY c.created_at, c.charge_id`, scope);
  if (rows.length === 0 && !processId) return { charges: [], suspensions: [] };
  const [suspensions] = await db.execute<Array<RowDataPacket & SuspensionRecord>>(`SELECT s.suspension_id AS id, s.process_id AS processId, s.person_id AS personId,
      ${dated('s.started_on')} AS startedOn, ${dated('s.ended_on')} AS endedOn, s.reason
    FROM law_process_charge_suspensions AS s WHERE s.organization_id = ? AND s.unit_id = ?${processId ? ' AND s.process_id = ?' : ''} ORDER BY s.started_on, s.suspension_id`, scope);
  return {
    charges: rows.map((row): ChargeRecord => ({
      id: String(row.id), processId: String(row.processId), personId: String(row.personId), fullName: String(row.fullName),
      birthDate: (row.birthDate as string | null) ?? null, legalPerson: row.nature === 'legal', reviewedOn: (row.reviewedOn as string | null) ?? null, version: String(row.version),
      reviewedFingerprint: (row.reviewedFingerprint as string | null) ?? null,
      charge: Object.fromEntries(CHARGE_COLUMNS.map(([field, , type]) => {
        const value = row[field] ?? null;
        return [field, type === 'flag' ? Number(value) === 1 : type === 'number' && value !== null ? Number(value) : value];
      })) as unknown as LawChargeInput,
    })),
    suspensions: suspensions.map(({ id, processId: process, personId, startedOn, endedOn, reason }) => ({ id, processId: process, personId, startedOn, endedOn, reason })),
  };
}

export type ChargeContext = { today: string; limits: LawAlertLimits; idle?: Pick<LawProcessIdle, 'level' | 'days'> | null; find?: FindProvision };

export function chargeView(record: ChargeRecord, suspensions: readonly SuspensionRecord[], context: ChargeContext): { view: LawCharge; fingerprint: string } {
  const { charge } = record;
  const provision = (context.find ?? findProvision)(charge.provisionCode);
  const prescription = prescriptionOf(charge, {
    ...context, birthDate: record.birthDate, legalPerson: record.legalPerson,
    suspensions: suspensions.filter((item) => item.processId === record.processId && item.personId === record.personId),
  });
  const fingerprint = prescriptionFingerprint(charge, prescription);
  return { fingerprint, view: {
    id: record.id, ...charge, title: provision?.name ?? charge.crime ?? 'Crime não informado',
    reference: provision ? `${PENAL_LAWS[provision.law].name}, ${provision.device}` : charge.device ?? '',
    heinousSuggested: provision && governingDate(charge) ? heinousnessOn(provision, governingDate(charge)!) : 'none',
    review: record.reviewedFingerprint === null ? 'none' : record.reviewedFingerprint === fingerprint ? 'current' : 'stale', reviewedOn: record.reviewedOn, version: record.version, fingerprint,
    prescription, fine: fineOf({ ...charge, factOn: governingDate(charge) }),
  } };
}

/** As imputações em aberto, por processo e réu (`processo:pessoa`), sem o risco, que depende do tempo sem ato do juiz. */
export async function chargesByDefendant(db: Queryable, tenant: ChargeTenant, context: Omit<ChargeContext, 'idle'>): Promise<Map<string, LawCharge[]>> {
  const { charges, suspensions } = await loadCharges(db, tenant);
  const found = new Map<string, LawCharge[]>();
  if (charges.length === 0) return found;
  const { find } = await unitCatalog(db, tenant);
  for (const record of charges) {
    const key = `${record.processId}:${record.personId}`;
    found.set(key, [...(found.get(key) ?? []), chargeView(record, suspensions, { ...context, find }).view]);
  }
  return found;
}

/** As imputações em aberto da unidade, por processo. `idles` acrescenta ao risco o tempo sem ato do juiz. */
export async function unitCharges(db: Queryable, tenant: ChargeTenant, context: Omit<ChargeContext, 'idle'>,
  idles: (processIds: readonly string[]) => Promise<ReadonlyMap<string, Pick<LawProcessIdle, 'level' | 'days'>>>): Promise<Map<string, LawCharge[]>> {
  const { charges, suspensions } = await loadCharges(db, tenant);
  const byProcess = new Map<string, LawCharge[]>();
  if (charges.length === 0) return byProcess;
  const [idleOf, { find }] = await Promise.all([idles([...new Set(charges.map((record) => record.processId))]), unitCatalog(db, tenant)]);
  for (const record of charges) {
    const { view } = chargeView(record, suspensions, { ...context, find, idle: idleOf.get(record.processId) ?? null });
    byProcess.set(record.processId, [...(byProcess.get(record.processId) ?? []), view]);
  }
  return byProcess;
}

/** A pior situação de cada processo da unidade que tem imputação acompanhada. `idles` acrescenta ao risco o tempo sem ato do juiz. */
export async function unitPrescriptions(db: Queryable, tenant: ChargeTenant, context: Omit<ChargeContext, 'idle'>,
  idles: ReadonlyMap<string, Pick<LawProcessIdle, 'level' | 'days'>> = new Map()): Promise<Map<string, LawProcessPrescription>> {
  const byProcess = await unitCharges(db, tenant, context, async () => idles);
  return new Map([...byProcess].flatMap(([processId, views]) => { const worst = worstPrescription(views); return worst ? [[processId, worst] as const] : []; }));
}

/** Há imputação em aberto do réu no processo: o vínculo e o papel de réu não saem antes de ela ser encerrada. */
export async function hasOpenCharge(connection: Queryable, tenant: ChargeTenant, processId: string, personId: string): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_process_charges
    WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? AND close_reason IS NULL LIMIT 1 FOR SHARE`, [tenant.organizationId, tenant.unitId, processId, personId]);
  return rows.length > 0;
}
