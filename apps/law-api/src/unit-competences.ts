import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { LAW_COMPETENCES, LAW_CONTROL_LIST_TEMPLATES, lawCompetenceImpactSchema, lawCompetenceOffers, lawProcessOffers, lawSuggestionCovered, lawTemplateSuggestions, lawUnitCompetencesSchema,
  type LawCompetenceCode, type LawCompetenceImpact, type LawCompetenceUse, type LawRoleCode, type LawUnitCompetence, type LawUnitCompetencesView } from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import { hasLawPermission, processVisibilitySql, readsEveryGrade } from './authorization.js';
import { registerDomainErrors } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { lockOrganizationUnit } from './production-policy-lock.js';

/**
 * Competências da unidade (Jorge, 29/12/2026): complementos que a administração, a chefia ou a magistrada importa e remove. O catálogo é o do
 * contrato, e a unidade grava só a situação de cada um. Código gravado que o contrato não conhece é ignorado, para a versão anterior conviver
 * com a nova.
 *
 * Remover só muda o que é oferecido ao trabalho novo. Expedições, documentos, listas, imputações e histórico ficam como estão: a lista de
 * réus presos, por exemplo, conta a revisão da prisão preventiva, e desligá-la sozinha faria o prazo passar sem aviso.
 */
type CompetenceRow = RowDataPacket & { code: string; status: 'active' | 'removed'; since: Date };
type Tenant = { organizationId: string; unitId: string };
type Queryable = Pick<Pool, 'execute'>;
const PRESCRIPTION = 'processos.prescricao';

export class CompetenceUnavailableError extends Error {}

export async function readUnitCompetences(db: Queryable, tenant: Tenant, lock = false): Promise<LawUnitCompetence[]> {
  const [rows] = await db.execute<CompetenceRow[]>(`SELECT competence_code AS code, status, status_since AS since FROM law_unit_competences
    WHERE organization_id = ? AND unit_id = ?${lock ? ' FOR UPDATE' : ''}`, [tenant.organizationId, tenant.unitId]);
  const stored = new Map(rows.map((row) => [row.code, row]));
  return LAW_COMPETENCES.map(({ code, label, stage }) => {
    const row = stored.get(code);
    return { code, label, stage, status: row?.status ?? 'never', since: row ? new Date(row.since).toISOString() : null };
  });
}

export const activeCompetences = (competences: readonly LawUnitCompetence[]): LawCompetenceCode[] =>
  competences.filter((entry) => entry.status === 'active').map((entry) => entry.code);

const offersPrescription = (active: readonly LawCompetenceCode[]): boolean => lawCompetenceOffers('features', PRESCRIPTION, active);

/** Só os processos que a pessoa pode ver: a existência de imputação em processo sigiloso também é informação. */
async function chargedProcesses(db: Queryable, session: LawSession, role: LawRoleCode): Promise<number> {
  const visibility = processVisibilitySql('p', session, role);
  const [rows] = await db.execute<Array<RowDataPacket & { total: number }>>(`SELECT COUNT(DISTINCT c.process_id) AS total FROM law_process_charges AS c
    JOIN law_processes AS p ON p.organization_id = c.organization_id AND p.unit_id = c.unit_id AND p.process_id = c.process_id
    WHERE c.organization_id = ? AND c.unit_id = ? AND ${visibility.sql}`, [session.tenant.organizationId, session.tenant.unitId, ...visibility.values]);
  return Number(rows[0]?.total ?? 0);
}

const prescriptionUse = (offered: boolean, charged: number): LawCompetenceUse => (offered ? 'offered' : charged > 0 ? 'kept' : 'none');

/**
 * O processo pode receber imputação nova? Quem já tem imputação continua, mesmo sem a competência. Roda dentro da transação que grava: a trava
 * compartilhada da unidade espera a importação ou a remoção em andamento (`lockOrganizationUnit`), e a leitura seguinte vê o resultado dela.
 */
