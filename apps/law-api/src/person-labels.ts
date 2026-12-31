import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { LawPersonLabels } from '@fokus/contracts';

/**
 * Profissão e etiquetas dos contatos (Jorge, 30/12/2026). Não há cadastro à parte: o nome nasce ao ser usado e some das sugestões quando
 * ninguém mais o usa. A comparação é do banco, sem diferença de acento ou caixa.
 */
type Scope = { organizationId: string; unitId: string };
type Db = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;
export type PersonLabelKind = 'profession' | 'tag';

/** Um espaço entre as palavras e nenhum repetido; a primeira grafia vale. */
export function cleanLabels(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) {
    const text = name.trim().replace(/\s+/g, ' ');
    const key = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (text && !seen.has(key)) seen.set(key, text);
  }
  return [...seen.values()];
}

/** Profissões e etiquetas de cada pessoa, em ordem alfabética. */
export async function readPersonLabels(db: Db, scope: Scope, personIds: readonly string[]): Promise<Map<string, LawPersonLabels>> {
  const result = new Map<string, LawPersonLabels>(personIds.map((id) => [id, { professions: [], tags: [] }]));
  if (personIds.length === 0) return result;
  const [rows] = await db.execute<Array<RowDataPacket & { personId: string; kind: PersonLabelKind; name: string }>>(`
    SELECT l.person_id AS personId, b.kind AS kind, b.name AS name
    FROM law_person_label_links l
    JOIN law_person_labels b ON b.organization_id = l.organization_id AND b.unit_id = l.unit_id AND b.label_id = l.label_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id IN (${personIds.map(() => '?').join(', ')})
    ORDER BY b.name, b.label_id`, [scope.organizationId, scope.unitId, ...personIds]);
  for (const row of rows) result.get(row.personId)?.[row.kind === 'profession' ? 'professions' : 'tags'].push(row.name);
  return result;
}

/** Troca as profissões ou as etiquetas da pessoa pelas pedidas. */
export async function writePersonLabels(connection: PoolConnection, scope: Scope, personId: string, kind: PersonLabelKind, given: readonly string[]): Promise<void> {
  const tenant = [scope.organizationId, scope.unitId];
  const names = cleanLabels(given);
  await connection.execute(`DELETE l FROM law_person_label_links l
    JOIN law_person_labels b ON b.organization_id = l.organization_id AND b.unit_id = l.unit_id AND b.label_id = l.label_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id = ? AND b.kind = ?`, [...tenant, personId, kind]);
  for (const name of names) {
    // Nome já usado na unidade: a linha existente fica como está e é ela que se liga à pessoa.
    await connection.execute(`INSERT INTO law_person_labels (organization_id, unit_id, label_id, kind, name) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE label_id = label_id`, [...tenant, randomUUID(), kind, name]);
    await connection.execute(`INSERT IGNORE INTO law_person_label_links (organization_id, unit_id, person_id, label_id)
      SELECT organization_id, unit_id, ?, label_id FROM law_person_labels WHERE organization_id = ? AND unit_id = ? AND kind = ? AND name = ?`,
    [personId, ...tenant, kind, name]);
  }
}

/** Nomes em uso na unidade, para as sugestões e os filtros. O que só marca pessoa sigilosa não aparece a quem não lê o grau dela. */
export async function unitPersonLabels(db: Db, scope: Scope, role: string): Promise<LawPersonLabels> {
  const [rows] = await db.execute<Array<RowDataPacket & { kind: PersonLabelKind; name: string }>>(`
    SELECT b.kind AS kind, b.name AS name FROM law_person_labels b
    WHERE b.organization_id = ? AND b.unit_id = ? AND EXISTS (SELECT 1 FROM law_person_label_links l
      JOIN law_people p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
      WHERE l.organization_id = b.organization_id AND l.unit_id = b.unit_id AND l.label_id = b.label_id
        AND (? IN ('judge', 'lead') OR p.confidentiality_level = 0 OR (p.confidentiality_level = 1 AND ? = 'server')))
    ORDER BY b.name, b.label_id`, [scope.organizationId, scope.unitId, role, role]);
  return { professions: rows.filter((row) => row.kind === 'profession').map((row) => row.name), tags: rows.filter((row) => row.kind === 'tag').map((row) => row.name) };
}

/** Condição da lista: a pessoa tem este nome entre as profissões ou as etiquetas. `person` é a tabela ou o apelido dela na consulta. */
export function personLabelSql(kind: PersonLabelKind, name: string, person = 'law_people'): { sql: string; values: string[] } {
  return { sql: `EXISTS (SELECT 1 FROM law_person_label_links l JOIN law_person_labels b ON b.organization_id = l.organization_id AND b.unit_id = l.unit_id AND b.label_id = l.label_id
    WHERE l.organization_id = ${person}.organization_id AND l.unit_id = ${person}.unit_id AND l.person_id = ${person}.person_id AND b.kind = ? AND b.name = ?)`, values: [kind, name.trim()] };
}
