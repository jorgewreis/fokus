import {
  LAW_BRAZIL_STATES,
  LAW_PERSON_DOCUMENT_TYPES_BY_NATURE,
  isLawBirthDate,
  isLawPersonEmail,
  lawCnpjText,
  lawPhoneCategoryOf,
  type LawPhoneCategory,
  type LawPersonDetail,
  type LawPersonDocumentType,
  type LawPersonNature,
  type LawPersonRegistration,
  type LawContactProvenance,
  type LawContactSource,
} from '@fokus/contracts';
import { digitsOf, formatDocumentNumber, formatPhone, formatPostalCode, isCnpjValid, isCpfValid, phoneDigits } from './person-format';

/** Rascunho do formulário da pessoa (REI-701): tudo em texto, como digitado; `toRegistration` converte para a API. */
/**
 * Pessoa mestre (REI-842): o documento chega mascarado (`masked`) e volta assim na edição, para a API manter o gravado;
 * digitar outro número tira a máscara. O número inteiro só aparece pela revelação, que fica na auditoria.
 */
type DocumentDraft = { type: LawPersonDocumentType; number: string; issuer: string; masked?: boolean };
/** Procedência de cada contato (REI-842): de onde veio, quem informou e quando. A conferência é da rota própria. */
export type ProvenanceDraft = { source: LawContactSource | ''; informedBy: string; informedAt: string; verifiedAt: string | null };
type AddressDraft = { street: string; number: string; complement: string; district: string; city: string; state: string; postalCode: string } & Partial<ProvenanceDraft>;
type PhoneDraft = { number: string; label: string; category: LawPhoneCategory | ''; primary: boolean } & Partial<ProvenanceDraft>;
type WhatsappDraft = { number: string; label: string; primary: boolean } & Partial<ProvenanceDraft>;
type EmailDraft = { address: string } & Partial<ProvenanceDraft>;
const PROVENANCE_FIELDS = ['source', 'informedBy', 'informedAt', 'verifiedAt'];
export const emptyProvenance = (): ProvenanceDraft => ({ source: '', informedBy: '', informedAt: '', verifiedAt: null });
const provenanceDraftOf = (provenance: LawContactProvenance | null | undefined): ProvenanceDraft => ({
  source: provenance?.source ?? '', informedBy: provenance?.informedBy ?? '', informedAt: provenance?.informedAt ?? '', verifiedAt: provenance?.verifiedAt ?? null,
});
/** A procedência só vai à API com a origem escolhida; sem ela, o item fica sem procedência. */
export const provenanceBody = (draft: Partial<ProvenanceDraft>): { provenance?: LawContactProvenance } => (draft.source
  ? { provenance: { source: draft.source, informedBy: (draft.informedBy ?? '').trim().replace(/\s+/g, ' ') || null, informedAt: draft.informedAt || null } }
  : {});
type CompanyDraft = { companyId: string; role: string };
export type Draft = {
  nature: LawPersonNature;
  fullName: string;
  tradeName: string;
  birthDate: string;
  /** Naturalidade em dois campos (UF e cidade); a API guarda o texto "Cidade/UF". */
  birthState: string;
  birthCity: string;
  /** Órgão superior (REI-799): id de outra pessoa jurídica da unidade, ou vazio. Só a pessoa jurídica tem. */
  parentId: string;
  /** Sigilo da pessoa (REI-842), na mesma escala de graus do processo; só juiz e chefe mudam. */
  confidentialityLevel: number;
  documents: DocumentDraft[];
  addresses: AddressDraft[];
  phones: PhoneDraft[];
  whatsapps: WhatsappDraft[];
  emails: EmailDraft[];
  companies: CompanyDraft[];
  /** Profissão, só da pessoa física, e etiquetas (Jorge, 30/12/2026). */
  professions: string[];
  tags: string[];
};
export type DraftList = 'documents' | 'addresses' | 'phones' | 'whatsapps' | 'emails' | 'companies';

/**
 * Separa a naturalidade gravada em UF e cidade. O texto antigo "Cidade/UF" (ou "Cidade - UF") vira os dois campos; qualquer
 * outro texto já gravado fica inteiro na cidade, sem UF, para não perder dado.
 */
export function splitBirthplace(value: string | null | undefined): { city: string; state: string } {
  const text = (value ?? '').trim();
  const match = /^(.*?)\s*[/\-–]\s*([A-Za-z]{2})$/.exec(text);
  const state = match?.[2]?.toUpperCase() ?? '';
  if (match && match[1] && LAW_BRAZIL_STATES.includes(state)) return { city: match[1].trim(), state };
  return { city: text, state: '' };
}

