import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { isValidCpf, type LawSession } from '@fokus/auth';
import {
  isLawBirthDate, isLawPersonRegistration, LAW_BRAZIL_STATES, LAW_PEOPLE_EXPORT_MAX, LAW_PEOPLE_IMPORT_MAX_ROWS,
  LAW_PEOPLE_IMPORT_STATUSES, LAW_PEOPLE_TRANSFER_COLUMNS, LAW_PERSON_LIST_MAX, lawPeopleExportInputSchema, lawPeopleExportSchema, lawPeopleImportInputSchema,
  lawPeopleImportPreviewSchema, lawPeopleImportResultSchema, lawPhoneCategoryOf,
  type LawPeopleExport, type LawPeopleExportInput, type LawPeopleImportInput, type LawPeopleImportPreview, type LawPeopleImportProblem,
  type LawPeopleImportResult, type LawPeopleImportRow, type LawPersonAddress, type LawPersonNature, type LawPersonRegistration,
  isLawCnpj, lawCnpjText,
} from '@fokus/contracts';
import { recordAudit } from './audit-log.js';
import type { LawRole } from './authorization.js';
import { maskDocument } from './document-mask.js';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';
import { canReadPersonData, likeContains, PeopleService, PersonDocumentProtector, PersonNameDuplicateError, PersonTaxIdTakenError } from './people.js';
import { cleanLabels, personLabelSql, readPersonLabels } from './person-labels.js';
import { unitToday } from './unit-calendar.js';

/**
 * Importação e exportação de contatos em CSV (Jorge, 30/12/2026). A importação só cadastra, uma pessoa por linha, pelo mesmo serviço
 * da tela: valem as mesmas regras, o aviso de nome repetido e a auditoria de cada cadastro. Quem já existe nunca é alterado.
 */
export type PeopleImportRefusal = 'empty' | 'missing_name_column' | 'too_many_rows' | 'unreadable';
export class PeopleImportFileError extends Error {
  constructor(readonly refusal: PeopleImportRefusal) { super(`People import refused: ${refusal}.`); }
}
export class PeopleExportTooLargeError extends Error {}

const transferErrors: readonly DomainErrorMapping[] = [
  [PeopleImportFileError, (error) => ({ statusCode: 422, body: { error: `import_${(error as PeopleImportFileError).refusal}` } })],
  [PeopleExportTooLargeError, 422, 'export_too_large'],
];

type Field = 'nature' | 'fullName' | 'legalName' | 'tradeName' | 'cpf' | 'cnpj' | 'birthDate' | 'birthplace' | 'professions' | 'tags' | 'phones' | 'whatsapps' | 'emails'
  | 'postalCode' | 'street' | 'number' | 'complement' | 'district' | 'city' | 'state';

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Nomes de coluna aceitos, sem acento nem caixa. Os em inglês são os do arquivo exportado pelo portal do Fokus Cloud. */
const HEADERS: Record<Field, readonly string[]> = {
  nature: ['natureza', 'tipo de pessoa', 'legal nature'], fullName: ['nome', 'nome completo', 'display name'],
  legalName: ['razao social', 'legal name'],
  tradeName: ['nome fantasia', 'fantasia'], cpf: ['cpf'], cnpj: ['cnpj'],
  birthDate: ['nascimento', 'data de nascimento'], birthplace: ['naturalidade'],
  professions: ['profissao', 'profissoes', 'ocupacao'], tags: ['etiquetas', 'etiqueta', 'tags', 'tag'],
  phones: ['telefones', 'telefone', 'celular', 'phone'], whatsapps: ['whatsapp', 'whatsapps'], emails: ['e mails', 'e mail', 'email', 'emails'],
  postalCode: ['cep'], street: ['logradouro', 'endereco', 'rua'], number: ['numero', 'n'], complement: ['complemento'], district: ['bairro'],
  city: ['cidade', 'municipio'], state: ['uf', 'estado'],
};
const FIELD_OF = new Map(Object.entries(HEADERS).flatMap(([field, names]) => names.map((name) => [name, field as Field] as const)));

