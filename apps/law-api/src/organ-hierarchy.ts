import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { LAW_ORGAN_MAX_DEPTH, LAW_ORGAN_PATH_SEPARATOR, type LawOrganNode, type LawOrganStructure, type LawPersonNature } from '@fokus/contracts';
import type { LawSession } from '@fokus/auth';
import { processVisibilitySql, type LawRole } from './authorization.js';

/**
 * Hierarquia entre órgãos (REI-799): uma pessoa jurídica pode apontar o órgão superior, outra pessoa jurídica da mesma
 * unidade. O banco guarda só `parent_person_id` (chave composta com organização e unidade, ON DELETE RESTRICT). O que o
 * MySQL não alcança fica aqui, antes de gravar: natureza, ciclo e profundidade máxima. As linhas do ramo são travadas
 * com `FOR UPDATE` na transação de quem grava, para que duas edições simultâneas não fechem um ciclo nem passem do teto.
 */

/** Por que o órgão superior foi recusado; cada motivo vira um código HTTP próprio, com mensagem clara na tela. */
export type OrganRefusal = 'child_not_legal' | 'parent_not_found' | 'parent_not_legal' | 'cycle' | 'depth';

export class PersonOrganError extends Error {
  constructor(readonly refusal: OrganRefusal) { super(`Organ hierarchy refused: ${refusal}.`); }
}
/** O órgão tem subordinados e não pode ser excluído antes de cada um ser movido ou desvinculado. */
export class PersonHasSubordinatesError extends Error {}
/** Outra alteração da estrutura travou as mesmas linhas ao mesmo tempo; a pessoa tenta de novo. */
export class PersonOrganConflictError extends Error {}

export const ORGAN_REFUSAL_CODES: Readonly<Record<OrganRefusal, string>> = {
  child_not_legal: 'organ_child_not_legal',
  parent_not_found: 'organ_parent_not_found',
  parent_not_legal: 'organ_parent_not_legal',
  cycle: 'organ_cycle',
  depth: 'organ_too_deep',
};

/** Teto de linhas da árvore da ficha; acima disso a resposta vem cortada e avisa (`truncated`). */
export const ORGAN_STRUCTURE_LIMIT = 1000;
/** Tamanho máximo de cada nome no caminho abreviado. */
export const ORGAN_PATH_NAME_MAX = 32;

type NamedRow = { fullName: string; tradeName: string | null };

/** Nome de um órgão nos caminhos e na árvore: o nome fantasia, que é como o órgão é chamado, ou a razão social. */
export function organName(row: NamedRow): string {
  return row.tradeName?.trim() || row.fullName;
}

