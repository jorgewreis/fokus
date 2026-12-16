import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import {
  LAW_PERSON_DOCUMENT_TYPES,
  LAW_PERSON_NATURES,
  isLawPersonDataOfNature,
  isLawPersonRegistration,
  isLawPersonUpdate,
  lawPhoneCategoryOf,
  lawPersonProcessesSchema,
  lawPeopleSummarySchema,
  lawPersonDetailSchema,
  lawPersonRegistrationSchema,
  lawPersonListItemSchema,
  lawPeopleListPageSchema,
  LAW_PEOPLE_CURSOR_MAX_LENGTH,
  lawPersonUpdateSchema,
  lawOrganStructureSchema,
  type LawOrganStructure,
  type LawPeopleSummary,
  type LawPerson,
  type LawPersonListItem,
  type LawPersonAddress,
  type LawPersonDetail,
  type LawPersonDocument,
  type LawPersonDocumentType,
  type LawPersonCompanyLink,
  type LawPersonEmail,
  type LawPersonNature,
  type LawPersonPhone,
  type LawPersonProcesses,
  type LawPersonWhatsapp,
  type LawPhoneCategory,
  type LawPersonRegistration,
  type LawPersonUpdate,
  type LawProcessPersonRole,
} from '@fokus/contracts';
import { isValidCpf, type LawSession } from '@fokus/auth';
import { hasLawPermission, processVisibilitySql, type LawRole } from './authorization.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { maskDocument, pickMainDocument } from './document-mask.js';
import {
  assertOrganParent, excludeSubtreeSql, ORGAN_REFUSAL_CODES, organPaths, PersonHasSubordinatesError, PersonOrganConflictError, PersonOrganError,
  readOrganStructure,
} from './organ-hierarchy.js';
import { ProcessPeopleService } from './process-people.js';
import { formatCnjNumber } from './processes.js';

type PersonRow = RowDataPacket & {
  personId: string;
  nature: LawPersonNature;
  fullName: string;
  tradeName: string | null;
  birthDate: Date | string | null;
  birthplace: string | null;
  parentId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};
type DocumentRow = RowDataPacket & { documentType: LawPersonDocumentType; numberCiphertext: Buffer; issuer: string | null };
type AddressRow = RowDataPacket & {
  street: string; streetNumber: string | null; complement: string | null; district: string | null;
  city: string; state: string; postalCode: string | null;
};
type PhoneRow = RowDataPacket & { phoneNumber: string; label: string | null; category: LawPhoneCategory | null; isPrimary: number | boolean };
type WhatsappRow = RowDataPacket & { phoneNumber: string; label: string | null; isPrimary: number | boolean };
type LinkedProcessRow = RowDataPacket & {
  cnjDigits: string; role: LawProcessPersonRole; className: string | null; confidentialityLevel: number; linkedAt: Date | string;
};
type DuplicateRow = RowDataPacket & { personId: string; fullName: string };
type EmailRow = RowDataPacket & { email: string };
type CompanyRow = RowDataPacket & { companyId: string; companyName: string; role: string | null };
type MemberRow = RowDataPacket & { personId: string; fullName: string; role: string | null };
type NatureRow = RowDataPacket & { personId: string; nature: LawPersonNature };
type SummaryCounts = {
  total: number | string; naturalPeople: number | string | null; legalPeople: number | string | null;
  recent: number | string | null;
};
type SummaryRow = RowDataPacket & SummaryCounts;

export const LAW_PEOPLE_LIST_LIMIT = 200;
const RECENT_DAYS = 30;

export class PersonNotFoundError extends Error {}
/** O CPF ou CNPJ informado já pertence a outra pessoa da unidade. */
export class PersonTaxIdTakenError extends Error {}
/** Um vínculo aponta para quem não é pessoa jurídica da unidade. */
export class PersonCompanyInvalidError extends Error {}
/** Já existe pessoa de mesmo nome na unidade e o cadastro não foi confirmado (REI-705, regra 5.1 do PRD). */
export class PersonNameDuplicateError extends Error {
  constructor(readonly matches: ReadonlyArray<{ id: string; fullName: string }>) { super('A person with the same name exists.'); }
}
/** A pessoa tem vínculo com processo e não pode ser excluída (REI-746). */
export class PersonHasLinksError extends Error {}
/** A nova data de nascimento tornaria menor de 18 anos quem está vinculado como réu (REI-705). */
export class PersonDefendantUnderageError extends Error {}

/** Filtro da lista (REI-701): busca por parte do nome (ou do nome fantasia) e, se pedido, pela natureza. */
/** Cursor recebido fora do formato emitido por `encodePeopleCursor` (ou de outra busca): a tela recomeça do início. */
export class InvalidPeopleCursorError extends Error {}

/** `excludeSubtreeOf` (REI-799): deixa de fora a pessoa e todos os seus subordinados, para a busca do campo Órgão superior. */
export type PeopleListFilter = { query?: string; nature?: LawPersonNature; limit?: number; cursor?: string; excludeSubtreeOf?: string };
export type PeopleListPage = { people: LawPersonListItem[]; nextCursor: string | null };

