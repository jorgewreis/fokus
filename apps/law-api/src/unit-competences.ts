import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { LAW_COMPETENCES, lawUnitCompetencesSchema, type LawCompetenceCode, type LawUnitCompetence } from '@fokus/contracts';
import { lawContext } from './permission-gate.js';

/**
 * Competências da unidade (Jorge, 29/12/2026): os complementos que a gestão importou. O catálogo é o do contrato, e a unidade grava só
 * a situação de cada um. Código gravado que o contrato não conhece é ignorado, para a versão anterior conviver com a nova.
 */
type CompetenceRow = RowDataPacket & { code: string; status: 'active' | 'removed'; since: Date };
type Tenant = { organizationId: string; unitId: string };

export async function readUnitCompetences(db: Pick<Pool, 'execute'>, tenant: Tenant): Promise<LawUnitCompetence[]> {
  const [rows] = await db.execute<CompetenceRow[]>(`SELECT competence_code AS code, status, status_since AS since FROM law_unit_competences
    WHERE organization_id = ? AND unit_id = ?`, [tenant.organizationId, tenant.unitId]);
  const stored = new Map(rows.map((row) => [row.code, row]));
  return LAW_COMPETENCES.map(({ code, label, stage }) => {
    const row = stored.get(code);
    return { code, label, stage, status: row?.status ?? 'never', since: row ? new Date(row.since).toISOString() : null };
  });
}

export const activeCompetences = (competences: readonly LawUnitCompetence[]): LawCompetenceCode[] =>
  competences.filter((entry) => entry.status === 'active').map((entry) => entry.code);

export function registerUnitCompetenceRoutes(app: FastifyInstance, pool: Pool): void {
  app.get('/unit/competences', { schema: { response: { 200: lawUnitCompetencesSchema } }, config: { permission: 'process.read' } },
    async (request) => ({ competences: await readUnitCompetences(pool, lawContext(request).session.tenant) }));
}