/** Junta cidade e UF no texto que a API guarda: "Cidade/UF", ou só a cidade quando não há UF. */
export const joinBirthplace = (city: string, state: string): string => {
  const name = city.trim().replace(/\s+/g, ' ');
  return name && state ? `${name}/${state}` : name;
};

export const emptyDocument = (nature: LawPersonNature): DocumentDraft => ({ type: nature === 'legal' ? 'cnpj' : 'cpf', number: '', issuer: '' });
export const emptyAddress = (): AddressDraft => ({ street: '', number: '', complement: '', district: '', city: '', state: 'BA', postalCode: '', ...emptyProvenance() });
export const emptyPhone = (first = false): PhoneDraft => ({ number: '', label: '', category: '', primary: first, ...emptyProvenance() });
export const emptyWhatsapp = (first = false): WhatsappDraft => ({ number: '', label: '', primary: first, ...emptyProvenance() });

/** Categoria que o número brasileiro pede; vazia enquanto o número está incompleto ou é estrangeiro. */
export const categoryOfNumber = (digits: string): LawPhoneCategory | '' => lawPhoneCategoryOf(digits) ?? '';

/** Marca um item da lista como o principal (os demais deixam de ser). */
export const withPrimary = <T extends { primary: boolean }>(rows: readonly T[], index: number): T[] =>
  rows.map((row, at) => ({ ...row, primary: at === index }));

/** Depois de remover uma linha, a lista não fica sem principal: o primeiro assume. */
export const ensurePrimary = <T extends { primary: boolean }>(rows: readonly T[]): T[] =>
  rows.length > 0 && !rows.some((row) => row.primary) ? withPrimary(rows, 0) : [...rows];
export const emptyEmail = (): EmailDraft => ({ address: '', ...emptyProvenance() });
export const emptyCompany = (): CompanyDraft => ({ companyId: '', role: '' });

/** Textos que mudam com a natureza da pessoa. */
export const natureText = {
  natural: { label: 'Pessoa física', name: 'Nome completo', section: 'Dados pessoais' },
  legal: { label: 'Pessoa jurídica', name: 'Razão social', section: 'Dados da pessoa jurídica' },
} as const;

export function draftOf(person: LawPersonDetail | null): Draft {
  if (!person) {
    return {
      nature: 'natural', fullName: '', tradeName: '', birthDate: '', birthState: '', birthCity: '', parentId: '', confidentialityLevel: 0,
      documents: [], addresses: [], phones: [], whatsapps: [], emails: [], companies: [], professions: [], tags: [],
    };
  }
  return {
    nature: person.nature,
    fullName: person.fullName,
    tradeName: person.tradeName ?? '',
    birthDate: person.birthDate ?? '',
    ...(({ city, state }) => ({ birthCity: city, birthState: state }))(splitBirthplace(person.birthplace)),
    parentId: person.parentId ?? '',
    confidentialityLevel: person.confidentialityLevel ?? 0,
    documents: person.documents.map((document) => ({
      type: document.type, number: document.masked ? document.number : formatDocumentNumber(document.type, document.number), issuer: document.issuer ?? '',
      ...(document.masked ? { masked: true } : {}),
    })),
    addresses: person.addresses.map((address) => ({
      street: address.street, number: address.number ?? '', complement: address.complement ?? '', district: address.district ?? '',
      city: address.city, state: address.state, postalCode: address.postalCode ? formatPostalCode(address.postalCode) : '',
      ...provenanceDraftOf(address.provenance),
    })),
    phones: person.phones.map((phone) => ({
      number: formatPhone(phone.number), label: phone.label ?? '', category: phone.category ?? '', primary: Boolean(phone.primary),
      ...provenanceDraftOf(phone.provenance),
    })),
    whatsapps: person.whatsapps.map((channel) => ({ number: formatPhone(channel.number), label: channel.label ?? '', primary: Boolean(channel.primary),
      ...provenanceDraftOf(channel.provenance) })),
    emails: person.emails.map((email) => ({ address: email.address, ...provenanceDraftOf(email.provenance) })),
    companies: person.companies.map((company) => ({ companyId: company.companyId, role: company.role ?? '' })),
    professions: person.professions ?? [],
    tags: person.tags ?? [],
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
    birthDate: nature === 'natural' ? draft.birthDate : '',
    birthState: nature === 'natural' ? draft.birthState : '',
    birthCity: nature === 'natural' ? draft.birthCity : '',
    parentId: nature === 'legal' ? draft.parentId : '',
    documents: draft.documents.filter((document) => allowed.includes(document.type)),
    companies: nature === 'natural' ? draft.companies : [],
    professions: nature === 'natural' ? draft.professions : [],
  };
}

