import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import {
  LAW_PERSON_DUPLICATE_PAIRS_LIMIT, LAW_PERSON_LIST_MAX, lawPersonDuplicatePairInputSchema, lawPersonDuplicatePairsSchema, lawPersonDuplicatesSchema, lawPersonMergeInputSchema, lawPersonMergeSchema, lawPersonMergesSchema,
  type LawDuplicatePerson, type LawPersonDocumentType, type LawPersonDuplicate, type LawPersonDuplicatePairs, type LawPersonDuplicateReason,
  type LawPersonNature, type LawPersonMerge, type LawPersonMergeInput,
} from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import type { LawRole } from './authorization.js';
import { maskDocument, pickMainDocument } from './document-mask.js';
import { defendantProcesses, reconcileCustodyPriorities } from './custodies.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { assertOrganParent } from './organ-hierarchy.js';
import { lawContext } from './permission-gate.js';
import { applyPersonBirthDateRules, canReadPersonData, PersonDocumentProtector, PersonNotFoundError } from './people.js';

/**
 * Pessoa mestre (REI-842): sinal de possível duplicata e unificação manual, auditada e reversível. A decisão de 07/12
 * veta só a unificação automática: aqui é sempre uma pessoa com person.merge quem escolhe a que fica e dá o motivo.
 */

/** Registros da pessoa em um processo, que a acompanham na unificação e no desfazer dela. */
const OWNED_TABLES = ['law_person_custodies', 'law_control_list_records', 'law_process_charges', 'law_process_charge_suspensions'] as const;
type OwnedTable = (typeof OWNED_TABLES)[number];

export type PersonMergeRefusal = 'same_person' | 'nature' | 'documents' | 'process_role' | 'list_full' | 'custody';
/** A unificação não cabe sem decisão humana: documentos diferentes, papéis diferentes no mesmo processo, lista cheia. */
export class PersonMergeConflictError extends Error {
  constructor(readonly refusal: PersonMergeRefusal) { super(`Person merge refused: ${refusal}.`); }
}
export class PersonMergeNotFoundError extends Error {}
export class PersonMergeAlreadyUndoneError extends Error {}
/** Desfazer encontrou o cadastro mudado de um jeito que impede devolver a pessoa (a que ficou saiu, a absorvida voltou). */
export class PersonMergeUndoConflictError extends Error {}

export const personMergeErrors: readonly DomainErrorMapping[] = [
  [PersonMergeConflictError, (error) => ({ statusCode: 409, body: { error: `merge_${(error as PersonMergeConflictError).refusal}` } })],
  [PersonMergeNotFoundError, 404, 'merge_not_found'],
  [PersonMergeAlreadyUndoneError, 409, 'merge_already_undone'],
  [PersonMergeUndoConflictError, 409, 'merge_undo_conflict'],
];

/** Listas da pessoa, na ordem em que a unificação as repõe. */
const LIST_TABLES = ['law_person_documents', 'law_person_addresses', 'law_person_phones', 'law_person_whatsapps', 'law_person_emails'] as const;
type ListTable = typeof LIST_TABLES[number];
const MOVED_LABELS: Record<ListTable, string> = {
  law_person_documents: 'documents', law_person_addresses: 'addresses', law_person_phones: 'phones',
  law_person_whatsapps: 'whatsapps', law_person_emails: 'emails',
};

/** Linha guardada na foto: datas e binários viram texto marcado, para voltar ao tipo certo ao desfazer. */
export type EncodedValue = string | number | boolean | null | { $date: string } | { $bin: string };
export type EncodedRow = Record<string, EncodedValue>;

export function encodeRow(row: Record<string, unknown>): EncodedRow {
  return Object.fromEntries(Object.entries(row).map(([column, value]) => {
    if (value instanceof Date) return [column, { $date: value.toISOString() }];
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return [column, { $bin: Buffer.from(value).toString('base64') }];
    if (value === undefined) return [column, null];
    return [column, value as EncodedValue];
  }));
}

export function decodeRow(row: EncodedRow): Record<string, string | number | boolean | null | Date | Buffer> {
  return Object.fromEntries(Object.entries(row).map(([column, value]) => {
    if (value && typeof value === 'object' && '$date' in value) return [column, new Date(value.$date)];
    if (value && typeof value === 'object' && '$bin' in value) return [column, Buffer.from(value.$bin, 'base64')];
    return [column, value as string | number | boolean | null];
  }));
}

/** Identidade de um item de lista para não repetir na que fica e para achar, ao desfazer, o que foi acrescentado. */
export function listItemKey(table: ListTable, row: Record<string, unknown>): string {
  const text = (value: unknown) => String(value ?? '').trim().toLowerCase();
  switch (table) {
    case 'law_person_documents': {
      const cipher = row.number_ciphertext;
      return `cipher:${Buffer.isBuffer(cipher) ? cipher.toString('base64') : typeof cipher === 'object' && cipher && '$bin' in cipher ? (cipher as { $bin: string }).$bin : text(cipher)}`;
    }
    case 'law_person_addresses': return [row.street, row.street_number, row.city, row.state, row.postal_code].map(text).join('|');
    case 'law_person_emails': return text(row.email);
    default: return text(row.phone_number);
  }
}

