import { isLawBirthDate, isLawPersonEmail, type LawPersonDetail, type LawPersonDocumentType, type LawPersonRegistration } from '@fokus/contracts';
import { digitsOf, formatCpf, formatPhone, formatPostalCode, isCpfValid, phoneDigits } from './person-format';

/** Rascunho do formulário da pessoa (REI-701): tudo em texto, como digitado; `toRegistration` converte para a API. */
type DocumentDraft = { type: LawPersonDocumentType; number: string; issuer: string };
type AddressDraft = { street: string; number: string; complement: string; district: string; city: string; state: string; postalCode: string };
type PhoneDraft = { number: string; label: string };
type EmailDraft = { address: string };
export type Draft = {
  fullName: string;
  birthDate: string;
  birthplace: string;
  documents: DocumentDraft[];
  addresses: AddressDraft[];
  phones: PhoneDraft[];
  emails: EmailDraft[];
};

export const emptyDocument = (): DocumentDraft => ({ type: 'cpf', number: '', issuer: '' });
export const emptyAddress = (): AddressDraft => ({ street: '', number: '', complement: '', district: '', city: '', state: 'BA', postalCode: '' });
export const emptyPhone = (): PhoneDraft => ({ number: '', label: '' });
export const emptyEmail = (): EmailDraft => ({ address: '' });

export function draftOf(person: LawPersonDetail | null): Draft {
  if (!person) return { fullName: '', birthDate: '', birthplace: '', documents: [], addresses: [], phones: [], emails: [] };
  return {
    fullName: person.fullName,
    birthDate: person.birthDate ?? '',
    birthplace: person.birthplace ?? '',
    documents: person.documents.map((document) => ({
      type: document.type, number: document.type === 'cpf' ? formatCpf(document.number) : document.number, issuer: document.issuer ?? '',
    })),
    addresses: person.addresses.map((address) => ({
      street: address.street, number: address.number ?? '', complement: address.complement ?? '', district: address.district ?? '',
      city: address.city, state: address.state, postalCode: address.postalCode ? formatPostalCode(address.postalCode) : '',
    })),
    phones: person.phones.map((phone) => ({ number: formatPhone(phone.number), label: phone.label ?? '' })),
    emails: person.emails.map((email) => ({ address: email.address })),
  };
}

const clean = (value: string): string => value.trim().replace(/\s+/g, ' ');
const optional = (value: string): string | null => clean(value) || null;
const isBlank = (row: Record<string, string>, ignore: string[] = []) =>
  Object.entries(row).every(([key, value]) => ignore.includes(key) || clean(value) === '');

type Problems = Record<string, string>;

/** Converte o rascunho no corpo da API e junta os problemas por campo; linhas em branco são descartadas. */
export function toRegistration(draft: Draft, today: string): { body: LawPersonRegistration; problems: Problems } {
  const problems: Problems = {};
  const fullName = clean(draft.fullName);
  if (!fullName) problems.fullName = 'Informe o nome completo.';
  if (draft.birthDate && !isLawBirthDate(draft.birthDate, today)) problems.birthDate = 'Informe uma data de nascimento válida, que não seja futura.';

  const documents = draft.documents.map((document, index) => ({ document, index })).filter(({ document }) => !isBlank(document, ['type']));
  const cpfCount = documents.filter(({ document }) => document.type === 'cpf').length;
  for (const { document, index } of documents) {
    const number = document.type === 'cpf' ? digitsOf(document.number) : clean(document.number);
    if (!number) problems[`documents.${index}`] = 'Informe o número do documento.';
    else if (document.type === 'cpf' && !isCpfValid(number)) problems[`documents.${index}`] = 'CPF inválido. Confira os dígitos.';
    else if (document.type === 'cpf' && cpfCount > 1) problems[`documents.${index}`] = 'Informe um único CPF por pessoa.';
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

  return {
    problems,
    body: {
      fullName,
      birthDate: draft.birthDate || null,
      birthplace: optional(draft.birthplace),
      documents: documents.map(({ document }) => ({
        type: document.type,
        number: document.type === 'cpf' ? digitsOf(document.number) : clean(document.number),
        issuer: optional(document.issuer),
      })),
      addresses: addresses.map(({ address }) => ({
        street: clean(address.street), number: optional(address.number), complement: optional(address.complement),
        district: optional(address.district), city: clean(address.city), state: address.state,
        postalCode: address.postalCode ? digitsOf(address.postalCode) : null,
      })),
      phones: phones.map(({ phone }) => ({ number: phoneDigits(phone.number), label: optional(phone.label) })),
      emails: emails.map(({ email }) => ({ address: clean(email.address) })),
    },
  };
}