const clean = (value: string): string => value.trim().replace(/\s+/g, ' ');
const optional = (value: string): string | null => clean(value) || null;
const isBlank = (row: Record<string, unknown>, ignore: string[] = []) =>
  Object.entries(row).every(([key, value]) => ignore.includes(key) || PROVENANCE_FIELDS.includes(key) || typeof value !== 'string' || clean(value) === '');
const numberOf = (document: DocumentDraft) =>
  (document.type === 'cpf' ? digitsOf(document.number) : document.type === 'cnpj' ? lawCnpjText(document.number) : clean(document.number));

type Problems = Record<string, string>;

/** Partículas que ficam em minúsculas no meio do nome: "Maria da Silva", "João dos Santos e Souza". */
const NAME_PARTICLES = new Set(['da', 'das', 'de', 'do', 'dos', 'e', 'di', 'du', 'del', 'della', 'van', 'von']);
const ROMAN_NUMERAL = /^(?=[ivxl]+$)(x{0,3})(ix|iv|v?i{0,3})$/;

const capitalized = (part: string): string => part.charAt(0).toLocaleUpperCase('pt-BR') + part.slice(1);

/**
 * Padroniza o nome de pessoa física com iniciais maiúsculas: "IAN DAS NEVES SANTOS" e "ian das neves santos" viram
 * "Ian das Neves Santos". As partículas (da, das, de, do, dos, e) ficam em minúsculas fora da primeira palavra, numerais
 * romanos ficam em maiúsculas ("Pedro II") e cada parte de nome composto ou com apóstrofo ganha a inicial ("Ana-Clara",
 * "D'Ávila"). Razão social de pessoa jurídica não passa por aqui: siglas como LTDA e S.A. ficam como foram digitadas.
 */
export function formatPersonName(value: string): string {
  return clean(value).split(' ').filter(Boolean).map((word, index) => {
    const lower = word.toLocaleLowerCase('pt-BR');
    if (index > 0 && NAME_PARTICLES.has(lower)) return lower;
    if (index > 0 && ROMAN_NUMERAL.test(lower)) return lower.toLocaleUpperCase('pt-BR');
    return lower.split('-').map((part) => part.split("'").map(capitalized).join("'")).join('-');
  }).join(' ');
}

/**
 * Converte o rascunho no corpo da API e junta os problemas por campo; linhas em branco são descartadas. A natureza só
 * vai no cadastro (`creating`), porque não muda na edição.
 */
