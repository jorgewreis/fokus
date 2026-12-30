import { lawCnpjText, type LawPersonDocumentType } from '@fokus/contracts';

/**
 * Documento de uma pessoa para exibição em listas e buscas (REI-771): só o final do número, nunca o número inteiro.
 * O CPF segue o padrão das telas de processo (`***.***.*47-25`); o CNPJ mantém o desenho com os quatro últimos dígitos.
 */
export function maskDocument(type: LawPersonDocumentType, number: string): string {
  const digits = number.replace(/\D/g, '');
  if (type === 'cpf' && digits.length === 11) return `***.***.*${digits.slice(7, 9)}-${digits.slice(9)}`;
  const cnpj = lawCnpjText(number);
  if (type === 'cnpj' && cnpj.length === 14) return `**.***.***/**${cnpj.slice(10, 12)}-${cnpj.slice(12)}`;
  const compact = number.replace(/[^0-9A-Za-z]/g, '');
  return compact.length > 4 ? `***${compact.slice(-2)}` : '***';
}

const PRIORITY: Partial<Record<LawPersonDocumentType, number>> = { cpf: 0, cnpj: 1 };

/** O documento que identifica a pessoa na busca: CPF, depois CNPJ, depois o primeiro dos demais (já na ordem do cadastro). */
export function pickMainDocument<T extends { type: LawPersonDocumentType }>(documents: readonly T[]): T | null {
  let best: T | null = null;
  for (const document of documents) {
    if (best === null || (PRIORITY[document.type] ?? 9) < (PRIORITY[best.type] ?? 9)) best = document;
  }
  return best;
}
