import {
  LAW_PERSON_DOCUMENT_TYPES_BY_NATURE,
  isLawBirthDate,
  isLawPersonEmail,
  type LawPersonDetail,
  type LawPersonDocumentType,
  type LawPersonNature,
  type LawPersonRegistration,
} from '@fokus/contracts';
import { digitsOf, formatDocumentNumber, formatPhone, formatPostalCode, isCnpjValid, isCpfValid, phoneDigits } from './person-format';

/** Rascunho do formulário da pessoa (REI-701): tudo em texto, como digitado; `toRegistration` converte para a API. */
type DocumentDraft = { type: LawPersonDocumentType; number: string; issuer: string };
type AddressDraft = { street: string; number: string; complement: string; district: string; city: string; state: string; postalCode: string };
type PhoneDraft = { number: string; label: string };
type EmailDraft = { address: string };
type CompanyDraft = { companyId: string; role: string };
export type Draft = {
  nature: LawPersonNature;
  fullName: string;
  tradeName: string;
  birthDate: string;
  birthplace: string;
  documents: DocumentDraft[];
  addresses: AddressDraft[];
  phones: PhoneDraft[];
  emails: EmailDraft[];
  companies: CompanyDraft[];
};
export type DraftList = 'documents' | 'addresses' | 'phones' | 'emails' | 'companies';

export const emptyDocument = (nature: LawPersonNature): DocumentDraft => ({ type: nature === 'legal' ? 'cnpj' : 'cpf', number: '', issuer: '' });
export const emptyAddress = (): AddressDraft => ({ street: '', number: '', complement: '', district: '', city: '', state: 'BA', postalCode: '' });
export const emptyPhone = (): PhoneDraft => ({ number: '', label: '' });
export const emptyEmail = (): EmailDraft => ({ address: '' });
export const emptyCompany = (): CompanyDraft => ({ companyId: '', role: '' });

/** Textos que mudam com a natureza da pessoa. */
export const natureText = {
  natural: { label: 'Pessoa física', name: 'Nome completo', date: 'Data de nascimento', section: 'Dados pessoais' },
  legal: { label: 'Pessoa jurídica', name: 'Razão social', date: 'Data de constituição', section: 'Dados da pessoa jurídica' },
} as const;

export function draftOf(person: LawPersonDetail | null): Draft {
  if (!person) {
    return {
      nature: 'natural', fullName: '', tradeName: '', birthDate: '', birthplace: '',
      documents: [], addresses: [], phones: [], emails: [], companies: [],
    };
  }
  return {
    nature: person.nature,
    fullName: person.fullName,
    tradeName: person.tradeName ?? '',
    birthDate: person.birthDate ?? '',
    birthplace: person.birthplace ?? '',
    documents: person.documents.map((document) => ({
      type: document.type, number: formatDocumentNumber(document.type, document.number), issuer: document.issuer ?? '',
    })),
    addresses: person.addresses.map((address) => ({
      street: address.street, number: address.number ?? '', complement: address.complement ?? '', district: address.district ?? '',
      city: address.city, state: address.state, postalCode: address.postalCode ? formatPostalCode(address.postalCode) : '',
    })),
    phones: person.phones.map((phone) => ({ number: formatPhone(phone.number), label: phone.label ?? '' })),
    emails: person.emails.map((email) => ({ address: email.address })),
    companies: person.companies.map((company) => ({ companyId: company.companyId, role: company.role ?? '' })),
  };
}

/** Troca a natureza no cadastro: descarta o que não cabe na outra (documentos de outro tipo, naturalidade, vínculos). */
export function withNature(draft: Draft, nature: LawPersonNature): Draft {
  if (draft.nature === nature) return draft;
  const allowed = LAW_PERSON_DOCUMENT_TYPES_BY_NATURE[nature];
  return {
    ...draft,
    nature,
    tradeName: nature === 'legal' ? draft.tradeName : '',
    birthplace: nature === 'natural' ? draft.birthplace : '',
    documents: draft.documents.filter((document) => allowed.includes(document.type)),
    companies: nature === 'natural' ? draft.companies : [],
  };
}

const clean = (value: string): string => value.trim().replace(/\s+/g, ' ');
const optional = (value: string): string | null => clean(value) || null;
const isBlank = (row: Record<string, string>, ignore: string[] = []) =>
  Object.entries(row).every(([key, value]) => ignore.includes(key) || clean(value) === '');