export async function acceptsNewCharge(db: PoolConnection, tenant: Tenant, processId: string): Promise<boolean> {
  await db.execute('SELECT 1 FROM law_units WHERE organization_id = ? AND unit_id = ? FOR SHARE', [tenant.organizationId, tenant.unitId]);
  const active = activeCompetences(await readUnitCompetences(db, tenant));
  const [processes] = await db.execute<Array<RowDataPacket & { competence: LawCompetenceCode | null }>>(
    'SELECT competence_code AS competence FROM law_processes WHERE organization_id = ? AND unit_id = ? AND process_id = ?', [tenant.organizationId, tenant.unitId, processId]);
  if (lawProcessOffers('features', PRESCRIPTION, processes[0]?.competence, active)) return true;
  const [rows] = await db.execute<RowDataPacket[]>('SELECT 1 FROM law_process_charges WHERE organization_id = ? AND unit_id = ? AND process_id = ? LIMIT 1',
    [tenant.organizationId, tenant.unitId, processId]);
  return rows.length > 0;
}

async function view(db: Queryable, session: LawSession, role: LawRoleCode, canManage: boolean): Promise<LawUnitCompetencesView> {
  const competences = await readUnitCompetences(db, session.tenant);
  const offered = offersPrescription(activeCompetences(competences));
  return { competences, canManage, prescription: prescriptionUse(offered, offered ? 0 : await chargedProcesses(db, session, role)) };
}

const nextActive = (competences: readonly LawUnitCompetence[], code: LawCompetenceCode, action: LawCompetenceImpact['action']): LawCompetenceCode[] => {
  const others = activeCompetences(competences).filter((item) => item !== code);
  return action === 'import' ? [...others, code] : others;
};

/**
 * As sugestões que só a primeira lista traz, sem as que a tela Modelos já não mostraria: as usadas e as que a unidade cobre com um modelo dela.
 * Vale o espaço que essa tela abre, o primeiro ativo na ordem de `listWorkspaces`.
 */
async function suggestionsOnlyIn(db: Queryable, tenant: Tenant, these: readonly LawCompetenceCode[], those: readonly LawCompetenceCode[]): Promise<string[]> {
  const others = new Set(lawTemplateSuggestions(those).map((item) => item.key));
  const own = lawTemplateSuggestions(these).filter((item) => !others.has(item.key));
  if (!own.length) return [];
  const scope = [tenant.organizationId, tenant.unitId];
  const [spaces] = await db.execute<Array<RowDataPacket & { id: string }>>(
    "SELECT space_id AS id FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND status = 'active' ORDER BY name, space_id LIMIT 1", scope);
  // Sem espaço ativo, a tela Modelos não mostra sugestão alguma.
  if (!spaces[0]) return [];
  scope.push(spaces[0].id);
  const [templates] = await db.execute<Array<RowDataPacket & { name: string; suggestion: string | null }>>(
    'SELECT name, suggestion_key AS suggestion FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?', scope);
  const [drafts] = await db.execute<Array<RowDataPacket & { suggestion: string | null }>>(
    "SELECT JSON_UNQUOTE(JSON_EXTRACT(content, '$.suggestion')) AS suggestion FROM law_expedition_template_drafts WHERE organization_id = ? AND unit_id = ? AND space_id = ?", scope);
  const used = new Set([...templates, ...drafts].map((row) => row.suggestion));
  const names = templates.map((row) => row.name);
  return own.filter((item) => !used.has(item.key) && !lawSuggestionCovered(item, names)).map((item) => item.name);
}

