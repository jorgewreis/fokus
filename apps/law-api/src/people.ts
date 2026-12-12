import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance, FastifyRequest } from 'fastify';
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
  lawPersonUpdateSchema,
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
import { maskDocument, pickMainDocument } from './document-mask.js';
import { ProcessPeopleService } from './process-people.js';
import { formatCnjNumber } from './processes.js';

type PersonRow = RowDataPacket & {
  personId: string;
  nature: LawPersonNature;
  fullName: string;
  tradeName: string | null;
  birthDate: Date | string | null;
  birthplace: string | null;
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
  cnjDigits: string; role: LawProcessPersonRole; className: string | null; confidentialityLevel: number; linkedAt: Date | string; readable: number | boolean;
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
export type PeopleListFilter = { query?: string; nature?: LawPersonNature };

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
    birth_date AS birthDate, birthplace,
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

  async list(session: LawSession, filter: PeopleListFilter = {}): Promise<LawPersonListItem[]> {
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
    const [rows] = await this.pool.execute<PersonRow[]>(`${selectPerson}
      WHERE ${conditions.join(' AND ')}
      ORDER BY full_name, person_id
      LIMIT ${LAW_PEOPLE_LIST_LIMIT}
    `, values);
    const listed = rows.map((row) => mapPerson(session, row));
    const hints = await this.listHints(session, listed.map((person) => person.id));
    return listed.map((person) => ({ ...person, document: hints.documents.get(person.id) ?? null, city: hints.cities.get(person.id) ?? null }));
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

  async create(session: LawSession, input: LawPersonRegistration): Promise<LawPersonDetail> {
    if (!isLawPersonRegistration(input) || !documentsValid(input.documents) || !companiesUnique(input.companies)) {
      throw new TypeError('Person registration is invalid.');
    }
    let duplicateConfirmed = false;
    return this.withAudit(session, 'person.created', async (connection, personId) => {
      duplicateConfirmed = await this.checkDuplicateName(connection, session, input.fullName, input.nature ?? 'natural', undefined, input.confirmDuplicateName);
      await connection.execute(`
        INSERT INTO law_people
          (organization_id, unit_id, person_id, person_nature, full_name, trade_name, birth_date, birthplace,
           created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [session.tenant.organizationId, session.tenant.unitId, personId, input.nature ?? 'natural', input.fullName,
        input.tradeName ?? null, input.birthDate ?? null, input.birthplace ?? null, session.issuer, session.subject]);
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
      await this.writeLists(connection, session, personId, input);
      if (input.birthDate !== undefined) await this.applyBirthDateRules(connection, session, personId);
      return this.readDetail(connection, session, personId);
    }, () => ({ changed: Object.keys(input).filter((key) => key !== 'confirmDuplicateName').sort(), ...(duplicateConfirmed ? { duplicateNameConfirmed: true } : {}) }), personId);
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
      try {
        await connection.execute(`DELETE FROM law_people ${byPerson}`, key);
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_ROW_IS_REFERENCED_2') throw new PersonHasLinksError();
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
   * Processos em que a pessoa atua, com o papel em cada um (REI-742). O sigilo é aplicado no banco com a mesma regra da
   * lista de processos; os que o perfil não lê entram só na contagem, sem número nem classe.
   */
  async processesOf(session: LawSession, role: LawRole, personId: string): Promise<LawPersonProcesses> {
    const key = [session.tenant.organizationId, session.tenant.unitId, personId];
    const [people] = await this.pool.execute<PersonRow[]>(`${selectPerson} ${byPerson}`, key);
    if (!people[0]) throw new PersonNotFoundError();
    const visibility = processVisibilitySql('p', session, role);
    const [rows] = await this.pool.execute<LinkedProcessRow[]>(`
      SELECT p.cnj_digits AS cnjDigits, l.role_code AS role, p.class_name AS className,
        p.confidentiality_level AS confidentialityLevel, l.created_at AS linkedAt, ${visibility.sql} AS readable
      FROM law_process_people l
      JOIN law_processes p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.process_id = l.process_id
      WHERE l.organization_id = ? AND l.unit_id = ? AND l.person_id = ?
      ORDER BY l.created_at DESC, p.cnj_digits`, [...visibility.values, ...key]);
    const readable = rows.filter((row) => Boolean(row.readable));
    return {
      processes: readable.map((row) => ({
        cnj: formatCnjNumber(row.cnjDigits), role: row.role, className: row.className,
        confidentialityLevel: Number(row.confidentialityLevel), linkedAt: toIso(row.linkedAt),
      })),
      hiddenCount: rows.length - readable.length,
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
    return {
      ...mapPerson(session, people[0]),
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

export function registerPeopleRoutes(app: FastifyInstance, pool: Pool, secret: string): void {
  const people = new PeopleService(pool, secret);

  const authorize = async (request: FastifyRequest, permission: 'person.read' | 'person.manage' | 'person.delete') => {
    const session = (request as FastifyRequest & { lawSession: LawSession }).lawSession;
    const authorization = await app.authorizationService.resolve(session);
    const role: LawRole | null = authorization?.role ?? null;
    const allowed = Boolean(authorization && hasLawPermission(authorization, permission));
    return { session, allowed, role };
  };

  const fail = (error: unknown): { status: number; error: string; matches?: ReadonlyArray<{ id: string; fullName: string }> } | null => {
    if (error instanceof PersonNotFoundError) return { status: 404, error: 'person_not_found' };
    if (error instanceof PersonTaxIdTakenError) return { status: 409, error: 'person_tax_id_taken' };
    if (error instanceof PersonHasLinksError) return { status: 409, error: 'person_has_links' };
    if (error instanceof PersonDefendantUnderageError) return { status: 409, error: 'defendant_underage' };
    if (error instanceof PersonNameDuplicateError) return { status: 409, error: 'person_name_duplicate', matches: error.matches };
    if (error instanceof PersonCompanyInvalidError) return { status: 422, error: 'invalid_company' };
    if (error instanceof TypeError) return { status: 422, error: 'invalid_person' };
    return null;
  };

  app.get<{ Querystring: { document?: LawPersonDocumentType } }>('/people/summary', {
    schema: {
      querystring: { type: 'object', additionalProperties: false, properties: { document: { type: 'string', enum: [...LAW_PERSON_DOCUMENT_TYPES] } } },
      response: { 200: lawPeopleSummarySchema, 403: errorResponse },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.read');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    reply.header('Cache-Control', 'no-store');
    return { ...await people.summary(session, new Date(), request.query.document), byRole: await new ProcessPeopleService(pool).countByRole(session) };
  });

  app.get<{ Querystring: { q?: string; nature?: LawPersonNature } }>('/people', {
    schema: {
      querystring: {
        type: 'object', additionalProperties: false,
        properties: { q: { type: 'string', maxLength: 255 }, nature: { type: 'string', enum: LAW_PERSON_NATURES } },
      },
      response: {
        200: { type: 'object', additionalProperties: false, required: ['people'], properties: {
          people: { type: 'array', maxItems: LAW_PEOPLE_LIST_LIMIT, items: lawPersonListItemSchema },
        } },
        403: errorResponse,
      },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.read');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    reply.header('Cache-Control', 'no-store');
    return { people: await people.list(session, { query: request.query.q, nature: request.query.nature }) };
  });

  app.get<{ Params: { id: string } }>('/people/:id', {
    schema: { params: personIdParams, response: { 200: personResponse, 403: errorResponse, 404: errorResponse } },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.read');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      return reply.header('Cache-Control', 'no-store').code(200).send({ person: await people.detail(session, request.params.id) });
    } catch (error) {
      const failure = fail(error);
      if (failure) return reply.header('Cache-Control', 'no-store').code(failure.status).send(failure.matches ? { error: failure.error, matches: failure.matches } : { error: failure.error });
      throw error;
    }
  });

  app.post<{ Body: LawPersonRegistration }>('/people', {
    schema: {
      body: lawPersonRegistrationSchema,
      response: { 201: personResponse, 403: errorResponse, 409: duplicateNameResponse, 422: errorResponse },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.manage');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      return reply.header('Cache-Control', 'no-store').code(201).send({ person: await people.create(session, request.body) });
    } catch (error) {
      const failure = fail(error);
      if (failure) return reply.header('Cache-Control', 'no-store').code(failure.status).send(failure.matches ? { error: failure.error, matches: failure.matches } : { error: failure.error });
      throw error;
    }
  });

  app.patch<{ Params: { id: string }; Body: LawPersonUpdate }>('/people/:id', {
    schema: {
      params: personIdParams,
      body: lawPersonUpdateSchema,
      response: { 200: personResponse, 403: errorResponse, 404: errorResponse, 409: duplicateNameResponse, 422: errorResponse },
    },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.manage');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      return reply.header('Cache-Control', 'no-store').code(200).send({ person: await people.update(session, request.params.id, request.body) });
    } catch (error) {
      const failure = fail(error);
      if (failure) return reply.header('Cache-Control', 'no-store').code(failure.status).send(failure.matches ? { error: failure.error, matches: failure.matches } : { error: failure.error });
      throw error;
    }
  });
  app.get<{ Params: { id: string } }>('/people/:id/processes', {
    schema: { params: personIdParams, response: { 200: lawPersonProcessesSchema, 403: errorResponse, 404: errorResponse } },
  }, async (request, reply) => {
    const { session, allowed, role } = await authorize(request, 'person.read');
    if (!allowed || !role) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      return reply.header('Cache-Control', 'no-store').code(200).send(await people.processesOf(session, role, request.params.id));
    } catch (error) {
      const failure = fail(error);
      if (failure) return reply.header('Cache-Control', 'no-store').code(failure.status).send({ error: failure.error });
      throw error;
    }
  });

  // Exclusão (REI-746): quem tem a permissão person.delete (por padrão magistrada e chefia), e só de pessoa sem vínculo com processo.
  app.delete<{ Params: { id: string } }>('/people/:id', {
    schema: { params: personIdParams, response: { 403: errorResponse, 404: errorResponse, 409: errorResponse } },
  }, async (request, reply) => {
    const { session, allowed } = await authorize(request, 'person.delete');
    if (!allowed) return reply.header('Cache-Control', 'no-store').code(403).send({ error: 'permission_denied' });
    try {
      await people.remove(session, request.params.id);
      return reply.header('Cache-Control', 'no-store').code(204).send();
    } catch (error) {
      const failure = fail(error);
      if (failure) return reply.header('Cache-Control', 'no-store').code(failure.status).send({ error: failure.error });
      throw error;
    }
  });
}