export function toRegistration(draft: Draft, today: string, creating = true, confirmDuplicateName = false): { body: LawPersonRegistration; problems: Problems } {
  const problems: Problems = {};
  const legal = draft.nature === 'legal';
  const fullName = legal ? clean(draft.fullName) : formatPersonName(draft.fullName);
  if (!fullName) problems.fullName = legal ? 'Informe a razão social.' : 'Informe o nome completo.';
  // A ficha da pessoa jurídica não tem data (Jorge, 28/12/2026); a já gravada segue como está.
  if (!legal && draft.birthDate && !isLawBirthDate(draft.birthDate, today)) {
    problems.birthDate = 'Informe uma data de nascimento válida, anterior a hoje.';
  }
  if (!legal && draft.birthState && !clean(draft.birthCity)) problems.birthplace = 'Informe a cidade de nascimento ou deixe a UF em branco.';
  const birthplace = joinBirthplace(draft.birthCity, draft.birthState);
  if (birthplace.length > 120) problems.birthplace = 'A naturalidade é longa demais. Abrevie o nome da cidade.';

  const documents = draft.documents.map((document, index) => ({ document, index })).filter(({ document }) => !isBlank(document, ['type']));
  const count = (type: LawPersonDocumentType) => documents.filter(({ document }) => document.type === type).length;
  for (const { document, index } of documents) {
    const number = numberOf(document);
    // O mascarado é o gravado, que a API confere; aqui só conta para o CPF ou CNPJ único.
    if (document.masked) {
      if ((document.type === 'cpf' || document.type === 'cnpj') && count(document.type) > 1) problems[`documents.${index}`] = `Informe um único ${document.type.toUpperCase()} por pessoa.`;
      continue;
    }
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
  const phones = draft.phones.map((phone, index) => ({ phone, index })).filter(({ phone }) => !isBlank({ number: phone.number, label: phone.label }));
  for (const { phone, index } of phones) {
    const digits = phoneDigits(phone.number);
    const kind = categoryOfNumber(digits);
    if (!/^\+?[0-9]{8,15}$/.test(digits)) problems[`phones.${index}`] = 'Informe o telefone com DDD.';
    else if (!digits.startsWith('+') && !kind) problems[`phones.${index}`] = 'DDD ou número inválido. Celular tem 9 dígitos e começa em 9; fixo tem 8 dígitos.';
    else if (!digits.startsWith('+') && phone.category && phone.category !== kind) {
      problems[`phones.${index}`] = `Este número é de ${kind === 'mobile' ? 'celular' : 'telefone fixo'}. Corrija a categoria.`;
    }
  }
  const whatsapps = draft.whatsapps.map((channel, index) => ({ channel, index })).filter(({ channel }) => !isBlank({ number: channel.number, label: channel.label }));
  for (const { channel, index } of whatsapps) {
    const digits = phoneDigits(channel.number);
    if (!/^\+?[0-9]{8,15}$/.test(digits)) problems[`whatsapps.${index}`] = 'Informe o número do WhatsApp com DDD.';
    else if (!digits.startsWith('+') && categoryOfNumber(digits) !== 'mobile') problems[`whatsapps.${index}`] = 'O WhatsApp precisa de um número de celular com DDD válido.';
  }
  const emails = draft.emails.map((email, index) => ({ email, index })).filter(({ email }) => !isBlank(email));
  for (const { email, index } of emails) {
    if (!isLawPersonEmail({ address: clean(email.address) })) problems[`emails.${index}`] = 'Informe um e-mail válido.';
  }
  // Procedência (REI-842): quem informou e quando só valem com a origem; a data não pode ser futura.
  const provenanceRows: Array<[string, Partial<ProvenanceDraft>, number]> = [
    ...addresses.map(({ address, index }) => ['addresses', address, index] as [string, Partial<ProvenanceDraft>, number]),
    ...phones.map(({ phone, index }) => ['phones', phone, index] as [string, Partial<ProvenanceDraft>, number]),
    ...whatsapps.map(({ channel, index }) => ['whatsapps', channel, index] as [string, Partial<ProvenanceDraft>, number]),
    ...emails.map(({ email, index }) => ['emails', email, index] as [string, Partial<ProvenanceDraft>, number]),
  ];
  for (const [list, row, index] of provenanceRows) {
    if (problems[`${list}.${index}`]) continue;
    if (!row.source && (clean(row.informedBy ?? '') || row.informedAt)) problems[`${list}.${index}`] = 'Escolha a procedência do contato.';
    else if (row.informedAt && (!/^\d{4}-\d{2}-\d{2}$/.test(row.informedAt) || row.informedAt > today)) problems[`${list}.${index}`] = 'A data em que foi informado não pode ser futura.';
  }
  if (!Number.isInteger(draft.confidentialityLevel) || draft.confidentialityLevel < 0 || draft.confidentialityLevel > 5) problems.confidentialityLevel = 'Escolha um grau de sigilo de 0 a 5.';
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
    ...(legal ? { tradeName: optional(draft.tradeName) } : { birthplace: birthplace || null }),
    // Órgão superior (REI-799): no cadastro só vai se houver; na edição, nulo desvincula.
    ...(legal && (draft.parentId || !creating) ? { parentId: draft.parentId || null } : {}),
    birthDate: draft.birthDate || null,
    // Sigilo: no cadastro só vai acima de zero; na edição vai sempre (sem mudança, a API não mexe).
    ...(draft.confidentialityLevel > 0 || !creating ? { confidentialityLevel: draft.confidentialityLevel } : {}),
    documents: documents.map(({ document }) => (document.masked
      ? { type: document.type, number: document.number, issuer: optional(document.issuer), masked: true }
      : { type: document.type, number: numberOf(document), issuer: optional(document.issuer) })),
    addresses: addresses.map(({ address }) => ({
      street: clean(address.street), number: optional(address.number), complement: optional(address.complement),
      district: optional(address.district), city: clean(address.city), state: address.state,
      postalCode: address.postalCode ? digitsOf(address.postalCode) : null, ...provenanceBody(address),
    })),
    phones: phones.map(({ phone }) => ({
      number: phoneDigits(phone.number), label: optional(phone.label),
      category: phone.category || categoryOfNumber(phoneDigits(phone.number)) || null, primary: phone.primary, ...provenanceBody(phone),
    })),
    whatsapps: whatsapps.map(({ channel }) => ({ number: phoneDigits(channel.number), label: optional(channel.label), primary: channel.primary, ...provenanceBody(channel) })),
    ...(confirmDuplicateName ? { confirmDuplicateName: true } : {}),
    emails: emails.map(({ email }) => ({ address: clean(email.address), ...provenanceBody(email) })),
    // No cadastro, só vão se houver; na edição vão sempre, para a retirada valer.
    ...(!legal && (draft.professions.length || !creating) ? { professions: draft.professions } : {}),
    ...(draft.tags.length || !creating ? { tags: draft.tags } : {}),
    ...(legal ? {} : { companies: companies.map(({ company }) => ({ companyId: company.companyId, role: optional(company.role) })) }),
  };
  return { problems, body };
}