const COLUMN = /^[a-z_]+$/;
async function insertRow(connection: PoolConnection, table: string, row: Record<string, unknown>, ignore = false): Promise<number> {
  const columns = Object.keys(row).filter((column) => COLUMN.test(column));
  const [result] = await connection.execute(`INSERT ${ignore ? 'IGNORE ' : ''}INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map((column) => row[column] as string | number | boolean | null | Date | Buffer));
  return (result as { affectedRows: number }).affectedRows;
}

type Snapshot = {
  version: 1;
  person: EncodedRow;
  lists: Record<ListTable, EncodedRow[]>;
  affiliationsAsMember: EncodedRow[];
  affiliationsAsCompany: EncodedRow[];
  processLinks: EncodedRow[];
  /** O que entrou na que fica: chaves por lista, processos, vínculos e subordinados repostos. */
  appended: Record<ListTable, string[]>;
  movedProcesses: string[];
  /** Processos em que as duas já estavam e a que ficou herdou o indiciamento: ao desfazer, ele sai dela. */
  indictedProcesses?: string[];
  movedMemberCompanies: string[];
  movedCompanyMembers: string[];
  children: string[];
  /** Prisões que passaram para a que fica; ausente nas unificações anteriores a elas. */
  custodies?: string[];
  /** Registros das listas de controle que passaram para a que fica. */
  controlRecords?: string[];
  /** Imputações e suspensões do prazo que passaram para a que fica. */
  charges?: string[];
  chargeSuspensions?: string[];
  /** Profissões e etiquetas da absorvida, e as que a que fica ganhou; ausente nas unificações anteriores a elas. */
  labels?: { all: string[]; added: string[] };
  survivorParent: { from: string | null; to: string | null } | null;
  /** Nível de sigilo da que fica antes/depois, se a absorvida for mais restrita. */
  survivorConfidentiality: { from: number; to: number } | null;
};

type MergeRow = RowDataPacket & {
  mergeId: string; survivorId: string; absorbedId: string; absorbedName: string; reason: string;
  mergedAt: Date; undoneAt: Date | null; moved: unknown; snapshot: unknown;
};
const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;
const toMerge = (row: MergeRow): LawPersonMerge => ({
  id: row.mergeId, survivorId: row.survivorId, absorbedId: row.absorbedId, absorbedName: row.absorbedName, reason: row.reason,
  mergedAt: new Date(row.mergedAt).toISOString(), undoneAt: row.undoneAt ? new Date(row.undoneAt).toISOString() : null,
  moved: json<Record<string, number>>(row.moved),
});
const mergeColumns = `merge_id AS mergeId, survivor_person_id AS survivorId, absorbed_person_id AS absorbedId, absorbed_name AS absorbedName,
  reason, merged_at AS mergedAt, undone_at AS undoneAt, moved`;

export class PersonMergeService {
  private readonly protector: PersonDocumentProtector;

  constructor(private readonly pool: Pool, secret: string) {
    this.protector = new PersonDocumentProtector(secret);
  }

  /**
   * Possíveis duplicatas da pessoa (REI-842), só como sinal: mesmo nome, mesmo primeiro e último nome com a mesma data de
   * nascimento, ou o mesmo final de CPF/CNPJ junto com o mesmo primeiro nome ou a mesma data. Fora do sigilo do perfil, a
   * candidata não aparece.
   */
  async duplicates(session: LawSession, personId: string, role: LawRole): Promise<LawPersonDuplicate[]> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const [people] = await this.pool.execute<Array<RowDataPacket & { nature: string; fullName: string; birthDate: Date | string | null; level: number }>>(`
      SELECT person_nature AS nature, full_name AS fullName, birth_date AS birthDate, confidentiality_level AS level
      FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [...tenant, personId]);
    const person = people[0];
    if (!person) throw new PersonNotFoundError();
    const name = person.fullName.trim();
    const first = name.split(/\s+/)[0] ?? name;
    const last = name.split(/\s+/).at(-1) ?? name;
    const birth = person.birthDate ?? null;
    const [byName] = await this.pool.execute<Array<RowDataPacket & { id: string; fullName: string; birthDate: Date | string | null; level: number; sameName: number; nameBirth: number }>>(`
      SELECT person_id AS id, full_name AS fullName, birth_date AS birthDate, confidentiality_level AS level,
        full_name = ? AS sameName,
        (birth_date IS NOT NULL AND birth_date = ? AND SUBSTRING_INDEX(full_name, ' ', 1) = ? AND SUBSTRING_INDEX(full_name, ' ', -1) = ?) AS nameBirth
      FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_nature = ? AND person_id <> ?
        AND (full_name = ? OR (birth_date IS NOT NULL AND birth_date = ? AND SUBSTRING_INDEX(full_name, ' ', 1) = ? AND SUBSTRING_INDEX(full_name, ' ', -1) = ?))
      ORDER BY full_name, person_id LIMIT 10`,
    [name, birth, first, last, ...tenant, person.nature, personId, name, birth, first, last]);
    const [byHint] = await this.pool.execute<Array<RowDataPacket & { id: string; fullName: string; birthDate: Date | string | null; level: number }>>(`
      SELECT DISTINCT p.person_id AS id, p.full_name AS fullName, p.birth_date AS birthDate, p.confidentiality_level AS level
      FROM law_person_documents mine
      JOIN law_person_documents other ON other.organization_id = mine.organization_id AND other.unit_id = mine.unit_id
        AND other.document_type = mine.document_type AND other.number_hint = mine.number_hint AND other.person_id <> mine.person_id
      JOIN law_people p ON p.organization_id = other.organization_id AND p.unit_id = other.unit_id AND p.person_id = other.person_id
      WHERE mine.organization_id = ? AND mine.unit_id = ? AND mine.person_id = ? AND mine.number_hint IS NOT NULL
        AND p.person_nature = ? AND (SUBSTRING_INDEX(p.full_name, ' ', 1) = ? OR (p.birth_date IS NOT NULL AND p.birth_date = ?))
      LIMIT 10`, [...tenant, personId, person.nature, first, birth]);
    const found = new Map<string, { id: string; fullName: string; birthDate: Date | string | null; level: number; reasons: Set<LawPersonDuplicateReason> }>();
    const add = (row: { id: string; fullName: string; birthDate: Date | string | null; level: number }, reason: LawPersonDuplicateReason) => {
      const entry = found.get(row.id) ?? { ...row, reasons: new Set<LawPersonDuplicateReason>() };
      entry.reasons.add(reason);
      found.set(row.id, entry);
    };
    for (const row of byName) {
      if (Number(row.sameName)) add(row, 'same_name');
      if (Number(row.nameBirth)) add(row, 'name_birth_date');
    }
    for (const row of byHint) add(row, 'document_hint');
    // Pares que alguém já conferiu como pessoas diferentes não voltam a aparecer na ficha.
    const [dismissed] = await this.pool.execute<Array<RowDataPacket & { first: string; second: string }>>(`
      SELECT first_person_id AS first, second_person_id AS second FROM law_person_duplicate_dismissals
      WHERE organization_id = ? AND unit_id = ? AND (first_person_id = ? OR second_person_id = ?)`, [...tenant, personId, personId]);
    for (const pair of dismissed) found.delete(pair.first === personId ? pair.second : pair.first);
    const visible = [...found.values()].filter((entry) => canReadPersonData(Number(entry.level ?? 0), role)).slice(0, 10);
    const documents = await this.mainDocuments(session, visible.map((entry) => entry.id));
    return visible.map((entry) => ({
      id: entry.id, fullName: entry.fullName, birthDate: calendarDate(entry.birthDate), document: documents.get(entry.id) ?? null,
      reasons: [...entry.reasons],
    }));
  }

  /**
   * Revisão de toda a unidade (Jorge, 30/12/2026): os mesmos sinais da ficha, par a par. Os sinais mais fortes vêm primeiro; o par
   * marcado como pessoas diferentes fica de fora, ou é o único que aparece com `dismissed`.
   */
  async pairs(session: LawSession, role: LawRole, dismissed = false): Promise<LawPersonDuplicatePairs> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const readable = (alias: string) => `(? IN ('judge', 'lead') OR ${alias}.confidentiality_level = 0 OR (${alias}.confidentiality_level = 1 AND ? = 'server'))`;
    const found = `
      SELECT a.person_id AS first, b.person_id AS second, 'same_name' AS reason FROM law_people a
      JOIN law_people b ON b.organization_id = a.organization_id AND b.unit_id = a.unit_id AND b.person_nature = a.person_nature
        AND b.full_name = a.full_name AND b.person_id > a.person_id
      WHERE a.organization_id = ? AND a.unit_id = ? AND ${readable('a')} AND ${readable('b')}
      UNION ALL
      SELECT a.person_id, b.person_id, 'name_birth_date' FROM law_people a
      JOIN law_people b ON b.organization_id = a.organization_id AND b.unit_id = a.unit_id AND b.person_nature = a.person_nature
        AND b.birth_date = a.birth_date AND SUBSTRING_INDEX(b.full_name, ' ', 1) = SUBSTRING_INDEX(a.full_name, ' ', 1)
        AND SUBSTRING_INDEX(b.full_name, ' ', -1) = SUBSTRING_INDEX(a.full_name, ' ', -1) AND b.person_id > a.person_id
      WHERE a.organization_id = ? AND a.unit_id = ? AND ${readable('a')} AND ${readable('b')}
      UNION ALL
      SELECT a.person_id, b.person_id, 'document_hint' FROM law_person_documents mine
      JOIN law_person_documents other ON other.organization_id = mine.organization_id AND other.unit_id = mine.unit_id
        AND other.document_type = mine.document_type AND other.number_hint = mine.number_hint AND other.person_id > mine.person_id
      JOIN law_people a ON a.organization_id = mine.organization_id AND a.unit_id = mine.unit_id AND a.person_id = mine.person_id
      JOIN law_people b ON b.organization_id = other.organization_id AND b.unit_id = other.unit_id AND b.person_id = other.person_id
        AND b.person_nature = a.person_nature AND (SUBSTRING_INDEX(b.full_name, ' ', 1) = SUBSTRING_INDEX(a.full_name, ' ', 1) OR b.birth_date = a.birth_date)
      WHERE mine.organization_id = ? AND mine.unit_id = ? AND mine.number_hint IS NOT NULL AND ${readable('a')} AND ${readable('b')}`;
    const scope = [...tenant, role, role, role, role];
    const [rows] = await this.pool.execute<Array<RowDataPacket & { first: string; second: string; reasons: string }>>(`
      SELECT found.first, found.second, GROUP_CONCAT(DISTINCT found.reason ORDER BY found.reason) AS reasons
      FROM (${found}) found
      LEFT JOIN law_person_duplicate_dismissals d ON d.organization_id = ? AND d.unit_id = ? AND d.first_person_id = found.first AND d.second_person_id = found.second
      JOIN law_people named ON named.organization_id = ? AND named.unit_id = ? AND named.person_id = found.first
      WHERE d.first_person_id IS ${dismissed ? 'NOT ' : ''}NULL
      GROUP BY found.first, found.second, named.full_name
      ORDER BY COUNT(DISTINCT found.reason) DESC, named.full_name, found.first, found.second
      LIMIT ${LAW_PERSON_DUPLICATE_PAIRS_LIMIT + 1}`, [...scope, ...scope, ...scope, ...tenant, ...tenant]);
    const shown = rows.slice(0, LAW_PERSON_DUPLICATE_PAIRS_LIMIT);
    const people = await this.pairPeople(session, [...new Set(shown.flatMap((row) => [row.first, row.second]))]);
    const [[count]] = await this.pool.execute<Array<RowDataPacket & { total: number }>>(
      'SELECT COUNT(*) AS total FROM law_person_duplicate_dismissals WHERE organization_id = ? AND unit_id = ?', tenant);
    return {
      pairs: shown.flatMap((row) => {
        const [first, second] = [people.get(row.first), people.get(row.second)];
        return first && second ? [{ people: [first, second] as [LawDuplicatePerson, LawDuplicatePerson], reasons: row.reasons.split(',') as LawPersonDuplicateReason[] }] : [];
      }),
      more: rows.length > LAW_PERSON_DUPLICATE_PAIRS_LIMIT, dismissed: Number(count?.total ?? 0),
    };
  }

  private async pairPeople(session: LawSession, ids: readonly string[]): Promise<Map<string, LawDuplicatePerson>> {
    if (!ids.length) return new Map();
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; fullName: string; nature: LawPersonNature; birthDate: Date | string | null;
      createdAt: Date; city: string | null; processes: number }>>(`
      SELECT p.person_id AS id, p.full_name AS fullName, p.person_nature AS nature, p.birth_date AS birthDate, p.created_at AS createdAt,
        (SELECT a.city FROM law_person_addresses a WHERE a.organization_id = p.organization_id AND a.unit_id = p.unit_id AND a.person_id = p.person_id
          ORDER BY a.position LIMIT 1) AS city,
        (SELECT COUNT(*) FROM law_process_people l WHERE l.organization_id = p.organization_id AND l.unit_id = p.unit_id AND l.person_id = p.person_id) AS processes
      FROM law_people p WHERE p.organization_id = ? AND p.unit_id = ? AND p.person_id IN (${ids.map(() => '?').join(', ')})`,
    [session.tenant.organizationId, session.tenant.unitId, ...ids]);
    const documents = await this.mainDocuments(session, ids);
    return new Map(rows.map((row) => [row.id, { id: row.id, fullName: row.fullName, nature: row.nature, birthDate: calendarDate(row.birthDate), city: row.city,
      processes: Number(row.processes), document: documents.get(row.id) ?? null, createdAt: new Date(row.createdAt).toISOString() }]));
  }

  /** Marca o par como pessoas diferentes, ou desfaz a marca. Repetir não muda nada nem repete a auditoria. */
  async setDifferent(session: LawSession, personIds: readonly string[], different: boolean): Promise<void> {
    const [first, second] = [...personIds].sort((a, b) => (a < b ? -1 : 1));
    if (!first || !second || first === second) throw new TypeError('Duplicate pair is invalid.');
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [found] = await connection.execute<RowDataPacket[]>(`SELECT person_id FROM law_people
        WHERE organization_id = ? AND unit_id = ? AND person_id IN (?, ?) ORDER BY person_id FOR SHARE`, [...tenant, first, second]);
      if (found.length !== 2) throw new PersonNotFoundError();
      const [result] = different
        ? await connection.execute<ResultSetHeader>(`INSERT IGNORE INTO law_person_duplicate_dismissals
          (organization_id, unit_id, first_person_id, second_person_id, dismissed_by_issuer, dismissed_by_subject) VALUES (?, ?, ?, ?, ?, ?)`,
        [...tenant, first, second, session.issuer, session.subject])
        : await connection.execute<ResultSetHeader>(`DELETE FROM law_person_duplicate_dismissals
          WHERE organization_id = ? AND unit_id = ? AND first_person_id = ? AND second_person_id = ?`, [...tenant, first, second]);
      if (result.affectedRows > 0) {
        await recordAudit(connection, session, { action: different ? 'person.duplicate.dismissed' : 'person.duplicate.restored', resourceType: 'person', resourceId: first,
          data: { otherPersonId: second } });
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async mainDocuments(session: LawSession, ids: readonly string[]) {
    const result = new Map<string, { type: LawPersonDocumentType; masked: string }>();
    if (!ids.length) return result;
    const [rows] = await this.pool.execute<Array<RowDataPacket & { personId: string; type: LawPersonDocumentType; cipher: Buffer }>>(`
      SELECT person_id AS personId, document_type AS type, number_ciphertext AS cipher FROM law_person_documents
      WHERE organization_id = ? AND unit_id = ? AND person_id IN (${ids.map(() => '?').join(', ')}) ORDER BY position`,
    [session.tenant.organizationId, session.tenant.unitId, ...ids]);
    const byPerson = new Map<string, Array<{ type: LawPersonDocumentType; number: string }>>();
    for (const row of rows) byPerson.set(row.personId, [...(byPerson.get(row.personId) ?? []), { type: row.type, number: this.protector.open(Buffer.from(row.cipher)) }]);
    for (const [personId, list] of byPerson) {
      const main = pickMainDocument(list);
      if (main) result.set(personId, { type: main.type, masked: maskDocument(main.type, main.number) });
    }
    return result;
  }

  /** Unificações em que esta pessoa ficou, da mais recente para a mais antiga. */
  async list(session: LawSession, survivorId: string): Promise<LawPersonMerge[]> {
    const [rows] = await this.pool.execute<MergeRow[]>(`SELECT ${mergeColumns} FROM law_person_merges
      WHERE organization_id = ? AND unit_id = ? AND survivor_person_id = ? ORDER BY merged_at DESC, merge_id LIMIT 50`,
    [session.tenant.organizationId, session.tenant.unitId, survivorId]);
    return rows.map(toMerge);
  }

  /**
   * Unifica a pessoa \`absorbedId\` na \`survivorId\`, numa transação: documentos e contatos que a que fica não tem são
   * acrescentados; vínculos com processos, com pessoas jurídicas e órgãos subordinados passam para a que fica; a absorvida
   * é excluída. Tudo o que a absorvida tinha fica na foto da unificação, para desfazer. Recusa o que pede decisão humana.
   */
  async merge(session: LawSession, survivorId: string, input: LawPersonMergeInput): Promise<LawPersonMerge> {
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 5 || reason.length > 500) throw new TypeError('Merge reason is invalid.');
    const absorbedId = input.absorbedId;
    if (absorbedId === survivorId) throw new PersonMergeConflictError('same_person');
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // Trava as duas na mesma ordem (por id), para duas unificações cruzadas não se travarem.
      const [locked] = await connection.execute<RowDataPacket[]>(`SELECT * FROM law_people
        WHERE organization_id = ? AND unit_id = ? AND person_id IN (?, ?) ORDER BY person_id FOR UPDATE`, [...tenant, survivorId, absorbedId]);
      const survivor = locked.find((row) => row.person_id === survivorId);
      const absorbed = locked.find((row) => row.person_id === absorbedId);
      if (!survivor || !absorbed) throw new PersonNotFoundError();
      if (survivor.person_nature !== absorbed.person_nature) throw new PersonMergeConflictError('nature');
      const of = (id: string) => [...tenant, id];
      const snapshot: Snapshot = {
        version: 1, person: encodeRow(absorbed),
        lists: Object.fromEntries(LIST_TABLES.map((table) => [table, []])) as unknown as Snapshot['lists'],
        affiliationsAsMember: [], affiliationsAsCompany: [], processLinks: [],
        appended: Object.fromEntries(LIST_TABLES.map((table) => [table, []])) as unknown as Snapshot['appended'],
        movedProcesses: [], movedMemberCompanies: [], movedCompanyMembers: [], children: [], survivorParent: null,
        survivorConfidentiality: null,
      };
      const moved: Record<string, number> = {};

      // Sigilo: se a absorvida for mais restrita, a que fica herda o nível maior (contatos/documentos transferidos).
      const survivorLevel = Number(survivor.confidentiality_level ?? 0);
      const absorbedLevel = Number(absorbed.confidentiality_level ?? 0);
      if (absorbedLevel > survivorLevel) {
        await connection.execute(`UPDATE law_people SET confidentiality_level = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?`,
          [absorbedLevel, ...of(survivorId)]);
        snapshot.survivorConfidentiality = { from: survivorLevel, to: absorbedLevel };
      }

      // 1. Listas: o que a que fica não tem é acrescentado no fim, sem virar principal.
      const appendPlan: Array<{ table: ListTable; rows: Array<Record<string, unknown>> }> = [];
      for (const table of LIST_TABLES) {
        const [theirs] = await connection.execute<RowDataPacket[]>(`SELECT * FROM ${table} WHERE organization_id = ? AND unit_id = ? AND person_id = ? ORDER BY position`, of(absorbedId));
        const [ours] = await connection.execute<RowDataPacket[]>(`SELECT * FROM ${table} WHERE organization_id = ? AND unit_id = ? AND person_id = ? ORDER BY position`, of(survivorId));
        snapshot.lists[table] = theirs.map(encodeRow);
        const rows: Array<Record<string, unknown>> = [];
        if (table === 'law_person_documents') {
          const plain = (row: RowDataPacket) => this.protector.open(Buffer.from(row.number_ciphertext as Buffer));
          const kept = ours.map((row) => ({ type: String(row.document_type), number: plain(row) }));
          for (const row of theirs) {
            const type = String(row.document_type);
            const number = plain(row);
            if (kept.some((document) => document.type === type && document.number === number)) continue;
            // CPF e CNPJ são um só por pessoa: números diferentes não são a mesma pessoa sem conferência.
            if ((type === 'cpf' || type === 'cnpj') && kept.some((document) => document.type === type)) throw new PersonMergeConflictError('documents');
            kept.push({ type, number });
            rows.push(row);
          }
        } else {
          const keys = new Set(ours.map((row) => listItemKey(table, row)));
          for (const row of theirs) {
            const key = listItemKey(table, row);
            if (keys.has(key)) continue;
            keys.add(key);
            rows.push(row);
          }
        }
        if (ours.length + rows.length > LAW_PERSON_LIST_MAX) throw new PersonMergeConflictError('list_full');
        const last = ours.reduce((max, row) => Math.max(max, Number(row.position)), -1);
        appendPlan.push({ table, rows: rows.map((row, index) => ({ ...row, person_id: survivorId, position: last + 1 + index,
          ...('is_primary' in row ? { is_primary: 0 } : {}) })) });
        snapshot.appended[table] = rows.map((row) => listItemKey(table, row));
        if (rows.length) moved[MOVED_LABELS[table]] = rows.length;
      }

      // 2. Processos: o vínculo passa para a que fica; se ela já atua no processo com o mesmo papel, o repetido sai.
      const [links] = await connection.execute<RowDataPacket[]>(`SELECT * FROM law_process_people
        WHERE organization_id = ? AND unit_id = ? AND person_id = ? FOR UPDATE`, of(absorbedId));
      snapshot.processLinks = links.map(encodeRow);
      for (const link of links) {
        const [same] = await connection.execute<RowDataPacket[]>(`SELECT role_code AS role, indicted_on AS indictedOn FROM law_process_people
          WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? FOR UPDATE`, [...tenant, link.process_id, survivorId]);
        if (same[0]) {
          if (same[0].role !== link.role_code) throw new PersonMergeConflictError('process_role');
          if (link.indicted_on && !same[0].indictedOn) {
            await connection.execute('UPDATE law_process_people SET indicted_on = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?',
              [link.indicted_on, ...tenant, link.process_id, survivorId]);
            (snapshot.indictedProcesses ??= []).push(String(link.process_id));
          }
          await connection.execute(`DELETE FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`,
            [...tenant, link.process_id, absorbedId]);
        } else {
          await connection.execute(`UPDATE law_process_people SET person_id = ? WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`,
            [survivorId, ...tenant, link.process_id, absorbedId]);
          snapshot.movedProcesses.push(String(link.process_id));
        }
      }
      if (snapshot.movedProcesses.length) moved.processes = snapshot.movedProcesses.length;

      // 3. Vínculos com pessoas jurídicas, dos dois lados.
      const [asMember] = await connection.execute<RowDataPacket[]>(`SELECT * FROM law_person_affiliations
        WHERE organization_id = ? AND unit_id = ? AND person_id = ? ORDER BY position`, of(absorbedId));
      const [asCompany] = await connection.execute<RowDataPacket[]>(`SELECT * FROM law_person_affiliations
        WHERE organization_id = ? AND unit_id = ? AND company_id = ?`, of(absorbedId));
      snapshot.affiliationsAsMember = asMember.map(encodeRow);
      snapshot.affiliationsAsCompany = asCompany.map(encodeRow);
      const [ownAffiliations] = await connection.execute<RowDataPacket[]>(`SELECT company_id AS companyId, position FROM law_person_affiliations
        WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, of(survivorId));
      let nextAffiliation = ownAffiliations.reduce((max, row) => Math.max(max, Number(row.position)), -1) + 1;
      for (const row of asMember) {
        if (row.company_id === survivorId || ownAffiliations.some((own) => own.companyId === row.company_id)) continue;
        await connection.execute(`UPDATE law_person_affiliations SET person_id = ?, position = ?
          WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND company_id = ?`,
        [survivorId, nextAffiliation++, ...tenant, absorbedId, row.company_id]);
        snapshot.movedMemberCompanies.push(String(row.company_id));
      }
      for (const row of asCompany) {
        if (row.person_id === survivorId) continue;
        const [already] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_person_affiliations
          WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND company_id = ?`, [...tenant, row.person_id, survivorId]);
        if (already[0]) continue;
        await connection.execute(`UPDATE law_person_affiliations SET company_id = ?
          WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND company_id = ?`, [survivorId, ...tenant, row.person_id, absorbedId]);
        snapshot.movedCompanyMembers.push(String(row.person_id));
      }
      const affiliations = snapshot.movedMemberCompanies.length + snapshot.movedCompanyMembers.length;
      if (affiliations) moved.affiliations = affiliations;

      // 4. Órgãos subordinados (REI-799): passam para a que fica, com a mesma conferência de ciclo e de 6 níveis.
      if (survivor.parent_person_id === absorbedId) {
        const to = (absorbed.parent_person_id as string | null) ?? null;
        await connection.execute(`UPDATE law_people SET parent_person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [to, ...of(survivorId)]);
        snapshot.survivorParent = { from: absorbedId, to };
      }
      const [children] = await connection.execute<RowDataPacket[]>(`SELECT person_id AS id FROM law_people
        WHERE organization_id = ? AND unit_id = ? AND parent_person_id = ? AND person_id <> ? FOR UPDATE`, [...tenant, absorbedId, survivorId]);
      for (const child of children) {
        await assertOrganParent(connection, session, String(child.id), 'legal', survivorId, true);
        await connection.execute(`UPDATE law_people SET parent_person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [survivorId, ...of(String(child.id))]);
        snapshot.children.push(String(child.id));
      }
      if (snapshot.children.length) moved.subordinates = snapshot.children.length;

      // Prisões, listas de controle e imputações: tudo passa para a que fica. Duas ativas no mesmo processo pedem decisão humana.
      const move = async (table: OwnedTable, id: string) => {
        const [owned] = await connection.execute<RowDataPacket[]>(`SELECT ${id} AS id FROM ${table} WHERE organization_id = ? AND unit_id = ? AND person_id = ? FOR UPDATE`, of(absorbedId));
        if (!owned.length) return [];
        try {
          await connection.execute(`UPDATE ${table} SET person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [survivorId, ...of(absorbedId)]);
        } catch (error) {
          if ((error as { code?: string }).code === 'ER_DUP_ENTRY') throw new PersonMergeConflictError('custody');
          throw error;
        }
        return owned.map((row) => String(row.id));
      };
      snapshot.custodies = await move('law_person_custodies', 'custody_id');
      snapshot.controlRecords = await move('law_control_list_records', 'record_id');
      snapshot.charges = await move('law_process_charges', 'charge_id');
      snapshot.chargeSuspensions = await move('law_process_charge_suspensions', 'suspension_id');
      if (snapshot.charges.length) moved.charges = snapshot.charges.length;
      if (snapshot.custodies.length) moved.custodies = snapshot.custodies.length;
      if (snapshot.controlRecords.length) moved.controlRecords = snapshot.controlRecords.length;

      const labelsOf = async (id: string) => (await connection.execute<Array<RowDataPacket & { id: string; kind: string }>>(`SELECT l.label_id AS id, b.kind AS kind
        FROM law_person_label_links l JOIN law_person_labels b ON b.organization_id = l.organization_id AND b.unit_id = l.unit_id AND b.label_id = l.label_id
        WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id = ?`, of(id)))[0];
      const [ownLabels, theirLabels] = [await labelsOf(survivorId), await labelsOf(absorbedId)];
      const newLabels = theirLabels.filter((label) => !ownLabels.some((own) => own.id === label.id));
      for (const kind of ['profession', 'tag']) {
        if ([...ownLabels, ...newLabels].filter((label) => label.kind === kind).length > LAW_PERSON_LIST_MAX) throw new PersonMergeConflictError('list_full');
      }
      snapshot.labels = { all: theirLabels.map((label) => label.id), added: newLabels.map((label) => label.id) };
      for (const id of snapshot.labels.added) await insertRow(connection, 'law_person_label_links', { organization_id: tenant[0], unit_id: tenant[1], person_id: survivorId, label_id: id });
      if (snapshot.labels.added.length) moved.labels = snapshot.labels.added.length;

      // 5. Sai a absorvida (as listas dela, em cascata) e entram na que fica os itens que ela não tinha.
      await connection.execute(`DELETE FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, of(absorbedId));
      for (const plan of appendPlan) for (const row of plan.rows) await insertRow(connection, plan.table, row);
      await connection.execute(`UPDATE law_people SET updated_at = CURRENT_TIMESTAMP(3) WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, of(survivorId));
      await applyPersonBirthDateRules(connection, session, survivorId);
      if (snapshot.custodies.length || snapshot.movedProcesses.length) {
        await reconcileCustodyPriorities(connection, session, await defendantProcesses(connection, session.tenant, survivorId));
      }

      const mergeId = randomUUID();
      await connection.execute(`INSERT INTO law_person_merges (organization_id, unit_id, merge_id, survivor_person_id, absorbed_person_id,
          absorbed_name, reason, snapshot, moved, merged_by_issuer, merged_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...tenant, mergeId, survivorId, absorbedId, String(absorbed.full_name), reason, JSON.stringify(snapshot), JSON.stringify(moved),
        session.issuer, session.subject]);
      // A auditoria guarda os ids e as contagens; o motivo e os dados da absorvida ficam só no registro da unificação.
      const audit = await recordAudit(connection, session, { action: 'person.merged', resourceType: 'person', resourceId: survivorId,
        data: { mergeId, absorbedId, moved } });
      if (audit.affectedRows !== 1) throw new Error('Person merge audit event was not recorded.');
      const [rows] = await connection.execute<MergeRow[]>(`SELECT ${mergeColumns} FROM law_person_merges
        WHERE organization_id = ? AND unit_id = ? AND merge_id = ?`, [...tenant, mergeId]);
      await connection.commit();
      return toMerge(rows[0]!);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * Desfaz a unificação pela foto: a absorvida volta com o mesmo id, as listas e os vínculos que tinha; o que tinha sido
   * acrescentado na que fica sai. O que a que fica ganhou depois da unificação continua com ela.
   */
  async undo(session: LawSession, mergeId: string): Promise<LawPersonMerge> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<MergeRow[]>(`SELECT ${mergeColumns}, snapshot FROM law_person_merges
        WHERE organization_id = ? AND unit_id = ? AND merge_id = ? FOR UPDATE`, [...tenant, mergeId]);
      const merge = rows[0];
      if (!merge) throw new PersonMergeNotFoundError();
      if (merge.undoneAt) throw new PersonMergeAlreadyUndoneError();
      const snapshot = json<Snapshot>(merge.snapshot);
      const { survivorId, absorbedId } = merge;
      const [people] = await connection.execute<RowDataPacket[]>(`SELECT person_id AS id, parent_person_id AS parentId FROM law_people
        WHERE organization_id = ? AND unit_id = ? AND person_id IN (?, ?) FOR UPDATE`, [...tenant, survivorId, absorbedId]);
      if (!people.some((row) => row.id === survivorId) || people.some((row) => row.id === absorbedId)) throw new PersonMergeUndoConflictError();

      // 1. Sai da que fica o que tinha vindo da absorvida (um item por chave).
      for (const table of LIST_TABLES) {
        const keys = [...snapshot.appended[table]];
        if (!keys.length) continue;
        const [ours] = await connection.execute<RowDataPacket[]>(`SELECT * FROM ${table} WHERE organization_id = ? AND unit_id = ? AND person_id = ? ORDER BY position`, [...tenant, survivorId]);
        for (const row of ours) {
          const index = keys.indexOf(listItemKey(table, row));
          if (index < 0) continue;
          keys.splice(index, 1);
          await connection.execute(`DELETE FROM ${table} WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND position = ?`, [...tenant, survivorId, row.position]);
        }
      }

      // 2. Volta a absorvida, com o órgão superior se ele ainda existe, e as listas dela.
      const person = decodeRow(snapshot.person);
      if (person.parent_person_id) {
        const [parent] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?`,
          [...tenant, person.parent_person_id]);
        if (!parent[0]) person.parent_person_id = null;
      }
      await insertRow(connection, 'law_people', person);
      for (const table of LIST_TABLES) for (const row of snapshot.lists[table]) await insertRow(connection, table, decodeRow(row));
      for (const id of snapshot.labels?.added ?? []) {
        await connection.execute('DELETE FROM law_person_label_links WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND label_id = ?', [...tenant, survivorId, id]);
      }
      for (const id of snapshot.labels?.all ?? []) {
        await insertRow(connection, 'law_person_label_links', { organization_id: tenant[0], unit_id: tenant[1], person_id: absorbedId, label_id: id }, true);
      }

      // 3. Processos: o vínculo que passou volta; o que era repetido é recriado, e o indiciamento herdado sai da que ficou.
      // Só sai a data que ela ainda tem como herdou: a que a unidade corrigiu depois da unificação fica.
      for (const link of snapshot.processLinks.map((row) => decodeRow(row)).filter((row) => snapshot.indictedProcesses?.includes(String(row.process_id)))) {
        await connection.execute('UPDATE law_process_people SET indicted_on = NULL WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ? AND indicted_on = ?',
          [...tenant, link.process_id, survivorId, link.indicted_on]);
      }
      for (const encoded of snapshot.processLinks) {
        const link = decodeRow(encoded);
        if (snapshot.movedProcesses.includes(String(link.process_id))) {
          const [result] = await connection.execute(`UPDATE law_process_people SET person_id = ?
            WHERE organization_id = ? AND unit_id = ? AND process_id = ? AND person_id = ?`, [absorbedId, ...tenant, link.process_id, survivorId]);
          if ((result as { affectedRows: number }).affectedRows === 1) continue;
        }
        await insertRow(connection, 'law_process_people', link, true);
      }

      // Prisões e registros de listas de controle que passaram voltam. Os criados depois acompanham o vínculo com o processo: se ele volta,
      // voltam com ele, ou a prisão ficaria ativa sem réu vinculado para encerrá-la. Os demais ficam com a que ficou.
      for (const [table, column, ids] of [['law_person_custodies', 'custody_id', snapshot.custodies], ['law_control_list_records', 'record_id', snapshot.controlRecords],
        ['law_process_charges', 'charge_id', snapshot.charges], ['law_process_charge_suspensions', 'suspension_id', snapshot.chargeSuspensions]] as const) {
        for (const id of ids ?? []) {
          await connection.execute(`UPDATE ${table} SET person_id = ? WHERE organization_id = ? AND unit_id = ? AND ${column} = ? AND person_id = ?`,
            [absorbedId, ...tenant, id, survivorId]);
        }
      }
      for (const table of OWNED_TABLES) {
        for (const processId of snapshot.movedProcesses) {
          await connection.execute(`UPDATE ${table} SET person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND process_id = ?
              AND created_at >= (SELECT merged_at FROM law_person_merges WHERE organization_id = ? AND unit_id = ? AND merge_id = ?)`,
          [absorbedId, ...tenant, survivorId, processId, ...tenant, mergeId]);
        }
      }
      if (snapshot.custodies?.length || snapshot.movedProcesses.length) {
        const both = [...await defendantProcesses(connection, session.tenant, survivorId), ...await defendantProcesses(connection, session.tenant, absorbedId)];
        await reconcileCustodyPriorities(connection, session, both);
      }

      // 4. Vínculos com pessoas jurídicas: os que passaram voltam; os demais, se a outra ponta ainda existe, são recriados.
      for (const company of snapshot.movedMemberCompanies) {
        await connection.execute(`DELETE FROM law_person_affiliations WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND company_id = ?`,
          [...tenant, survivorId, company]);
      }
      for (const member of snapshot.movedCompanyMembers) {
        await connection.execute(`DELETE FROM law_person_affiliations WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND company_id = ?`,
          [...tenant, member, survivorId]);
      }
      for (const encoded of [...snapshot.affiliationsAsMember, ...snapshot.affiliationsAsCompany]) {
        const row = decodeRow(encoded);
        const other = row.person_id === absorbedId ? row.company_id : row.person_id;
        const [exists] = await connection.execute<RowDataPacket[]>(`SELECT 1 FROM law_people WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [...tenant, other]);
        if (exists[0]) await insertRow(connection, 'law_person_affiliations', row, true);
      }

      // 5. Subordinados que ainda estão na que fica voltam para a absorvida; o órgão superior da que fica, se não mudou.
      for (const child of snapshot.children) {
        await connection.execute(`UPDATE law_people SET parent_person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND parent_person_id = ?`,
          [absorbedId, ...tenant, child, survivorId]);
      }
      const survivorRow = people.find((row) => row.id === survivorId)!;
      if (snapshot.survivorParent && (survivorRow.parentId ?? null) === snapshot.survivorParent.to) {
        await connection.execute(`UPDATE law_people SET parent_person_id = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ?`,
          [absorbedId, ...tenant, survivorId]);
      }
      if (snapshot.survivorConfidentiality) {
        await connection.execute(`UPDATE law_people SET confidentiality_level = ? WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND confidentiality_level = ?`,
          [snapshot.survivorConfidentiality.from, ...tenant, survivorId, snapshot.survivorConfidentiality.to]);
      }
      await connection.execute(`UPDATE law_people SET updated_at = CURRENT_TIMESTAMP(3) WHERE organization_id = ? AND unit_id = ? AND person_id = ?`, [...tenant, survivorId]);

      await connection.execute(`UPDATE law_person_merges SET undone_at = CURRENT_TIMESTAMP(3), undone_by_issuer = ?, undone_by_subject = ?
        WHERE organization_id = ? AND unit_id = ? AND merge_id = ?`, [session.issuer, session.subject, ...tenant, mergeId]);
      const audit = await recordAudit(connection, session, { action: 'person.merge.undone', resourceType: 'person', resourceId: survivorId,
        data: { mergeId, absorbedId } });
      if (audit.affectedRows !== 1) throw new Error('Person merge undo audit event was not recorded.');
      const [after] = await connection.execute<MergeRow[]>(`SELECT ${mergeColumns} FROM law_person_merges
        WHERE organization_id = ? AND unit_id = ? AND merge_id = ?`, [...tenant, mergeId]);
      await connection.commit();
      return toMerge(after[0]!);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

function calendarDate(value: Date | string | null): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/**
 * Preenche o sinal de documento parcial das linhas gravadas antes da migração 083 (REI-842), em lotes. Abre o número só
 * para calcular o sinal; nada sai da rotina além da contagem.
 */
export class PersonDocumentHintBackfill {
  private readonly protector: PersonDocumentProtector;

  constructor(private readonly pool: Pool, secret: string) {
    this.protector = new PersonDocumentProtector(secret);
  }

  async run(batch = 500): Promise<number> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { organizationId: string; unitId: string; personId: string; position: number;
      type: LawPersonDocumentType; cipher: Buffer }>>(`
      SELECT organization_id AS organizationId, unit_id AS unitId, person_id AS personId, position, document_type AS type, number_ciphertext AS cipher
      FROM law_person_documents WHERE number_hint IS NULL AND document_type IN ('cpf', 'cnpj') LIMIT ${Math.max(1, Math.min(5000, Math.trunc(batch)))}`);
    for (const row of rows) {
      const hint = this.protector.hint(row.type, this.protector.open(Buffer.from(row.cipher)));
      await this.pool.execute(`UPDATE law_person_documents SET number_hint = ?
        WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND position = ? AND number_hint IS NULL`,
      [hint, row.organizationId, row.unitId, row.personId, row.position]);
    }
    return rows.length;
  }
}

const idParams = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 64 } } } as const;
const errorResponse = { type: 'object', required: ['error'], properties: { error: { type: 'string' } } } as const;