export async function competenceImpact(db: Queryable, session: LawSession, role: LawRoleCode, code: LawCompetenceCode, action: LawCompetenceImpact['action']): Promise<LawCompetenceImpact> {
  const { tenant } = session;
  const competences = await readUnitCompetences(db, tenant);
  const [before, after] = [activeCompetences(competences), nextActive(competences, code, action)];
  // Quem não lê todos os graus recebe a frase condicional, haja imputação ou não: nem a existência dela é revelada.
  const charged = readsEveryGrade(role) ? await chargedProcesses(db, session, role) : null;
  const [lists] = await db.execute<Array<RowDataPacket & { name: string }>>(`SELECT name FROM law_control_lists
    WHERE organization_id = ? AND unit_id = ? AND archived_at IS NULL ORDER BY name`, [tenant.organizationId, tenant.unitId]);
  const offers = (active: readonly LawCompetenceCode[], key: string) => lawCompetenceOffers('controlLists', key, active);
  return {
    code, action, prescription: prescriptionUse(offersPrescription(after), charged ?? 1), chargedProcesses: charged,
    lists: lists.map((list) => list.name),
    offeredLists: LAW_CONTROL_LIST_TEMPLATES.filter((item) => offers(before, item.key) !== offers(after, item.key)).map((item) => item.name),
    // As que só esta mudança traz ou tira: a sugestão de duas competências continua enquanto uma delas estiver em uso.
    suggestedTemplates: await suggestionsOnlyIn(db, tenant, ...(action === 'import' ? [after, before] as const : [before, after] as const)),
  };
}

/** Grava a situação e a auditoria. Repetir o pedido não muda nem audita nada. */
export async function changeCompetence(pool: Pool, session: LawSession, code: LawCompetenceCode, action: LawCompetenceImpact['action']): Promise<void> {
  const { organizationId, unitId } = session.tenant;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await lockOrganizationUnit(connection, organizationId, unitId);
    const competences = await readUnitCompetences(connection, session.tenant, true);
    const current = competences.find((entry) => entry.code === code)!;
    // A competência em preparação não entra; se a unidade já a tem, ainda pode sair.
    if (action === 'import' && current.stage === 'soon') throw new CompetenceUnavailableError();
    const changes = action === 'import' ? current.status !== 'active' : current.status === 'active';
    if (changes) {
      await connection.execute(`INSERT INTO law_unit_competences (organization_id, unit_id, competence_code, status) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE status = VALUES(status), status_since = CURRENT_TIMESTAMP(3)`, [organizationId, unitId, code, action === 'import' ? 'active' : 'removed']);
      // A primeira competência da unidade vale para os processos cadastrados sem nenhuma. Os que já têm uma não mudam.
      if (action === 'import' && activeCompetences(competences).length === 0) {
        await connection.execute('UPDATE law_processes SET competence_code = ? WHERE organization_id = ? AND unit_id = ? AND competence_code IS NULL', [code, organizationId, unitId]);
      }
      await recordAudit(connection, session, { action: action === 'import' ? 'unit.policy.competence_imported' : 'unit.policy.competence_removed',
        resourceType: 'unit_policy', resourceId: `competence:${code}`, data: { competence: code, name: current.label } });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export function registerUnitCompetenceRoutes(app: FastifyInstance, pool: Pool): void {
  registerDomainErrors(app, [[CompetenceUnavailableError, 409, 'competence_unavailable']]);
  const response = { 200: lawUnitCompetencesSchema };
  const params = { type: 'object', additionalProperties: false, required: ['code'], properties: { code: { type: 'string', enum: LAW_COMPETENCES.map((entry) => entry.code) } } } as const;
  const manage = { permission: ['process.read', 'unit.competences.manage'] } as const;
  type Params = { code: LawCompetenceCode };

  app.get('/unit/competences', { schema: { response }, config: { permission: 'process.read' } }, async (request) => {
    const { session, authorization } = lawContext(request);
    return view(pool, session, authorization.role, hasLawPermission(authorization, 'unit.competences.manage'));
  });
  app.get<{ Params: Params; Querystring: { action: LawCompetenceImpact['action'] } }>('/unit/competences/:code/impact', {
    schema: { params, response: { 200: lawCompetenceImpactSchema },
      querystring: { type: 'object', additionalProperties: false, required: ['action'], properties: { action: { type: 'string', enum: ['import', 'remove'] } } } }, config: manage,
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return competenceImpact(pool, session, authorization.role, request.params.code, request.query.action);
  });
  for (const action of ['import', 'remove'] as const) {
    app.post<{ Params: Params }>(`/unit/competences/:code/${action}`, { schema: { params, response }, config: manage }, async (request) => {
      const { session, authorization } = lawContext(request);
      await changeCompetence(pool, session, request.params.code, action);
      return view(pool, session, authorization.role, true);
    });
  }
}