/** Junta um nome digitado aos já escolhidos: sem repetir (acento e caixa não distinguem) e com a grafia já usada na unidade. */
export function withLabel(chosen: readonly string[], typed: string, known: readonly string[]): string[] {
  const key = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const text = clean(typed);
  if (!text || chosen.some((name) => key(name) === key(text))) return [...chosen];
  return [...chosen, known.find((name) => key(name) === key(text)) ?? text];
}

/** Itens que a ficha cadastra por um mini formulário sempre visível (REI-741): o formulário vale um item por vez. */
export type EntryList = 'documents' | 'addresses' | 'phones' | 'whatsapps' | 'emails' | 'companies';
export type Entries = {
  documents: DocumentDraft; addresses: AddressDraft; phones: PhoneDraft; whatsapps: WhatsappDraft; emails: EmailDraft; companies: CompanyDraft;
};
export const emptyEntries = (nature: LawPersonNature, draft?: Draft): Entries => ({
  documents: emptyDocument(nature),
  addresses: emptyAddress(),
  phones: emptyPhone((draft?.phones.length ?? 0) === 0),
  whatsapps: emptyWhatsapp((draft?.whatsapps.length ?? 0) === 0),
  emails: emptyEmail(),
  companies: emptyCompany(),
});

/** O formulário está em branco? Mesmo critério com que `toRegistration` descarta linhas vazias. */
export function isEntryBlank(list: EntryList, row: Entries[EntryList]): boolean {
  if (list === 'documents') return isBlank(row as DocumentDraft, ['type', 'masked']);
  if (list === 'addresses') return isBlank(row as AddressDraft, ['state']);
  if (list === 'phones' || list === 'whatsapps') return isBlank({ number: (row as PhoneDraft).number, label: (row as PhoneDraft).label });
  if (list === 'companies') return isBlank(row as CompanyDraft);
  return isBlank({ address: (row as EmailDraft).address });
}

const entryBlankMessage: Record<EntryList, string> = {
  documents: 'Informe o número do documento para adicionar.',
  addresses: 'Informe ao menos o logradouro e a cidade para adicionar.',
  phones: 'Informe o telefone com DDD para adicionar.',
  whatsapps: 'Informe o número do WhatsApp com DDD para adicionar.',
  emails: 'Informe o e-mail para adicionar.',
  companies: 'Escolha a pessoa jurídica para vincular.',
};

/**
 * Confere o item do mini formulário com as mesmas regras do cadastro (CPF e CNPJ válidos e únicos, DDD, categoria,
 * CEP, e-mail) e devolve a mensagem do primeiro problema, ou null quando ele pode entrar na lista. `editing` é a
 * posição do item que está sendo editado, quando há.
 */
export function checkEntry(draft: Draft, list: EntryList, row: Entries[EntryList], editing: number | null, today: string): string | null {
  if (isEntryBlank(list, row)) return entryBlankMessage[list];
  const rows = [...draft[list]] as Array<Entries[EntryList]>;
  const at = editing ?? rows.length;
  rows[at] = row;
  const { problems } = toRegistration({ ...draft, [list]: rows } as Draft, today);
  return problems[`${list}.${at}`] ?? null;
}

/** Coloca o item na lista (no lugar do que está em edição) e mantém um único principal em telefones e WhatsApp. */
export function withEntry<K extends EntryList>(draft: Draft, list: K, row: Entries[K], editing: number | null): Draft {
  const rows = [...draft[list]] as Array<Entries[K]>;
  const at = editing ?? rows.length;
  rows[at] = row;
  const next = list === 'phones' || list === 'whatsapps'
    ? ((row as { primary?: boolean }).primary ? withPrimary(rows as Array<{ primary: boolean }>, at) : ensurePrimary(rows as Array<{ primary: boolean }>))
    : rows;
  return { ...draft, [list]: next } as Draft;
}