export function registerPersonMergeRoutes(app: FastifyInstance, pool: Pool, secret: string): void {
  const merges = new PersonMergeService(pool, secret);
  registerDomainErrors(app, personMergeErrors);
  const invalid: readonly DomainErrorMapping[] = [[TypeError, 422, 'invalid_merge']];

  app.get<{ Params: { id: string } }>('/people/:id/duplicates', {
    schema: { params: idParams, response: { 200: lawPersonDuplicatesSchema, 403: errorResponse, 404: errorResponse } },
    config: { permission: 'person.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return { duplicates: await merges.duplicates(session, request.params.id, authorization.role) };
  });

  // Revisão de duplicados da unidade: fica com quem pode unificar, que lê todos os graus.
  app.get<{ Querystring: { dismissed?: boolean } }>('/people/duplicates', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { dismissed: { type: 'boolean' } } },
      response: { 200: lawPersonDuplicatePairsSchema, 403: errorResponse } },
    config: { permission: 'person.merge' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return merges.pairs(session, authorization.role, request.query.dismissed);
  });

  for (const [action, different] of [['dismiss', true], ['restore', false]] as const) {
    app.post<{ Body: { personIds: string[] } }>(`/people/duplicates/${action}`, {
      schema: { body: lawPersonDuplicatePairInputSchema, response: { 403: errorResponse, 404: errorResponse, 422: errorResponse } },
      config: { permission: 'person.merge', errors: invalid },
    }, async (request, reply) => {
      await merges.setDifferent(lawContext(request).session, request.body.personIds, different);
      return reply.code(204).send();
    });
  }

  app.get<{ Params: { id: string } }>('/people/:id/merges', {
    schema: { params: idParams, response: { 200: lawPersonMergesSchema, 403: errorResponse } },
    config: { permission: 'person.merge' },
  }, async (request) => ({ merges: await merges.list(lawContext(request).session, request.params.id) }));

  app.post<{ Params: { id: string }; Body: LawPersonMergeInput }>('/people/:id/merge', {
    schema: { params: idParams, body: lawPersonMergeInputSchema, response: { 201: lawPersonMergeSchema, 403: errorResponse, 404: errorResponse, 409: errorResponse, 422: errorResponse } },
    config: { permission: 'person.merge', errors: invalid },
  }, async (request, reply) => reply.code(201).send(await merges.merge(lawContext(request).session, request.params.id, request.body)));

  app.post<{ Params: { id: string } }>('/people/merges/:id/undo', {
    schema: { params: idParams, response: { 200: lawPersonMergeSchema, 403: errorResponse, 404: errorResponse, 409: errorResponse } },
    config: { permission: 'person.merge' },
  }, async (request) => merges.undo(lawContext(request).session, request.params.id));
}
