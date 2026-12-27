import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { PersonDocumentProtector } from './people.js';

/** Réu e vítima mostrados na relação (Jorge, 27/12/2026): nome, CPF ou CNPJ, telefone principal e primeiro endereço do cadastro. */
export type Party = { name: string; taxId: string | null; phone: string | null; address: string | null; level: number };
export type RecordParties = { accused: Party[]; victim: Party[] };

const taxId = (digits: string) => (digits.length === 11 ? digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, 'CPF $1.$2.$3-$4') : digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, 'CNPJ $1.$2.$3/$4-$5'));
const phone = (value: string) => value.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
type AddressRow = RowDataPacket & { personId: string; street: string; number: string | null; complement: string | null; district: string | null; city: string; state: string; postalCode: string | null };
const address = (row: AddressRow) => [[row.street, row.number, row.complement, row.district].filter(Boolean).join(', '), `${row.city}/${row.state}`, row.postalCode ? `CEP ${row.postalCode.replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : null].filter(Boolean).join(', ');

/** Separa uma pessoa da outra na célula. O PDF só divide o registro neste ponto. */
export const PARTY_BREAK = '\n\n';
/** O que falta no cadastro aparece como não informado, para a chefia notar na conferência. */
export const partyText = (people: readonly Party[], role: string): string => (people.length ? people.map((person) => [`${role}: ${person.name}`, person.taxId ?? 'CPF não informado', person.phone ? `Telefone ${person.phone}` : 'Telefone não informado', person.address ?? 'Endereço não informado'].join('\n')).join(PARTY_BREAK) : 'Não vinculado ao processo');
export const partyNames = (people: readonly Party[]): string => people.map((person) => person.name).join('\n');

/**
 * Réu e vítima de cada registro, na ordem dos registros. Se a pessoa do registro é ré ou vítima do processo, só ela entra naquela coluna: a relação não leva
 * os dados das outras vítimas, que têm registro próprio ou não têm medida.
 */
export async function partiesOf(db: Pool | PoolConnection, scope: readonly [string, string], records: ReadonlyArray<{ processId: string; personId: string }>, secret: string, lock: boolean): Promise<RecordParties[]> {
  const suffix = lock ? ' FOR SHARE' : '';
  const marks = (items: readonly string[]) => items.map(() => '?').join(', ');
  const processes = [...new Set(records.map((record) => record.processId))];
  const [links] = await db.execute<Array<RowDataPacket & { processId: string; personId: string; role: 'defendant' | 'victim'; name: string; level: number }>>(`SELECT l.process_id AS processId, l.person_id AS personId, l.role_code AS role,
      p.full_name AS name, p.confidentiality_level AS level FROM law_process_people AS l JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.role_code IN ('defendant', 'victim') AND l.process_id IN (${marks(processes)}) ORDER BY p.full_name, l.person_id${suffix}`, [...scope, ...processes]);
  const chosen = records.map((record) => {
    const of = (role: 'defendant' | 'victim') => {
      const all = links.filter((link) => link.processId === record.processId && link.role === role);
      const own = all.filter((link) => link.personId === record.personId);
      return own.length ? own : all;
    };
    return { accused: of('defendant'), victim: of('victim') };
  });
  const people = [...new Set(chosen.flatMap((item) => [...item.accused, ...item.victim]).map((link) => link.personId))];
  if (!people.length) return chosen.map(() => ({ accused: [], victim: [] }));
  const where = `WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks(people)})`;
  const values = [...scope, ...people];
  const [documents] = await db.execute<Array<RowDataPacket & { personId: string; cipher: Buffer }>>(`SELECT person_id AS personId, number_ciphertext AS cipher FROM law_person_documents ${where} AND document_type IN ('cpf', 'cnpj') ORDER BY document_type DESC, position${suffix}`, values);
  const [phones] = await db.execute<Array<RowDataPacket & { personId: string; number: string }>>(`SELECT person_id AS personId, phone_number AS number FROM law_person_phones ${where} ORDER BY is_primary DESC, position${suffix}`, values);
  const [whatsapps] = await db.execute<Array<RowDataPacket & { personId: string; number: string }>>(`SELECT person_id AS personId, phone_number AS number FROM law_person_whatsapps ${where} ORDER BY is_primary DESC, position${suffix}`, values);
  const [addresses] = await db.execute<AddressRow[]>(`SELECT person_id AS personId, street, street_number AS number, complement, district, city, state, postal_code AS postalCode FROM law_person_addresses ${where} ORDER BY position${suffix}`, values);
  const first = <T extends { personId: string }>(rows: readonly T[]) => { const map = new Map<string, T>(); for (const row of rows) if (!map.has(row.personId)) map.set(row.personId, row); return map; };
  const documentOf = first(documents); const phoneOf = first([...phones, ...whatsapps]); const addressOf = first(addresses);
  const protector = new PersonDocumentProtector(secret);
  const view = new Map(people.map((id) => {
    const document = documentOf.get(id); const contact = phoneOf.get(id); const home = addressOf.get(id);
    return [id, { taxId: document ? taxId(protector.open(Buffer.from(document.cipher)).replace(/\D/g, '')) : null, phone: contact ? phone(contact.number) : null, address: home ? address(home) : null }] as const;
  }));
  const party = (link: { personId: string; name: string; level: number }): Party => ({ name: link.name, level: Number(link.level), ...view.get(link.personId)! });
  return chosen.map((item) => ({ accused: item.accused.map(party), victim: item.victim.map(party) }));
}
