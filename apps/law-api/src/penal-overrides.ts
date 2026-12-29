import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawPenaltyKind } from '@fokus/contracts';
import { PENAL_CATALOG, PENAL_LAWS, type FindProvision, type PenalLawCode, type PenalProvision } from './penal-catalog.js';

/** O catálogo como a unidade o vê: o do sistema, mais as penas novas que a chefia ou a magistrada confirmou (penal-watch.ts). */
export type ConfirmedVersion = { code: string; law: PenalLawCode; device: string; name: string; from: string; min: number; max: number; kind: LawPenaltyKind; by: string };
export type UnitCatalog = { find: FindProvision; list: readonly PenalProvision[] };
type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

export function catalogWith(confirmed: readonly ConfirmedVersion[]): UnitCatalog {
  const merged = new Map<string, PenalProvision>(PENAL_CATALOG.map((provision) => [provision.code, provision]));
  for (const { code, law, device, name, from, min, max, kind, by } of [...confirmed].sort((a, b) => a.from.localeCompare(b.from))) {
    const known = merged.get(code);
    // Na mesma vigência, prevalece a redação do sistema. A anterior a ela fica: é redação histórica, e a mais branda ainda pode beneficiar o réu.
    if (known?.versions.some((version) => version.from === from)) continue;
    if (!known && !(law in PENAL_LAWS)) continue;
    merged.set(code, { ...(known ?? { code, law, device, name }), versions: [...(known?.versions ?? []), { from, min, max, kind, by }].sort((a, b) => a.from.localeCompare(b.from)) });
  }
  return { find: (code) => (code ? merged.get(code) ?? null : null), list: [...merged.values()] };
}

/** `except` deixa de fora uma decisão, para que ela possa ser refeita. */
export async function unitCatalog(db: Queryable, tenant: { organizationId: string; unitId: string }, except = ''): Promise<UnitCatalog> {
  const [rows] = await db.execute<Array<RowDataPacket & { versions: ConfirmedVersion[] | string }>>(`SELECT versions FROM law_unit_penal_decisions
    WHERE organization_id = ? AND unit_id = ? AND decision = 'applied' AND change_id <> ? ORDER BY decided_at, change_id`, [tenant.organizationId, tenant.unitId, except]);
  return catalogWith(rows.flatMap((row) => (typeof row.versions === 'string' ? JSON.parse(row.versions) as ConfirmedVersion[] : row.versions ?? [])));
}