/** Corta o nome longo com reticências, para o caminho caber numa linha. */
export function abbreviateOrganName(name: string, max: number = ORGAN_PATH_NAME_MAX): string {
  const text = name.trim().replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** "Polícia Civil › DPM › 1ª DT": os nomes do mais alto ao mais baixo, cada um abreviado. */
export function joinOrganPath(rows: readonly NamedRow[]): string {
  return rows.map((row) => abbreviateOrganName(organName(row))).join(LAW_ORGAN_PATH_SEPARATOR);
}

/**
 * A árvore cabe no teto? `ancestors` conta os órgãos do novo superior até o de nível mais alto (ele incluído); soma-se o
 * próprio órgão e a altura do seu ramo (0 sem subordinados).
 */
export function organDepthFits(ancestors: number, subtreeHeight: number): boolean {
  return ancestors + 1 + subtreeHeight <= LAW_ORGAN_MAX_DEPTH;
}

type Queryable = Pool | PoolConnection;
type ChainRow = RowDataPacket & { personId: string; nature: LawPersonNature; parentId: string | null };

const isLockConflict = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error
  && (error.code === 'ER_LOCK_DEADLOCK' || error.code === 'ER_LOCK_WAIT_TIMEOUT');

/** Trava e lê o órgão e os de cima, do próprio até o de nível mais alto. Vazia se o órgão não existe na unidade. */
async function lockChain(connection: PoolConnection, session: LawSession, startId: string): Promise<ChainRow[]> {
  const chain: ChainRow[] = [];
  let nextId: string | null = startId;
  // Um passo a mais que o teto: uma cadeia maior que isso já não cabe na árvore e é tratada como profunda demais.
  while (nextId !== null && chain.length <= LAW_ORGAN_MAX_DEPTH) {
    const [rows]: [ChainRow[], unknown] = await connection.execute<ChainRow[]>(`
      SELECT person_id AS personId, person_nature AS nature, parent_person_id AS parentId FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_id = ? FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, nextId]);
    const row: ChainRow | undefined = rows[0];
    if (!row) break;
    if (chain.some((seen) => seen.personId === row.personId)) { chain.push(row); break; }
    chain.push(row);
    nextId = row.parentId;
  }
  return chain;
}

/** Quantos níveis há abaixo do órgão (0 sem subordinados), travando as linhas do ramo. */
async function lockSubtreeHeight(connection: PoolConnection, session: LawSession, rootId: string): Promise<number> {
  let frontier = [rootId];
  let height = 0;
  while (frontier.length > 0 && height <= LAW_ORGAN_MAX_DEPTH) {
    const [rows] = await connection.execute<Array<RowDataPacket & { personId: string }>>(`
      SELECT person_id AS personId FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND parent_person_id IN (${frontier.map(() => '?').join(', ')}) FOR UPDATE`,
    [session.tenant.organizationId, session.tenant.unitId, ...frontier]);
    if (rows.length === 0) break;
    height += 1;
    frontier = rows.map((row) => row.personId);
  }
  return height;
}

/**
 * Confere o órgão superior de uma pessoa antes de gravar. `personId` é o órgão que passa a ficar abaixo de `parentId`;
 * `nature` é a natureza dele. Trava a cadeia de cima e o ramo de baixo. Recusa: quem não é jurídica, órgão superior
 * inexistente ou de outra unidade, órgão superior que não é jurídica, ciclo e árvore com mais de 6 níveis.
 */
export async function assertOrganParent(connection: PoolConnection, session: LawSession, personId: string,
  nature: LawPersonNature, parentId: string, existing: boolean): Promise<void> {
  try {
    if (nature !== 'legal') throw new PersonOrganError('child_not_legal');
    if (parentId === personId) throw new PersonOrganError('cycle');
    const chain = await lockChain(connection, session, parentId);
    const parent = chain[0];
    if (!parent) throw new PersonOrganError('parent_not_found');
    if (parent.nature !== 'legal') throw new PersonOrganError('parent_not_legal');
    if (chain.some((row) => row.personId === personId)) throw new PersonOrganError('cycle');
    const height = existing ? await lockSubtreeHeight(connection, session, personId) : 0;
    if (!organDepthFits(chain.length, height)) throw new PersonOrganError('depth');
  } catch (error) {
    if (isLockConflict(error)) throw new PersonOrganConflictError('The organ structure is being changed.');
    throw error;
  }
}

type PathRow = RowDataPacket & { startId: string; fullName: string; tradeName: string | null };

/**
 * Caminho de cada órgão pedido, do mais alto até ele mesmo ("Polícia Civil › DPM"), numa só consulta recursiva. O
 * resultado vale para a lista (órgãos acima da pessoa), a ficha e a busca do campo Órgão superior.
 */
export async function organPaths(db: Queryable, session: LawSession, ids: readonly string[]): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return paths;
  const { organizationId, unitId } = session.tenant;
  const [rows] = await db.execute<PathRow[]>(`
    WITH RECURSIVE up AS (
      SELECT person_id AS startId, parent_person_id AS nextId, full_name, trade_name, 0 AS depth FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_id IN (${unique.map(() => '?').join(', ')})
      UNION ALL
      SELECT up.startId, p.parent_person_id, p.full_name, p.trade_name, up.depth + 1 FROM up
      JOIN law_people p ON p.organization_id = ? AND p.unit_id = ? AND p.person_id = up.nextId
      WHERE up.depth < ${LAW_ORGAN_MAX_DEPTH + 1}
    )
    SELECT startId, full_name AS fullName, trade_name AS tradeName FROM up ORDER BY startId, depth DESC`,
  [organizationId, unitId, ...unique, organizationId, unitId]);
  const byStart = new Map<string, NamedRow[]>();
  for (const row of rows) byStart.set(row.startId, [...(byStart.get(row.startId) ?? []), row]);
  for (const [id, chain] of byStart) paths.set(id, joinOrganPath(chain));
  return paths;
}

/** Condição da busca do campo Órgão superior: deixa de fora o órgão e todos os seus subordinados (aceitá-los fecharia ciclo). */
export function excludeSubtreeSql(session: LawSession, personId: string): { sql: string; values: string[] } {
  const { organizationId, unitId } = session.tenant;
  return {
    sql: `person_id NOT IN (
      WITH RECURSIVE below AS (
        SELECT person_id, 1 AS depth FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?
        UNION ALL
        SELECT p.person_id, below.depth + 1 FROM below
        JOIN law_people p ON p.organization_id = ? AND p.unit_id = ? AND p.parent_person_id = below.person_id
        WHERE below.depth < ${LAW_ORGAN_MAX_DEPTH + 1}
      )
      SELECT person_id FROM below)`,
    values: [organizationId, unitId, personId, organizationId, unitId],
  };
}

type TreeRow = RowDataPacket & {
  personId: string; parentId: string | null; level: number | string; fullName: string; tradeName: string | null;
  subordinates: number | string; processes: number | string | null;
};

const byOrganName = (a: LawOrganNode, b: LawOrganNode) =>
  organName(a).localeCompare(organName(b), 'pt-BR', { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/** Põe as linhas em profundidade (o pai antes dos filhos), cada nível em ordem alfabética; linhas sem caminho até a raiz ficam de fora. */
export function orderOrganNodes(rootId: string, nodes: readonly LawOrganNode[]): LawOrganNode[] {
  const children = new Map<string, LawOrganNode[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  }
  const ordered: LawOrganNode[] = [];
  const visit = (node: LawOrganNode) => {
    ordered.push(node);
    for (const child of (children.get(node.id) ?? []).sort(byOrganName)) visit(child);
  };
  const root = nodes.find((node) => node.id === rootId);
  if (root) visit(root);
  return ordered;
}

/**
 * Árvore da ficha: sobe do órgão aberto ao de nível mais alto e desce daí por todos os ramos, até 6 níveis. Cada linha
 * traz os subordinados diretos e os processos que o perfil pode ler (nulo se o perfil não lê processos).
 */
export async function readOrganStructure(db: Queryable, session: LawSession, role: LawRole, canReadProcesses: boolean,
  personId: string): Promise<LawOrganStructure> {
  const { organizationId, unitId } = session.tenant;
  const [tops] = await db.execute<Array<RowDataPacket & { personId: string }>>(`
    WITH RECURSIVE up AS (
      SELECT person_id, parent_person_id, 1 AS depth FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?
      UNION ALL
      SELECT p.person_id, p.parent_person_id, up.depth + 1 FROM up
      JOIN law_people p ON p.organization_id = ? AND p.unit_id = ? AND p.person_id = up.parent_person_id
      WHERE up.depth < ${LAW_ORGAN_MAX_DEPTH + 1}
    )
    SELECT person_id AS personId FROM up ORDER BY depth DESC LIMIT 1`,
  [organizationId, unitId, personId, organizationId, unitId]);
  const rootId = tops[0]?.personId ?? personId;
  const visibility = processVisibilitySql('p', session, role);
  const processes = canReadProcesses
    ? `(SELECT COUNT(DISTINCT l.process_id) FROM law_process_people l
        JOIN law_processes p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.process_id = l.process_id
        WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id = t.person_id AND ${visibility.sql})`
    : 'NULL';
  const [rows] = await db.execute<TreeRow[]>(`
    WITH RECURSIVE tree AS (
      SELECT person_id, parent_person_id, 1 AS level, full_name, trade_name FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_id = ?
      UNION ALL
      SELECT p.person_id, p.parent_person_id, tree.level + 1, p.full_name, p.trade_name FROM tree
      JOIN law_people p ON p.organization_id = ? AND p.unit_id = ? AND p.parent_person_id = tree.person_id
      WHERE tree.level < ${LAW_ORGAN_MAX_DEPTH}
    )
    SELECT t.person_id AS personId, t.parent_person_id AS parentId, t.level AS level, t.full_name AS fullName, t.trade_name AS tradeName,
      (SELECT COUNT(*) FROM law_people c WHERE c.organization_id = ? AND c.unit_id = ? AND c.parent_person_id = t.person_id) AS subordinates,
      ${processes} AS processes
    FROM tree t LIMIT ${ORGAN_STRUCTURE_LIMIT + 1}`,
  [organizationId, unitId, rootId, organizationId, unitId, organizationId, unitId,
    ...(canReadProcesses ? [organizationId, unitId, ...visibility.values] : [])]);
  const truncated = rows.length > ORGAN_STRUCTURE_LIMIT;
  const nodes = rows.slice(0, ORGAN_STRUCTURE_LIMIT).map((row): LawOrganNode => ({
    id: row.personId, parentId: row.parentId, level: Number(row.level), fullName: row.fullName, tradeName: row.tradeName,
    subordinates: Number(row.subordinates), processes: row.processes === null ? null : Number(row.processes),
  }));
  // O pai de cada linha foi lido na mesma consulta; a raiz não aponta para ninguém dentro da árvore.
  const root = nodes.find((node) => node.id === rootId);
  if (root) root.parentId = null;
  return { currentId: personId, rootId, truncated, nodes: orderOrganNodes(rootId, nodes) };
}
