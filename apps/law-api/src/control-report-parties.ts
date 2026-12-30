import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { PersonDocumentProtector } from './people.js';

/** Réu e vítima mostrados na relação (Jorge, 27/12/2026), ou réu e autor no processo cível: nome, CPF ou CNPJ, telefone principal e primeiro endereço do cadastro. */
export type Party = { id: string; name: string; taxId: string | null; phone: string | null; address: string | null; level: number; indicted?: boolean; claimant?: true };
export type RecordParties = { accused: Party[]; victim: Party[] };

const BATCH = 1000;
const taxId = (digits: string) => (digits.length === 11 ? digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, 'CPF $1.$2.$3-$4') : digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, 'CNPJ $1.$2.$3/$4-$5'));
const phone = (value: string) => value.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
type AddressRow = RowDataPacket & { personId: string; street: string; number: string | null; complement: string | null; district: string | null; city: string; state: string; postalCode: string | null };
const address = (row: AddressRow) => [[row.street, row.number, row.complement, row.district].filter(Boolean).join(', '), `${row.city}/${row.state}`, row.postalCode ? `CEP ${row.postalCode.replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : null].filter(Boolean).join(', ');

/** Separa uma pessoa da outra na célula. O PDF só divide o registro neste ponto. */
export const PARTY_BREAK = '\n\n';
/** O que falta no cadastro aparece como não informado, para a chefia notar na conferência. */
export const partyText = (people: readonly Party[], role: string, indicted?: string): string => (people.length ? people.map((person) => [`${person.indicted && indicted ? indicted : role}: ${person.name}`, person.taxId ?? 'CPF não informado', person.phone ? `Telefone ${person.phone}` : 'Telefone não informado', person.address ?? 'Endereço não informado'].join('\n')).join(PARTY_BREAK) : 'Não vinculado ao processo');
/** Quem são as pessoas, sem documento nem contatos, e quem já foi indiciada no inquérito ou é autora, porque muda o nome mostrado. Só entra no resumo da relação, nunca no arquivo. */
export const partyNames = (people: readonly Party[], _role?: string, indicted?: string): string =>
  people.map((person) => `${person.id} ${person.name}${person.indicted && indicted ? ` ${indicted}` : ''}${person.claimant ? ' autor' : ''}`).join('\n');

/**
 * Réu e vítima de cada registro, na ordem dos registros. Se a pessoa do registro é ré ou vítima do processo, só ela entra naquela coluna: a relação não leva
 * os dados das outras vítimas, que têm registro próprio ou não têm medida.
 */
export async function partiesOf(db: Pool | PoolConnection, scope: readonly [string, string], records: ReadonlyArray<{ processId: string; personId: string }>, secret: string, lock: boolean): Promise<RecordParties[]> {
  /** Consulta em lotes: a tela soma os períodos de várias relações, e a lista de identificadores pode passar de um comando razoável. */
  const inBatches = async <T extends RowDataPacket>(ids: readonly string[], sql: (marks: string) => string): Promise<T[]> => {
    const rows: T[] = [];
    for (let start = 0; start < ids.length; start += BATCH) {
      const batch = ids.slice(start, start + BATCH);
      const [found] = await db.execute<T[]>(`${sql(batch.map(() => '?').join(', '))}${lock ? ' FOR SHARE' : ''}`, [...scope, ...batch]);
      rows.push(...found);
    }
    return rows;
  };
  type Link = RowDataPacket & { processId: string; personId: string; role: 'defendant' | 'victim' | 'claimant'; name: string; level: number; indicted: number };
  const links = await inBatches<Link>([...new Set(records.map((record) => record.processId))], (marks) => `SELECT l.process_id AS processId, l.person_id AS personId, l.role_code AS role, l.indicted_on IS NOT NULL AS indicted,
      p.full_name AS name, p.confidentiality_level AS level FROM law_process_people AS l JOIN law_people AS p ON p.organization_id = l.organization_id AND p.unit_id = l.unit_id AND p.person_id = l.person_id
    WHERE l.organization_id = ? AND l.unit_id = ? AND l.process_id IN (${marks}) AND l.role_code IN ('defendant', 'victim', 'claimant') ORDER BY p.full_name, l.person_id`);
  const byProcess = new Map<string, Link[]>();
  for (const link of links) byProcess.set(link.processId, [...(byProcess.get(link.processId) ?? []), link]);
  const chosen = records.map((record) => {
    const links = byProcess.get(record.processId) ?? [];
    const of = (...roles: Link['role'][]) => {
      const all = links.filter((link) => roles.includes(link.role));
      const own = all.filter((link) => link.personId === record.personId);
      return own.length ? own : all;
    };
    // A coluna de quem pede leva um papel só: a pessoa do registro, seja qual for o dela, ou o autor, ou a vítima. Vínculo antigo de vítima em
    // processo que passou a cível não aparece como autor.
    const asking = links.some((link) => link.role !== 'defendant' && link.personId === record.personId) ? of('victim', 'claimant')
      : links.some((link) => link.role === 'claimant') ? of('claimant') : of('victim');
    return { accused: of('defendant'), victim: asking };
  });
  const people = [...new Set(chosen.flatMap((item) => [...item.accused, ...item.victim]).map((link) => link.personId))];
  const first = <T extends { personId: string }>(rows: readonly T[]) => { const map = new Map<string, T>(); for (const row of rows) if (!map.has(row.personId)) map.set(row.personId, row); return map; };
  type NumberRow = RowDataPacket & { personId: string; number: string };
  const documentOf = first(await inBatches<RowDataPacket & { personId: string; cipher: Buffer }>(people, (marks) => `SELECT person_id AS personId, number_ciphertext AS cipher FROM law_person_documents
    WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) AND document_type IN ('cpf', 'cnpj') ORDER BY document_type DESC, position`));
  const phones = await inBatches<NumberRow>(people, (marks) => `SELECT person_id AS personId, phone_number AS number FROM law_person_phones WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) ORDER BY is_primary DESC, position`);
  const whatsapps = await inBatches<NumberRow>(people, (marks) => `SELECT person_id AS personId, phone_number AS number FROM law_person_whatsapps WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) ORDER BY is_primary DESC, position`);
  const phoneOf = first([...phones, ...whatsapps]);
  const addressOf = first(await inBatches<AddressRow>(people, (marks) => `SELECT person_id AS personId, street, street_number AS number, complement, district, city, state, postal_code AS postalCode FROM law_person_addresses
    WHERE organization_id = ? AND unit_id = ? AND person_id IN (${marks}) ORDER BY position`));
  const protector = new PersonDocumentProtector(secret);
  const view = new Map(people.map((id) => {
    const document = documentOf.get(id); const contact = phoneOf.get(id); const home = addressOf.get(id);
    return [id, { taxId: document ? taxId(protector.open(Buffer.from(document.cipher)).replace(/\D/g, '')) : null, phone: contact ? phone(contact.number) : null, address: home ? address(home) : null }] as const;
  }));
  const party = (link: Link): Party => ({ id: link.personId, name: link.name, level: Number(link.level), ...(Number(link.indicted) ? { indicted: true } : {}), ...(link.role === 'claimant' ? { claimant: true as const } : {}), ...view.get(link.personId)! });
  return chosen.map((item) => ({ accused: item.accused.map(party), victim: item.victim.map(party) }));
}