/**
 * Cursor da lista (etapa 3 do plano de 12/12): a posição é o par (nome, id) da última pessoa da página, a mesma chave do
 * ORDER BY, em base64url. Opaco para a tela; não carrega filtros, que a tela repete a cada página.
 */
export function encodePeopleCursor(person: Pick<LawPerson, 'fullName' | 'id'>): string {
  return Buffer.from(JSON.stringify([person.fullName, person.id]), 'utf8').toString('base64url');
}

export function decodePeopleCursor(cursor: string): { fullName: string; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new InvalidPeopleCursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string' || !parsed[1]) {
    throw new InvalidPeopleCursorError();
  }
  return { fullName: parsed[0], id: parsed[1] };
}

/** Dígitos verificadores do CNPJ numérico (14 dígitos). */
export function isValidCnpj(value: string): boolean {
  if (!/^[0-9]{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const digit = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, index) => total + weight * Number(value[index]), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return digit(12) === Number(value[12]) && digit(13) === Number(value[13]);
}

/** Escapa os curingas do LIKE para que `%` e `_` digitados sejam procurados como texto. */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/**
 * Proteção dos números de documento (REI-701). O número fica cifrado com AES-256-GCM; a chave é derivada do segredo
 * de identidade da API, com um contexto próprio, para não reaproveitar a chave de outro uso. O CPF também gera um HMAC,
 * que deixa o banco recusar a mesma pessoa duas vezes na unidade sem guardar o número em claro.
 */
export class PersonDocumentProtector {
  private readonly key: Buffer;

  constructor(private readonly secret: string) {
    if (Buffer.byteLength(secret) < 32) throw new Error('Person document secret must have at least 32 bytes.');
    this.key = Buffer.from(hkdfSync('sha256', secret, 'fokus-law', 'fokus-law:person-documents:v1', 32));
  }

  seal(number: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(number, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  open(sealed: Buffer): string {
    const decipher = createDecipheriv('aes-256-gcm', this.key, sealed.subarray(0, 12));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
  }

  /** HMAC do CPF ou do CNPJ; o prefixo separa os dois tipos. */
  taxIdHmac(type: 'cpf' | 'cnpj', number: string): string {
    return createHmac('sha256', this.secret).update(`fokus-law:person-${type}:v1:${number}`, 'utf8').digest('hex');
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** DATE do MySQL chega como Date à meia-noite UTC (o pool usa timezone 'Z') ou como texto; devolve AAAA-MM-DD. */
function toCalendarDate(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) {
    const pad = (part: number) => String(part).padStart(2, '0');
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  return value.slice(0, 10);
}

function mapPerson(session: LawSession, row: PersonRow): LawPerson {
  return {
    organizationId: session.tenant.organizationId,
    unitId: session.tenant.unitId,
    id: row.personId,
    nature: row.nature,
    fullName: row.fullName,
    tradeName: row.tradeName,
    birthDate: toCalendarDate(row.birthDate),
    birthplace: row.birthplace,
    parentId: row.parentId ?? null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

/** Regras que o contrato não alcança: dígitos verificadores e no máximo um CPF e um CNPJ por pessoa. */
function documentsValid(documents: readonly LawPersonDocument[] | undefined): boolean {
  if (!documents) return true;
  const cpfs = documents.filter((document) => document.type === 'cpf');
  const cnpjs = documents.filter((document) => document.type === 'cnpj');
  return cpfs.length <= 1 && cpfs.every((document) => isValidCpf(document.number))
    && cnpjs.length <= 1 && cnpjs.every((document) => isValidCnpj(document.number));
}

/** Um vínculo por pessoa jurídica. */
function companiesUnique(companies: readonly LawPersonCompanyLink[] | undefined): boolean {
  return !companies || new Set(companies.map((company) => company.companyId)).size === companies.length;
}

const selectPerson = `
  SELECT person_id AS personId, person_nature AS nature, full_name AS fullName, trade_name AS tradeName,
    birth_date AS birthDate, birthplace, parent_person_id AS parentId,
    created_at AS createdAt, updated_at AS updatedAt
  FROM law_people
`;
const byPerson = 'WHERE organization_id = ? AND unit_id = ? AND person_id = ?';

/**
 * Cadastro de pessoas físicas e jurídicas da unidade (REI-512, REI-701). Nunca cruza organização ou unidade. O papel
 * da pessoa (réu, vítima…) não é gravado aqui: fica no vínculo com cada processo; `person_kind` é legado e não é mais
 * lido. Uma pessoa física pode ser vinculada a pessoas jurídicas, com a função de cada vínculo.
 */
export class PeopleService {
  private readonly protector: PersonDocumentProtector;

  constructor(private readonly pool: Pool, secret: string) {
    this.protector = new PersonDocumentProtector(secret);
  }

  /** Primeira página da lista; a rota usa `listPage`, que também diz se há mais. */
  async list(session: LawSession, filter: PeopleListFilter = {}): Promise<LawPersonListItem[]> {
    return (await this.listPage(session, filter)).people;
  }

  /**
   * Uma página em ordem alfabética, a partir do cursor (par nome e id da última pessoa vista). Lê uma linha a mais
   * que o pedido só para saber se há próxima página; o cursor devolvido é o da última pessoa entregue.
   */
  async listPage(session: LawSession, filter: PeopleListFilter = {}): Promise<PeopleListPage> {
    const limit = Math.min(Math.max(Math.trunc(filter.limit ?? LAW_PEOPLE_LIST_LIMIT), 1), LAW_PEOPLE_LIST_LIMIT);
    const conditions = ['organization_id = ?', 'unit_id = ?'];
    const values: string[] = [session.tenant.organizationId, session.tenant.unitId];
    const query = filter.query?.trim();
    if (query) {
      conditions.push('(full_name LIKE ? OR trade_name LIKE ?)');
      values.push(likeContains(query), likeContains(query));
    }
    if (filter.nature) {
      conditions.push('person_nature = ?');
      values.push(filter.nature);
    }
    if (filter.excludeSubtreeOf) {
      const excluded = excludeSubtreeSql(session, filter.excludeSubtreeOf);
      conditions.push(excluded.sql);
      values.push(...excluded.values);
    }
    if (filter.cursor) {
      const after = decodePeopleCursor(filter.cursor);
      conditions.push('(full_name > ? OR (full_name = ? AND person_id > ?))');
      values.push(after.fullName, after.fullName, after.id);
    }
    const [rows] = await this.pool.execute<PersonRow[]>(`${selectPerson}
      WHERE ${conditions.join(' AND ')}
      ORDER BY full_name, person_id
      LIMIT ${limit + 1}
    `, values);
    const page = rows.slice(0, limit).map((row) => mapPerson(session, row));
    const hints = await this.listHints(session, page.map((person) => person.id));
    const paths = await organPaths(this.pool, session, page.flatMap((person) => (person.parentId ? [person.parentId] : [])));
    const last = page.at(-1);
    return {
      people: page.map((person) => ({
        ...person, document: hints.documents.get(person.id) ?? null, city: hints.cities.get(person.id) ?? null,
        parentPath: person.parentId ? paths.get(person.parentId) ?? null : null,
      })),
      nextCursor: rows.length > limit && last ? encodePeopleCursor(last) : null,
    };
  }

  /**
   * Documento principal (mascarado) e cidade do primeiro endereço de cada pessoa da lista, em duas consultas para
   * todas elas. O número só é aberto aqui para ser mascarado: o que sai daqui nunca o contém inteiro (REI-771).
   */
  private async listHints(session: LawSession, ids: readonly string[]) {
    const documents = new Map<string, { type: LawPersonDocumentType; masked: string }>();
    const cities = new Map<string, string>();
    if (ids.length === 0) return { documents, cities };
    const marks = ids.map(() => '?').join(', ');
    const key = [session.tenant.organizationId, session.tenant.unitId, ...ids];
    const [documentRows] = await this.pool.execute<Array<RowDataPacket & { personId: string } & DocumentRow>>(`
      SELECT person_id AS personId, document_type AS documentType, number_ciphertext AS numberCiphertext, issuer
      FROM law_person_documents WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) ORDER BY position, person_id`, key);
    const byPerson = new Map<string, Array<{ type: LawPersonDocumentType; number: string }>>();
    for (const row of documentRows) {
      const list = byPerson.get(row.personId) ?? [];
      list.push({ type: row.documentType, number: this.protector.open(Buffer.from(row.numberCiphertext)) });
      byPerson.set(row.personId, list);
    }
    for (const [personId, list] of byPerson) {
      const main = pickMainDocument(list);
      if (main) documents.set(personId, { type: main.type, masked: maskDocument(main.type, main.number) });
    }
    const [addressRows] = await this.pool.execute<Array<RowDataPacket & { personId: string; city: string }>>(`
      SELECT person_id AS personId, city
      FROM law_person_addresses WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) ORDER BY position, person_id`, key);
    for (const row of addressRows) if (!cities.has(row.personId)) cities.set(row.personId, row.city);
    return { documents, cities };
  }

  /** Contagens do painel sobre todo o cadastro da unidade, sem o limite da lista (REI-701). */
  async summary(session: LawSession, now: Date = new Date(), document?: LawPersonDocumentType): Promise<LawPeopleSummary> {
    const since = new Date(now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000);
    const [rows] = await this.pool.execute<SummaryRow[]>(`
      SELECT COUNT(*) AS total, SUM(person_nature = 'natural') AS naturalPeople,
        SUM(person_nature = 'legal') AS legalPeople,
        SUM(created_at >= ?) AS recent
      FROM law_people
      WHERE organization_id = ? AND unit_id = ?${document ? ` AND EXISTS (SELECT 1 FROM law_person_documents d
        WHERE d.organization_id = law_people.organization_id AND d.unit_id = law_people.unit_id
        AND d.person_id = law_people.person_id AND d.document_type = ?)` : ''}
    `, [since, session.tenant.organizationId, session.tenant.unitId, ...(document ? [document] : [])]);
    return summarizePeople(rows[0], now);
  }

  async detail(session: LawSession, personId: string): Promise<LawPersonDetail> {
    return this.readDetail(this.pool, session, personId);
  }

  /** Árvore de órgãos da ficha de uma pessoa jurídica (REI-799): do órgão de nível mais alto até o último subordinado. */
  async structure(session: LawSession, role: LawRole, canReadProcesses: boolean, personId: string): Promise<LawOrganStructure> {
    const [people] = await this.pool.execute<PersonRow[]>(`${selectPerson} ${byPerson}`,
      [session.tenant.organizationId, session.tenant.unitId, personId]);
    if (!people[0]) throw new PersonNotFoundError();
    if (people[0].nature !== 'legal') throw new PersonOrganError('child_not_legal');
    return readOrganStructure(this.pool, session, role, canReadProcesses, personId);
  }

  async create(session: LawSession, input: LawPersonRegistration): Promise<LawPersonDetail> {
    if (!isLawPersonRegistration(input) || !documentsValid(input.documents) || !companiesUnique(input.companies)) {
      throw new TypeError('Person registration is invalid.');
    }
    let duplicateConfirmed = false;
    return this.withAudit(session, 'person.created', async (connection, personId) => {
      duplicateConfirmed = await this.checkDuplicateName(connection, session, input.fullName, input.nature ?? 'natural', undefined, input.confirmDuplicateName);
      // O órgão superior é conferido antes do INSERT: a chave estrangeira só garante que ele existe na unidade.
      if (input.parentId) await assertOrganParent(connection, session, personId, input.nature ?? 'natural', input.parentId, false);
      await connection.execute(`
        INSERT INTO law_people
          (organization_id, unit_id, person_id, person_nature, full_name, trade_name, birth_date, birthplace, parent_person_id,
           created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [session.tenant.organizationId, session.tenant.unitId, personId, input.nature ?? 'natural', input.fullName,
        input.tradeName ?? null, input.birthDate ?? null, input.birthplace ?? null, input.parentId ?? null, session.issuer, session.subject]);
      await this.writeLists(connection, session, personId, input);
      return this.readDetail(connection, session, personId);
    }, () => ({ fields: Object.keys(input).filter((key) => key !== 'confirmDuplicateName').sort(), ...(duplicateConfirmed ? { duplicateNameConfirmed: true } : {}) }));
  }

  /**
   * Edição parcial: cada campo enviado substitui o anterior; uma lista enviada é regravada por inteiro. A data de
   * alteração é gravada sempre, porque o ON UPDATE do MySQL não avança quando só as listas mudam.
   */
  async update(session: LawSession, personId: string, input: LawPersonUpdate): Promise<LawPersonDetail> {
    if (!isLawPersonUpdate(input) || !documentsValid(input.documents) || !companiesUnique(input.companies)) {
      throw new TypeError('Person update is invalid.');
    }
    let duplicateConfirmed = false;
    let organChange: { from: string | null; to: string | null } | null = null;
    return this.withAudit(session, 'person.updated', async (connection) => {
      const [existing] = await connection.execute<PersonRow[]>(`${selectPerson} ${byPerson} FOR UPDATE`,
        [session.tenant.organizationId, session.tenant.unitId, personId]);
      const current = existing[0];
      if (!current) throw new PersonNotFoundError();
      if (!isLawPersonDataOfNature(input, current.nature)) throw new TypeError('Person update does not fit its nature.');
      if (input.fullName !== undefined && input.fullName !== current.fullName) {
        duplicateConfirmed = await this.checkDuplicateName(connection, session, input.fullName, current.nature, personId, input.confirmDuplicateName);
      }
      await connection.execute(`UPDATE law_people
        SET full_name = ?, trade_name = ?, birth_date = ?, birthplace = ?, updated_at = CURRENT_TIMESTAMP(3) ${byPerson}`, [
        input.fullName ?? current.fullName,
        input.tradeName === undefined ? current.tradeName : input.tradeName,
        input.birthDate === undefined ? toCalendarDate(current.birthDate) : input.birthDate,
        input.birthplace === undefined ? current.birthplace : input.birthplace,
        session.tenant.organizationId, session.tenant.unitId, personId,
      ]);
      // Troca de órgão superior (REI-799): só se mudou; a auditoria guarda os ids de antes e de depois, não nomes.
      if (input.parentId !== undefined && (input.parentId ?? null) !== (current.parentId ?? null)) {
        if (input.parentId) await assertOrganParent(connection, session, personId, current.nature, input.parentId, true);
        await connection.execute(`UPDATE law_people SET parent_person_id = ? ${byPerson}`,
          [input.parentId ?? null, session.tenant.organizationId, session.tenant.unitId, personId]);
        organChange = { from: current.parentId ?? null, to: input.parentId ?? null };
      }
      await this.writeLists(connection, session, personId, input);
      if (input.birthDate !== undefined) await this.applyBirthDateRules(connection, session, personId);
      return this.readDetail(connection, session, personId);
    }, () => ({
      changed: Object.keys(input).filter((key) => key !== 'confirmDuplicateName').sort(),
      ...(duplicateConfirmed ? { duplicateNameConfirmed: true } : {}),
      ...(organChange ? { parentChange: organChange } : {}),
    }), personId);
  }

  /**
   * A idade vale nos vínculos já feitos (REI-705): menor de 18 anos não pode ser réu, e como vítima marca a prioridade
   * "criança/adolescente" nos processos dela. A data só entra na conta se for de pessoa física.
   */
  private async applyBirthDateRules(connection: PoolConnection, session: LawSession, personId: string): Promise<void> {
    const key = [session.tenant.organizationId, session.tenant.unitId, personId];
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT 1 AS minor FROM law_people ${byPerson} AND person_nature = 'natural' AND birth_date IS NOT NULL AND TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 18`, key);
    if (rows.length === 0) return;
    const [defendant] = await connection.execute<RowDataPacket[]>(
      "SELECT 1 FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND role_code = 'defendant' LIMIT 1", key);
    if (defendant.length > 0) throw new PersonDefendantUnderageError();
    await connection.execute(`INSERT IGNORE INTO law_process_legal_priorities (organization_id, unit_id, process_id, priority_code)
      SELECT organization_id, unit_id, process_id, 'child_or_adolescent' FROM law_process_people
      WHERE organization_id = ? AND unit_id = ? AND person_id = ? AND role_code = 'victim'`, key);
  }

  /**
   * Aviso de nome repetido (REI-705): outra pessoa da mesma natureza com o mesmo nome (a collation do banco ignora acento e
   * caixa). Sem confirmação, o cadastro é recusado com as homônimas; com confirmação, segue e a auditoria registra. Não há
   * unificação automática (decisão de 07/12). Devolve se a confirmação foi usada.
   */
  private async checkDuplicateName(connection: PoolConnection, session: LawSession, fullName: string, nature: LawPersonNature,
    exceptPersonId: string | undefined, confirmed: boolean | undefined): Promise<boolean> {
    const [rows] = await connection.execute<DuplicateRow[]>(`
      SELECT person_id AS personId, full_name AS fullName FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_nature = ? AND full_name = ? AND person_id <> ?
      ORDER BY person_id LIMIT 5`,
    [session.tenant.organizationId, session.tenant.unitId, nature, fullName.trim(), exceptPersonId ?? '']);
    if (rows.length === 0) return false;
    if (!confirmed) throw new PersonNameDuplicateError(rows.map((row) => ({ id: row.personId, fullName: row.fullName })));
    return true;
  }

  /**
   * Exclusão (REI-746, decisão de 11/12): só de pessoa sem vínculo com processo nem sócios vinculados, por quem tem person.delete (a rota confere a
   * permissão). A chave RESTRICT do banco é a última barreira. Os dados da lista saem em cascata; a auditoria guarda só o id.
   */
  async remove(session: LawSession, personId: string): Promise<void> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const key = [session.tenant.organizationId, session.tenant.unitId, personId];
      const [existing] = await connection.execute<PersonRow[]>(`${selectPerson} ${byPerson} FOR UPDATE`, key);
      if (!existing[0]) throw new PersonNotFoundError();
      const [links] = await connection.execute<RowDataPacket[]>(
        'SELECT 1 FROM law_process_people WHERE organization_id = ? AND unit_id = ? AND person_id = ? LIMIT 1', key);
      if (links.length > 0) throw new PersonHasLinksError();
      // Os vínculos pessoa física–pessoa jurídica saem em cascata (migração 061): apagar uma empresa com sócios os apagaria em silêncio.
      const [members] = await connection.execute<RowDataPacket[]>(
        'SELECT 1 FROM law_person_affiliations WHERE organization_id = ? AND unit_id = ? AND company_id = ? LIMIT 1', key);
      if (members.length > 0) throw new PersonHasLinksError();
      // Órgão com subordinados (REI-799): cada um precisa ser movido ou desvinculado antes. A chave RESTRICT é a última barreira.
      const [subordinates] = await connection.execute<RowDataPacket[]>(
        'SELECT 1 FROM law_people WHERE organization_id = ? AND unit_id = ? AND parent_person_id = ? LIMIT 1', key);
      if (subordinates.length > 0) throw new PersonHasSubordinatesError();
      try {
        await connection.execute(`DELETE FROM law_people ${byPerson}`, key);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_ROW_IS_REFERENCED_2') throw new PersonHasSubordinatesError();
        throw error;
      }
      await connection.execute(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'person', ?, ?)
      `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject, 'person.deleted', personId,
        JSON.stringify({ nature: existing[0].nature })]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * Processos que o perfil pode ler, com o papel da pessoa. A mesma regra do Acervo limita os vínculos no banco.
   */
  async processesOf(session: LawSession, role: LawRole, personId: string): Promise<LawPersonProcesses> {
    const key = [session.tenant.organizationId, session.tenant.unitId, personId];
    const [people] = await this.pool.execute<PersonRow[]>(`${selectPerson} ${byPerson}`, key);
    if (!people[0]) throw new PersonNotFoundError();
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<LinkedProcessRow[]>(`
      SELECT p.cnj_digits AS cnjDigits, l.role_code AS role, p.class_name AS className,
        p.confidentiality_level AS confidentialityLevel, l.created_at AS linkedAt
      FROM law_process_people l
      JOIN law_processes p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.process_id = l.process_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id = ? AND ${visibility.sql}
      ORDER BY l.created_at DESC, p.cnj_digits`, [...key, ...visibility.values]);
    return {
      processes: rows.map((row) => ({
        cnj: formatCnjNumber(row.cnjDigits), role: row.role, className: row.className,
        confidentialityLevel: Number(row.confidentialityLevel), linkedAt: toIso(row.linkedAt),
      })),
    };
  }

  private async writeLists(connection: PoolConnection, session: LawSession, personId: string, input: LawPersonUpdate): Promise<void> {
    const key = [session.tenant.organizationId, session.tenant.unitId, personId];
    const replace = async (table: string, columns: string[], rows: Array<Array<string | number | Buffer | null>>) => {
      await connection.execute(`DELETE FROM ${table} ${byPerson}`, key);
      for (const [position, row] of rows.entries()) {
        await connection.execute(
          `INSERT INTO ${table} (organization_id, unit_id, person_id, position, ${columns.join(', ')})
           VALUES (?, ?, ?, ?, ${columns.map(() => '?').join(', ')})`,
          [...key, position, ...row],
        );
      }
    };
    if (input.documents) {
      try {
        await replace('law_person_documents', ['document_type', 'number_ciphertext', 'issuer', 'tax_id_hmac'],
          input.documents.map((document) => [document.type, this.protector.seal(document.number), document.issuer ?? null,
            document.type === 'cpf' || document.type === 'cnpj' ? this.protector.taxIdHmac(document.type, document.number) : null]));
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') throw new PersonTaxIdTakenError();
        throw error;
      }
    }
    if (input.addresses) {
      await replace('law_person_addresses', ['street', 'street_number', 'complement', 'district', 'city', 'state', 'postal_code'],
        input.addresses.map((address) => [address.street, address.number ?? null, address.complement ?? null,
          address.district ?? null, address.city, address.state, address.postalCode ?? null]));
    }
    if (input.phones) {
      // Sem principal marcado, o primeiro telefone é o principal; a categoria, se omitida, sai do número brasileiro.
      const primary = input.phones.some((phone) => phone.primary) ? input.phones.findIndex((phone) => phone.primary) : 0;
      await replace('law_person_phones', ['phone_number', 'label', 'category', 'is_primary'], input.phones.map((phone, index) =>
        [phone.number, phone.label ?? null, phone.category ?? lawPhoneCategoryOf(phone.number), index === primary ? 1 : 0]));
    }
    if (input.whatsapps) {
      const primary = input.whatsapps.some((channel) => channel.primary) ? input.whatsapps.findIndex((channel) => channel.primary) : 0;
      await replace('law_person_whatsapps', ['phone_number', 'label', 'is_primary'], input.whatsapps.map((channel, index) =>
        [channel.number, channel.label ?? null, index === primary ? 1 : 0]));
    }
    if (input.emails) {
      await replace('law_person_emails', ['email'], input.emails.map((email) => [email.address]));
    }
    if (input.companies) {
      await this.assertCompanies(connection, session, personId, input.companies);
      await replace('law_person_affiliations', ['company_id', 'role'],
        input.companies.map((company) => [company.companyId, company.role ?? null]));
    }
  }

  /** Cada vínculo deve apontar para uma pessoa jurídica da mesma unidade, diferente da própria pessoa. */
  private async assertCompanies(connection: PoolConnection, session: LawSession, personId: string,
    companies: readonly LawPersonCompanyLink[]): Promise<void> {
    if (companies.length === 0) return;
    const ids = companies.map((company) => company.companyId);
    if (ids.includes(personId)) throw new PersonCompanyInvalidError();
    const [rows] = await connection.execute<NatureRow[]>(`
      SELECT person_id AS personId, person_nature AS nature FROM law_people
      WHERE organization_id = ? AND unit_id = ? AND person_id IN (${ids.map(() => '?').join(', ')})
      FOR SHARE
    `, [session.tenant.organizationId, session.tenant.unitId, ...ids]);
    const legal = new Set(rows.filter((row) => row.nature === 'legal').map((row) => row.personId));
    if (!ids.every((id) => legal.has(id))) throw new PersonCompanyInvalidError();
  }

  private async readDetail(connection: Pool | PoolConnection, session: LawSession, personId: string): Promise<LawPersonDetail> {
    const key = [session.tenant.organizationId, session.tenant.unitId, personId];
    const [people] = await connection.execute<PersonRow[]>(`${selectPerson} ${byPerson}`, key);
    if (!people[0]) throw new PersonNotFoundError();
    const [documents] = await connection.execute<DocumentRow[]>(`
      SELECT document_type AS documentType, number_ciphertext AS numberCiphertext, issuer
      FROM law_person_documents ${byPerson} ORDER BY position`, key);
    const [addresses] = await connection.execute<AddressRow[]>(`
      SELECT street, street_number AS streetNumber, complement, district, city, state, postal_code AS postalCode
      FROM law_person_addresses ${byPerson} ORDER BY position`, key);
    const [phones] = await connection.execute<PhoneRow[]>(`
      SELECT phone_number AS phoneNumber, label, category, is_primary AS isPrimary FROM law_person_phones ${byPerson} ORDER BY position`, key);
    const [whatsapps] = await connection.execute<WhatsappRow[]>(`
      SELECT phone_number AS phoneNumber, label, is_primary AS isPrimary FROM law_person_whatsapps ${byPerson} ORDER BY position`, key);
    const [emails] = await connection.execute<EmailRow[]>(`
      SELECT email FROM law_person_emails ${byPerson} ORDER BY position`, key);
    const [companies] = await connection.execute<CompanyRow[]>(`
      SELECT a.company_id AS companyId, c.full_name AS companyName, a.role
      FROM law_person_affiliations a
      JOIN law_people c ON c.organization_id = a.organization_id AND c.unit_id = a.unit_id AND c.person_id = a.company_id
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.person_id = ? ORDER BY a.position`, key);
    const [members] = await connection.execute<MemberRow[]>(`
      SELECT a.person_id AS personId, p.full_name AS fullName, a.role
      FROM law_person_affiliations a
      JOIN law_people p ON p.organization_id = a.organization_id AND p.unit_id = a.unit_id AND p.person_id = a.person_id
      WHERE a.organization_id = ? AND a.unit_id = ? AND a.company_id = ? ORDER BY p.full_name, a.person_id`, key);
    const parentId = people[0].parentId ?? null;
    const parentLabel = parentId ? (await organPaths(connection, session, [parentId])).get(parentId) : undefined;
    return {
      ...mapPerson(session, people[0]),
      parent: parentId && parentLabel ? { id: parentId, label: parentLabel } : null,
      documents: documents.map((row): LawPersonDocument => ({
        type: row.documentType, number: this.protector.open(Buffer.from(row.numberCiphertext)), issuer: row.issuer,
      })),
      addresses: addresses.map((row): LawPersonAddress => ({
        street: row.street, number: row.streetNumber, complement: row.complement, district: row.district,
        city: row.city, state: row.state, postalCode: row.postalCode,
      })),
      phones: phones.map((row): LawPersonPhone => ({
        number: row.phoneNumber, label: row.label, category: row.category, primary: Boolean(row.isPrimary),
      })),
      whatsapps: whatsapps.map((row): LawPersonWhatsapp => ({ number: row.phoneNumber, label: row.label, primary: Boolean(row.isPrimary) })),
      emails: emails.map((row): LawPersonEmail => ({ address: row.email })),
      companies: companies.map((row) => ({ companyId: row.companyId, companyName: row.companyName, role: row.role })),
      members: members.map((row) => ({ personId: row.personId, fullName: row.fullName, role: row.role })),
    };
  }

  private async withAudit(
    session: LawSession,
    actionCode: 'person.created' | 'person.updated',
    operation: (connection: PoolConnection, personId: string) => Promise<LawPersonDetail>,
    eventData: () => Record<string, unknown>,
    existingPersonId?: string,
  ): Promise<LawPersonDetail> {
    const personId = existingPersonId ?? randomUUID();
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const person = await operation(connection, personId);
      // A auditoria registra quais campos mudaram, nunca os dados pessoais.
      const [audit] = await connection.execute<ResultSetHeader>(`
        INSERT INTO law_audit_events
          (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, ?, 'person', ?, ?)
      `, [randomUUID(), session.tenant.organizationId, session.tenant.unitId, session.issuer, session.subject,
        actionCode, personId, JSON.stringify(eventData())]);
      if (audit.affectedRows !== 1) throw new Error('Person audit event was not recorded.');
      await connection.commit();
      return person;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

/** O banco devolve COUNT e SUM como número ou texto (DECIMAL), e SUM sem linhas como NULL. */
export function summarizePeople(row: SummaryCounts | undefined, now: Date): LawPeopleSummary {
  return {
    total: Number(row?.total ?? 0),
    natural: Number(row?.naturalPeople ?? 0),
    legal: Number(row?.legalPeople ?? 0),
    recent: Number(row?.recent ?? 0),
    generatedAt: now.toISOString(),
  };
}

const errorResponse = {
  type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } },
} as const;

const personIdParams = {
  type: 'object', additionalProperties: false, required: ['id'],
  properties: { id: { type: 'string', minLength: 1, maxLength: 36 } },
} as const;

const duplicateNameResponse = {
  type: 'object', additionalProperties: false, required: ['error'], properties: {
    error: { type: 'string' },
    matches: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'fullName'],
      properties: { id: { type: 'string' }, fullName: { type: 'string' } } } },
  },
} as const;

const personResponse = { type: 'object', additionalProperties: false, required: ['person'], properties: { person: lawPersonDetailSchema } } as const;

/** Erros do cadastro de pessoas; `TypeError` (corpo que o serviço recusa) vale como `invalid_person` em todas as rotas do módulo. */
export const peopleErrors: readonly DomainErrorMapping[] = [
  [PersonNotFoundError, 404, 'person_not_found'],
  [PersonTaxIdTakenError, 409, 'person_tax_id_taken'],
  [PersonHasLinksError, 409, 'person_has_links'],
  [PersonDefendantUnderageError, 409, 'defendant_underage'],
  // Pessoas de mesmo nome (REI-705): a tela mostra quem já existe antes de insistir.
  [PersonNameDuplicateError, (error) => ({ statusCode: 409, body: { error: 'person_name_duplicate', matches: (error as PersonNameDuplicateError).matches } })],
  [PersonCompanyInvalidError, 422, 'invalid_company'],
  [InvalidPeopleCursorError, 400, 'invalid_cursor'],
  // Hierarquia entre órgãos (REI-799): cada recusa tem o seu código, para a tela explicar o motivo.
  [PersonOrganError, (error) => ({ statusCode: 422, body: { error: ORGAN_REFUSAL_CODES[(error as PersonOrganError).refusal] } })],
  [PersonHasSubordinatesError, 409, 'person_has_subordinates'],
  [PersonOrganConflictError, 409, 'organ_conflict'],
];
const invalidPerson: readonly DomainErrorMapping[] = [[TypeError, 422, 'invalid_person']];

export function registerPeopleRoutes(app: FastifyInstance, pool: Pool, secret: string): void {
  const people = new PeopleService(pool, secret);
  registerDomainErrors(app, peopleErrors);

  app.get<{ Querystring: { document?: LawPersonDocumentType } }>('/people/summary', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { document: { type: 'string', enum: [...LAW_PERSON_DOCUMENT_TYPES] } } },
      response: { 200: lawPeopleSummarySchema, 403: errorResponse },
    },
    config: { permission: 'person.read' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    const summary = await people.summary(session, new Date(), request.query.document);
    if (!hasLawPermission(authorization, 'process.read')) return summary;
    return { ...summary, byRole: await new ProcessPeopleService(pool).countByRole(session, authorization.role) };
  });

  // Lista paginada por cursor (etapa 3 do plano de 12/12): `limit` até 200 (o padrão), `cursor` o que a página anterior devolveu em `nextCursor`.
  app.get<{ Querystring: { q?: string; nature?: LawPersonNature; limit?: number; cursor?: string; excludeSubtreeOf?: string } }>('/people', {
    schema: {
      querystring: {
        type: 'object', additionalProperties: false,
        properties: {
          q: { type: 'string', maxLength: 255 }, nature: { type: 'string', enum: LAW_PERSON_NATURES },
          limit: { type: 'integer', minimum: 1, maximum: LAW_PEOPLE_LIST_LIMIT, default: LAW_PEOPLE_LIST_LIMIT },
          cursor: { type: 'string', minLength: 1, maxLength: LAW_PEOPLE_CURSOR_MAX_LENGTH },
          excludeSubtreeOf: { type: 'string', minLength: 1, maxLength: 36 },
        },
      },
      response: {
        200: { ...lawPeopleListPageSchema, properties: { ...lawPeopleListPageSchema.properties,
          people: { type: 'array', maxItems: LAW_PEOPLE_LIST_LIMIT, items: lawPersonListItemSchema } } },
        400: errorResponse,
        403: errorResponse,
      },
    },
    config: { permission: 'person.read' },
  }, async (request) => people.listPage(lawContext(request).session,
    { query: request.query.q, nature: request.query.nature, limit: request.query.limit, cursor: request.query.cursor,
      excludeSubtreeOf: request.query.excludeSubtreeOf }));

  app.get<{ Params: { id: string } }>('/people/:id', {
    schema: { params: personIdParams, response: { 200: personResponse, 403: errorResponse, 404: errorResponse } },
    config: { permission: 'person.read', errors: invalidPerson },
  }, async (request) => ({ person: await people.detail(lawContext(request).session, request.params.id) }));

  app.post<{ Body: LawPersonRegistration }>('/people', {
    schema: {
      body: lawPersonRegistrationSchema,
      response: { 201: personResponse, 403: errorResponse, 409: duplicateNameResponse, 422: errorResponse },
    },
    config: { permission: 'person.manage', errors: invalidPerson },
  }, async (request, reply) => reply.code(201).send({ person: await people.create(lawContext(request).session, request.body) }));

  app.patch<{ Params: { id: string }; Body: LawPersonUpdate }>('/people/:id', {
    schema: {
      params: personIdParams,
      body: lawPersonUpdateSchema,
      response: { 200: personResponse, 403: errorResponse, 404: errorResponse, 409: duplicateNameResponse, 422: errorResponse },
    },
    config: { permission: 'person.manage', errors: invalidPerson },
  }, async (request) => ({ person: await people.update(lawContext(request).session, request.params.id, request.body) }));

  // Árvore de órgãos (REI-799). Os processos de cada órgão só entram na contagem para quem lê processos, com o sigilo aplicado.
  app.get<{ Params: { id: string } }>('/people/:id/structure', {
    schema: { params: personIdParams, response: { 200: lawOrganStructureSchema, 403: errorResponse, 404: errorResponse, 422: errorResponse } },
    config: { permission: 'person.read', errors: invalidPerson },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return people.structure(session, authorization.role, hasLawPermission(authorization, 'process.read'), request.params.id);
  });

  app.get<{ Params: { id: string } }>('/people/:id/processes', {
    schema: { params: personIdParams, response: { 200: lawPersonProcessesSchema, 403: errorResponse, 404: errorResponse } },
    config: { permission: ['person.read', 'process.read'], errors: invalidPerson },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return people.processesOf(session, authorization.role, request.params.id);
  });

  // Exclusão (REI-746/820): person.delete é efetiva para quem pode ver todos os graus de sigilo da unidade.
  app.delete<{ Params: { id: string } }>('/people/:id', {
    schema: { params: personIdParams, response: { 403: errorResponse, 404: errorResponse, 409: errorResponse } },
    config: { permission: 'person.delete', errors: invalidPerson },
  }, async (request, reply) => {
    await people.remove(lawContext(request).session, request.params.id);
    return reply.code(204).send();
  });
}