const numberOf = (document: DocumentDraft) =>
  (document.type === 'cpf' || document.type === 'cnpj' ? digitsOf(document.number) : clean(document.number));

type Problems = Record<string, string>;

/**
 * Converte o rascunho no corpo da API e junta os problemas por campo; linhas em branco são descartadas. A natureza só
 * vai no cadastro (`creating`), porque não muda na edição.
 */
export function toRegistration(draft: Draft, today: string, creating = true): { body: LawPersonRegistration; problems: Problems } {
  const problems: Problems = {};
  const legal = draft.nature === 'legal';
  const fullName = clean(draft.fullName);
  if (!fullName) problems.fullName = legal ? 'Informe a razão social.' : 'Informe o nome completo.';
  if (draft.birthDate && !isLawBirthDate(draft.birthDate, today)) {
    problems.birthDate = `Informe uma ${legal ? 'data de constituição' : 'data de nascimento'} válida, que não seja futura.`;
  }

  const documents = draft.documents.map((document, index) => ({ document, index })).filter(({ document }) => !isBlank(document, ['type']));
  const count = (type: LawPersonDocumentType) => documents.filter(({ document }) => document.type === type).length;
  for (const { document, index } of documents) {
    const number = numberOf(document);
    if (!number) problems[`documents.${index}`] = 'Informe o número do documento.';
    else if (document.type === 'cpf' && !isCpfValid(number)) problems[`documents.${index}`] = 'CPF inválido. Confira os dígitos.';
    else if (document.type === 'cnpj' && !isCnpjValid(number)) problems[`documents.${index}`] = 'CNPJ inválido. Confira os dígitos.';
    else if (document.type === 'cpf' && count('cpf') > 1) problems[`documents.${index}`] = 'Informe um único CPF por pessoa.';
    else if (document.type === 'cnpj' && count('cnpj') > 1) problems[`documents.${index}`] = 'Informe um único CNPJ por pessoa.';
  }
  const addresses = draft.addresses.map((address, index) => ({ address, index })).filter(({ address }) => !isBlank(address, ['state']));
  for (const { address, index } of addresses) {
    if (!clean(address.street) || !clean(address.city)) problems[`addresses.${index}`] = 'Informe ao menos o logradouro e a cidade.';
    else if (address.postalCode && digitsOf(address.postalCode).length !== 8) problems[`addresses.${index}`] = 'O CEP tem 8 dígitos.';
  }
  const phones = draft.phones.map((phone, index) => ({ phone, index })).filter(({ phone }) => !isBlank(phone));
  for (const { phone, index } of phones) {
    if (!/^\+?[0-9]{8,15}$/.test(phoneDigits(phone.number))) problems[`phones.${index}`] = 'Informe o telefone com DDD.';
  }
  const emails = draft.emails.map((email, index) => ({ email, index })).filter(({ email }) => !isBlank(email));
  for (const { email, index } of emails) {
    if (!isLawPersonEmail({ address: clean(email.address) })) problems[`emails.${index}`] = 'Informe um e-mail válido.';
  }
  const companies = legal ? [] : draft.companies.map((company, index) => ({ company, index })).filter(({ company }) => !isBlank(company));
  for (const { company, index } of companies) {
    if (!company.companyId) problems[`companies.${index}`] = 'Escolha a pessoa jurídica.';
    else if (companies.filter(({ company: other }) => other.companyId === company.companyId).length > 1) {
      problems[`companies.${index}`] = 'Esta pessoa jurídica já está vinculada.';
    }
  }

  const body: LawPersonRegistration = {
    ...(creating ? { nature: draft.nature } : {}),
    fullName,
    ...(legal ? { tradeName: optional(draft.tradeName) } : { birthplace: optional(draft.birthplace) }),
    birthDate: draft.birthDate || null,
    documents: documents.map(({ document }) => ({ type: document.type, number: numberOf(document), issuer: optional(document.issuer) })),
    addresses: addresses.map(({ address }) => ({
      street: clean(address.street), number: optional(address.number), complement: optional(address.complement),
      district: optional(address.district), city: clean(address.city), state: address.state,
      postalCode: address.postalCode ? digitsOf(address.postalCode) : null,
    })),
    phones: phones.map(({ phone }) => ({ number: phoneDigits(phone.number), label: optional(phone.label) })),
    emails: emails.map(({ email }) => ({ address: clean(email.address) })),
    ...(legal ? {} : { companies: companies.map(({ company }) => ({ companyId: company.companyId, role: optional(company.role) })) }),
  };
  return { problems, body };
}