/** Linhas de um CSV (RFC 4180) com o separador que o cabeçalho mostra: ponto e vírgula, vírgula ou tabulação. Guarda a linha do arquivo. */
export function parseCsv(content: string): Array<{ line: number; cells: string[] }> {
  const text = content.replace(/^\uFEFF/, '');
  const head = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [';', '\t', ','].map((mark) => ({ mark, count: head.split(mark).length })).sort((a, b) => b.count - a.count)[0]!.mark;
  const rows: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ line: start, cells });
    cells = [];
    cell = '';
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '\n') line += 1;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false;
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (char === delimiter) { cells.push(cell); cell = ''; } else if (char === '\n') {
      endRow();
      start = line;
    } else if (char !== '\r') cell += char;
  }
  if (quoted) throw new PeopleImportFileError('unreadable');
  endRow();
  return rows;
}

/** Texto da célula, sem o apóstrofo que a exportação põe contra fórmulas e que a planilha põe em número guardado como texto. */
const clean = (value: string | undefined) => (value ?? '').replace(/^'(?=[=+\-@\t\r\d])/, '').replace(/\s+/g, ' ').trim();
const digits = (value: string) => value.replace(/\D/g, '');
const items = (value: string) => value.split(/[|;\n]|\s\/\s/).map((item) => item.trim()).filter(Boolean);

const NATURES: Record<string, LawPersonNature> = {
  fisica: 'natural', 'pessoa fisica': 'natural', pf: 'natural', natural: 'natural', juridica: 'legal', 'pessoa juridica': 'legal', pj: 'legal', legal: 'legal',
};
const STATES = new Set<string>(LAW_BRAZIL_STATES);

/** Data do Brasil (17/05/1990) ou ISO (1990-05-17); `null` se não for uma data. */
function calendarDay(value: string): string | null {
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  return br ? `${br[3]}-${br[2]!.padStart(2, '0')}-${br[1]!.padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Número brasileiro sem o +55; o estrangeiro fica com o "+". `null` se não for um telefone. */
function phoneNumber(value: string): string | null {
  const number = digits(value);
  const national = /^55\d{10,11}$/.test(number) ? number.slice(2) : number.replace(/^0(?=\d{10,11}$)/, '');
  if (lawPhoneCategoryOf(national)) return national;
  return value.trim().startsWith('+') && !number.startsWith('55') && /^\d{8,15}$/.test(number) ? `+${number}` : null;
}

export type ParsedPerson = { line: number; registration: LawPersonRegistration; problems: LawPeopleImportProblem[] };

/** Lê o arquivo e monta um cadastro por linha, com o que precisa de correção. Não consulta o banco. */
export function readPeopleFile(content: string, today: string): { people: ParsedPerson[]; ignoredColumns: string[] } {
  const [header, ...rows] = parseCsv(content);
  if (!header || rows.length === 0) throw new PeopleImportFileError('empty');
  const columns = header.cells.map((name) => FIELD_OF.get(plain(name)));
  // Coluna repetida: vale a primeira, e a outra aparece entre as ignoradas.
  columns.forEach((field, index) => { if (field && columns.indexOf(field) !== index) columns[index] = undefined; });
  if (!columns.includes('fullName') && !columns.includes('legalName')) throw new PeopleImportFileError('missing_name_column');
  if (rows.length > LAW_PEOPLE_IMPORT_MAX_ROWS) throw new PeopleImportFileError('too_many_rows');
  const ignoredColumns = header.cells.filter((name, index) => !columns[index] && name.trim()).map((name) => clean(name).slice(0, 80)).slice(0, 60);
  return { ignoredColumns, people: rows.map(({ line, cells }) => readPerson(line, (field) => clean(cells[columns.indexOf(field)]), today)) };
}

function readPerson(line: number, of: (field: Field) => string, today: string): ParsedPerson {
  const problems = new Set<LawPeopleImportProblem>();
  // A planilha costuma apagar os zeros à esquerda: o número volta ao tamanho certo antes da conferência dos dígitos.
  const taxId = (type: 'cpf' | 'cnpj', length: number, valid: (value: string) => boolean) => {
    const given = of(type);
    if (!given) return [];
    const number = lawCnpjText(given).padStart(length, '0');
    if (/[^0-9A-Za-z\s.\-/]/.test(given) || !valid(number)) { problems.add(type); return []; }
    return [{ type, number }];
  };
  const documents = [...taxId('cpf', 11, isValidCpf), ...taxId('cnpj', 14, isLawCnpj)];
  const givenNature = of('nature');
  let nature: LawPersonNature = of('cnpj') && !of('cpf') ? 'legal' : 'natural';
  if (givenNature) {
    const known = NATURES[plain(givenNature)];
    if (known) nature = known; else problems.add('nature');
  }
  // Na jurídica, o nome do cadastro é a razão social; se o arquivo traz as duas, o outro nome é o fantasia.
  const legalName = nature === 'legal' ? of('legalName') : '';
  const fullName = legalName || of('fullName') || of('legalName');
  const tradeName = of('tradeName') || (legalName && of('fullName') !== legalName ? of('fullName') : '');
  if (!fullName) problems.add('name');
  const givenBirth = of('birthDate');
  const birthDate = givenBirth ? calendarDay(givenBirth) : null;
  if (givenBirth && (!birthDate || !isLawBirthDate(birthDate) || birthDate > today)) problems.add('birth_date');
  const provenance = { source: 'other' as const, informedBy: 'Importação de planilha', informedAt: today };
  const numbers = (field: 'phones' | 'whatsapps', problem: LawPeopleImportProblem) => [...new Set(items(of(field)).flatMap((item) => {
    const number = phoneNumber(item);
    if (!number || (field === 'whatsapps' && !number.startsWith('+') && lawPhoneCategoryOf(number) !== 'mobile')) { problems.add(problem); return []; }
    return [number];
  }))].map((number) => ({ number, provenance }));
  const phones = numbers('phones', 'phone');
  const whatsapps = numbers('whatsapps', 'whatsapp');
  const emails = [...new Set(items(of('emails')).flatMap((address) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) { problems.add('email'); return []; }
    return [address];
  }))].map((address) => ({ address, provenance }));
  const addresses: LawPersonAddress[] = [];
  if ((['postalCode', 'street', 'number', 'complement', 'district', 'city', 'state'] as const).some((field) => of(field))) {
    const postalCode = digits(of('postalCode'));
    const state = of('state').toUpperCase();
    if (of('postalCode') && !/^\d{7,8}$/.test(postalCode)) problems.add('postal_code');
    if (!of('street') || !of('city') || !STATES.has(state)) problems.add('address');
    else addresses.push({ street: of('street'), number: of('number') || null, complement: of('complement') || null, district: of('district') || null,
      city: of('city'), state: state as LawPersonAddress['state'], postalCode: postalCode ? postalCode.padStart(8, '0') : null, provenance });
  }
  // Só a barra vertical separa os nomes: um deles pode ter ponto e vírgula ou barra.
  const professions = cleanLabels(of('professions').split('|'));
  const tags = cleanLabels(of('tags').split('|'));
  if (nature === 'natural' ? Boolean(tradeName || of('cnpj')) : Boolean(of('birthplace') || of('cpf') || professions.length)) problems.add('nature_fields');
  if ([phones, whatsapps, emails, professions, tags].some((list) => list.length > LAW_PERSON_LIST_MAX)) problems.add('too_long');
  const registration: LawPersonRegistration = {
    nature, fullName, ...(tradeName ? { tradeName } : {}), ...(birthDate ? { birthDate } : {}),
    ...(of('birthplace') ? { birthplace: of('birthplace') } : {}), ...(professions.length ? { professions } : {}), ...(tags.length ? { tags } : {}),
    documents, phones, whatsapps, emails, addresses,
  };
  if (problems.size === 0 && !isLawPersonRegistration(registration)) problems.add('too_long');
  return { line, registration, problems: [...problems] };
}

type TaxId = { type: 'cpf' | 'cnpj'; number: string };
const taxIdsOf = (person: ParsedPerson) => (person.registration.documents ?? []) as TaxId[];

function rowOf(person: ParsedPerson, status: LawPeopleImportRow['status'], problems: LawPeopleImportProblem[] = person.problems): LawPeopleImportRow {
  const main = taxIdsOf(person)[0];
  return { line: person.line, fullName: person.registration.fullName.slice(0, 255), nature: person.registration.nature ?? 'natural',
    document: main ? { type: main.type, masked: maskDocument(main.type, main.number) } : null, status, problems };
}

/** Célula do arquivo: aspas dobradas e apóstrofo contra fórmula; a importação desfaz os dois. */
const cell = (value: string | null | undefined) => {
  const text = value ?? '';
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

export class PeopleTransferService {
  private readonly people: PeopleService;
  private readonly protector: PersonDocumentProtector;

  constructor(private readonly pool: Pool, secret: string) {
    this.people = new PeopleService(pool, secret);
    this.protector = new PersonDocumentProtector(secret);
  }

  /**
   * O que aconteceria com cada linha, sem gravar nada. O CPF ou CNPJ de quem tem sigilo acima do perfil não é apontado aqui: a conferência
   * não deixa registro e serviria para sondar documentos. A importação, auditada, recusa a linha, como o cadastro à mão.
   */
  async preview(session: LawSession, role: LawRole, content: string, today: string): Promise<LawPeopleImportPreview> {
    const { people, ignoredColumns } = readPeopleFile(content, today);
    const rows = (await this.classify(session, role, people)).map((entry) => entry.row);
    const counts = Object.fromEntries(LAW_PEOPLE_IMPORT_STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length]));
    return { rows, counts: counts as LawPeopleImportPreview['counts'], ignoredColumns };
  }

  private async classify(session: LawSession, role: LawRole, people: readonly ParsedPerson[]): Promise<Array<{ person: ParsedPerson; row: LawPeopleImportRow }>> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const hmacOf = (document: TaxId) => this.protector.taxIdHmac(document.type, document.number);
    const hmacs = [...new Set(people.flatMap((person) => taxIdsOf(person).map(hmacOf)))];
    const registered = new Set<string>();
    if (hmacs.length) {
      const [rows] = await this.pool.execute<Array<RowDataPacket & { hmac: string; level: number }>>(`SELECT d.tax_id_hmac AS hmac, p.confidentiality_level AS level
        FROM law_person_documents d JOIN law_people p ON p.organization_id = d.organization_id AND p.unit_id = d.unit_id AND p.person_id = d.person_id
        WHERE d.organization_id = ? AND d.unit_id = ? AND d.tax_id_hmac IN (${hmacs.map(() => '?').join(', ')})`, [...tenant, ...hmacs]);
      for (const row of rows) if (canReadPersonData(Number(row.level), role)) registered.add(row.hmac);
    }
    // Os nomes vão ao banco e voltam comparados por ele: a collation ignora acento e caixa, como no cadastro.
    const named = people.filter((person) => person.problems.length === 0);
    const homonyms = new Set<number>();
    for (let start = 0; start < named.length; start += 100) {
      const batch = named.slice(start, start + 100);
      const [rows] = await this.pool.execute<Array<RowDataPacket & { line: number }>>(`SELECT DISTINCT given.line FROM (
          ${batch.map(() => 'SELECT CAST(? AS UNSIGNED) AS line, CONVERT(? USING utf8mb4) COLLATE utf8mb4_0900_ai_ci AS name, CONVERT(? USING ascii) COLLATE ascii_bin AS nature').join(' UNION ALL ')}
        ) given JOIN law_people p ON p.organization_id = ? AND p.unit_id = ? AND p.full_name = given.name AND p.person_nature = given.nature`,
      [...batch.flatMap((person) => [person.line, person.registration.fullName, person.registration.nature ?? 'natural']), ...tenant]);
      for (const row of rows) homonyms.add(Number(row.line));
    }
    const seenTaxIds = new Set<string>();
    const seenNames = new Set<string>();
    return people.map((person) => {
      if (person.problems.length) return { person, row: rowOf(person, 'invalid') };
      const keys = taxIdsOf(person).map(hmacOf);
      if (keys.some((key) => registered.has(key))) return { person, row: rowOf(person, 'existing', ['tax_id_registered']) };
      if (keys.some((key) => seenTaxIds.has(key))) return { person, row: rowOf(person, 'existing', ['tax_id_repeated']) };
      keys.forEach((key) => seenTaxIds.add(key));
      const name = `${person.registration.nature}:${plain(person.registration.fullName)}`;
      const repeated = homonyms.has(person.line) || seenNames.has(name);
      seenNames.add(name);
      return { person, row: rowOf(person, repeated ? 'same_name' : 'ready') };
    });
  }

  /** Cadastra as linhas prontas e as de nome repetido confirmadas. Cada pessoa é gravada por si: uma recusa não desfaz as demais. */
  async import(session: LawSession, role: LawRole, input: LawPeopleImportInput, today: string): Promise<LawPeopleImportResult> {
    const confirmed = new Set(input.confirmedLines ?? []);
    const left: LawPeopleImportRow[] = [];
    let created = 0;
    const entries = await this.classify(session, role, readPeopleFile(input.content, today).people);
    for (const { person, row } of entries) {
      if (row.status !== 'ready' && !(row.status === 'same_name' && confirmed.has(row.line))) { left.push(row); continue; }
      try {
        await this.people.create(session, { ...person.registration, ...(row.status === 'same_name' ? { confirmDuplicateName: true } : {}) }, role);
        created += 1;
      } catch (error) {
        // Outra pessoa pode ter cadastrado no meio da importação: a linha volta com o motivo, sem interromper as demais.
        if (error instanceof PersonTaxIdTakenError) left.push(rowOf(person, 'existing', ['tax_id_registered']));
        else if (error instanceof PersonNameDuplicateError) left.push(rowOf(person, 'same_name'));
        else if (error instanceof TypeError) left.push(rowOf(person, 'invalid', ['not_saved']));
        else throw error;
      }
    }
    await recordAudit(this.pool, session, { action: 'person.imported', resourceType: 'person_file', resourceId: randomUUID(), data: { created, left: left.length } });
    return { created, left };
  }

  /**
   * Arquivo com as mesmas colunas da importação. Só pela rota com person.document.reveal, porque reúne contatos de muita gente;
   * quem tem sigilo acima do perfil fica de fora. A auditoria guarda as quantidades, nunca os dados.
   */
  async export(session: LawSession, role: LawRole, input: LawPeopleExportInput): Promise<LawPeopleExport> {
    const tenant = [session.tenant.organizationId, session.tenant.unitId];
    const conditions = ['organization_id = ?', 'unit_id = ?'];
    const values: string[] = [...tenant];
    if (input.nature) { conditions.push('person_nature = ?'); values.push(input.nature); }
    const query = input.query?.trim();
    if (query) { conditions.push('(full_name LIKE ? OR trade_name LIKE ?)'); values.push(likeContains(query), likeContains(query)); }
    if (input.taxId) {
      conditions.push('person_id = (SELECT person_id FROM law_person_documents WHERE organization_id = ? AND unit_id = ? AND tax_id_hmac = ?)');
      values.push(...tenant, this.protector.taxIdHmac(input.taxId.length === 11 ? 'cpf' : 'cnpj', input.taxId));
    }
    for (const label of [...(input.profession ? [personLabelSql('profession', input.profession)] : []), ...(input.tag ? [personLabelSql('tag', input.tag)] : [])]) {
      conditions.push(label.sql);
      values.push(...label.values);
    }
    type PersonRow = RowDataPacket & { id: string; nature: LawPersonNature; fullName: string; tradeName: string | null; birthDate: string | null; birthplace: string | null };
    // O limite conta só quem o perfil lê: os demais não vão ao arquivo e não podem impedir a exportação.
    const readable = "(? IN ('judge', 'lead') OR confidentiality_level = 0 OR (confidentiality_level = 1 AND ? = 'server'))";
    const [people] = await this.pool.execute<PersonRow[]>(`SELECT person_id AS id, person_nature AS nature, full_name AS fullName, trade_name AS tradeName,
        DATE_FORMAT(birth_date, '%d/%m/%Y') AS birthDate, birthplace
      FROM law_people WHERE ${conditions.join(' AND ')} AND ${readable} ORDER BY full_name, person_id LIMIT ${LAW_PEOPLE_EXPORT_MAX + 1}`, [...values, role, role]);
    if (people.length > LAW_PEOPLE_EXPORT_MAX) throw new PeopleExportTooLargeError();
    const lines = [LAW_PEOPLE_TRANSFER_COLUMNS.map(cell).join(';')];
    for (let start = 0; start < people.length; start += 500) {
      const batch = people.slice(start, start + 500);
      const labels = await readPersonLabels(this.pool, session.tenant, batch.map((person) => person.id));
      const lists = await this.listsOf(tenant, batch.map((person) => person.id), input.documents);
      for (const person of batch) {
        const address = lists.addresses.get(person.id);
        const join = (map: Map<string, string[]>) => (map.get(person.id) ?? []).join(' | ');
        lines.push([person.nature === 'legal' ? 'Jurídica' : 'Física', person.fullName, person.tradeName, join(lists.cpf), join(lists.cnpj), person.birthDate, person.birthplace,
          labels.get(person.id)?.professions.join(' | '), labels.get(person.id)?.tags.join(' | '),
          join(lists.phones), join(lists.whatsapps), join(lists.emails), address?.postalCode, address?.street, address?.number, address?.complement, address?.district,
          address?.city, address?.state].map(cell).join(';'));
      }
    }
    // Na busca por documento ou etiqueta, dizer que alguém ficou de fora confirmaria um dado que o perfil não lê.
    let withheld = 0;
    if (!input.taxId && !input.profession && !input.tag) {
      const [[total]] = await this.pool.execute<Array<RowDataPacket & { total: number }>>(`SELECT COUNT(*) AS total FROM law_people WHERE ${conditions.join(' AND ')} AND NOT ${readable}`, [...values, role, role]);
      withheld = Number(total!.total);
    }
    const audit = await recordAudit(this.pool, session, { action: 'person.exported', resourceType: 'person_file', resourceId: randomUUID(),
      data: { exported: people.length, documents: input.documents, withheld } });
    if (audit.affectedRows !== 1) throw new Error('People export audit event was not recorded.');
    return { content: `\uFEFF${lines.join('\r\n')}\r\n`, exported: people.length, withheld };
  }

  private async listsOf(tenant: string[], ids: readonly string[], documents: boolean) {
    const key = [...tenant, ...ids];
    const scope = `WHERE organization_id = ? AND unit_id = ? AND person_id IN (${ids.map(() => '?').join(', ')}) ORDER BY person_id, position`;
    const grouped = async (table: string, column: string) => {
      const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; value: string }>>(`SELECT person_id AS id, ${column} AS value FROM ${table} ${scope}`, key);
      const map = new Map<string, string[]>();
      for (const row of rows) map.set(row.id, [...(map.get(row.id) ?? []), row.value]);
      return map;
    };
    const cpf = new Map<string, string[]>();
    const cnpj = new Map<string, string[]>();
    if (documents) {
      const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; type: string; cipher: Buffer }>>(
        `SELECT person_id AS id, document_type AS type, number_ciphertext AS cipher FROM law_person_documents ${scope}`, key);
      for (const row of rows) {
        const target = row.type === 'cpf' ? cpf : row.type === 'cnpj' ? cnpj : null;
        target?.set(row.id, [this.protector.open(Buffer.from(row.cipher))]);
      }
    }
    type AddressRow = RowDataPacket & { id: string } & Record<'street' | 'number' | 'complement' | 'district' | 'city' | 'state' | 'postalCode', string | null>;
    const [addressRows] = await this.pool.execute<AddressRow[]>(`SELECT person_id AS id, street, street_number AS number, complement, district, city, state,
      postal_code AS postalCode FROM law_person_addresses ${scope}`, key);
    const addresses = new Map<string, AddressRow>();
    for (const row of addressRows) if (!addresses.has(row.id)) addresses.set(row.id, row);
    return { cpf, cnpj, addresses, phones: await grouped('law_person_phones', 'phone_number'), whatsapps: await grouped('law_person_whatsapps', 'phone_number'),
      emails: await grouped('law_person_emails', 'email') };
  }
}

/** O arquivo cabe em 700 mil caracteres; em JSON, com acentos e aspas escapadas, o corpo passa do limite geral da API. */
const IMPORT_BODY_LIMIT_BYTES = 3 * 1_048_576;
const errorResponse = { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } as const;

export function registerPeopleTransferRoutes(app: FastifyInstance, pool: Pool, secret: string): void {
  const transfer = new PeopleTransferService(pool, secret);
  registerDomainErrors(app, transferErrors);
  const today = (session: LawSession) => unitToday(pool, session.tenant);

  app.post<{ Body: LawPeopleImportInput }>('/people/import/preview', {
    schema: { body: lawPeopleImportInputSchema, response: { 200: lawPeopleImportPreviewSchema, 403: errorResponse, 422: errorResponse } },
    bodyLimit: IMPORT_BODY_LIMIT_BYTES,
    config: { permission: 'person.manage' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return transfer.preview(session, authorization.role, request.body.content, await today(session));
  });

  app.post<{ Body: LawPeopleImportInput }>('/people/import', {
    schema: { body: lawPeopleImportInputSchema, response: { 200: lawPeopleImportResultSchema, 403: errorResponse, 422: errorResponse } },
    bodyLimit: IMPORT_BODY_LIMIT_BYTES,
    config: { permission: 'person.manage' },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return transfer.import(session, authorization.role, request.body, await today(session));
  });

  app.post<{ Body: LawPeopleExportInput }>('/people/export', {
    schema: { body: lawPeopleExportInputSchema, response: { 200: lawPeopleExportSchema, 403: errorResponse, 422: errorResponse } },
    config: { permission: ['person.read', 'person.document.reveal'] },
  }, async (request) => {
    const { session, authorization } = lawContext(request);
    return transfer.export(session, authorization.role, request.body);
  });
}
