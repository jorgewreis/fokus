import type { LawPersonDocumentType } from '@fokus/contracts';

/** Nomes dos documentos no formulário e na ficha da pessoa (REI-701). */
export const documentLabels: Record<LawPersonDocumentType, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  rg: 'RG',
  cnh: 'CNH',
  passport: 'Passaporte',
  oab: 'OAB',
  other: 'Outro',
};

export const digitsOf = (value: string): string => value.replace(/\D/g, '');

/** Dígitos verificadores do CPF, a mesma regra que a API confere. */
export function isCpfValid(value: string): boolean {
  const digits = digitsOf(value);
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (length: number) => {
    const sum = [...digits.slice(0, length)].reduce((total, digit, index) => total + Number(digit) * (length + 1 - index), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export function formatCpf(value: string): string {
  const digits = digitsOf(value).slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
}

/** Dígitos verificadores do CNPJ numérico, a mesma regra que a API confere. */
export function isCnpjValid(value: string): boolean {
  const digits = digitsOf(value);
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const check = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const rest = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(digits[12]) && check(13) === Number(digits[13]);
}

export function formatCnpj(value: string): string {
  const digits = digitsOf(value).slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3/$4')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, '$1.$2.$3/$4-$5');
}

/** CPF e CNPJ ganham máscara; os demais documentos ficam como digitados. */
export function formatDocumentNumber(type: LawPersonDocumentType, value: string): string {
  if (type === 'cpf') return formatCpf(value);
  if (type === 'cnpj') return formatCnpj(value);
  return value;
}

export function formatPostalCode(value: string): string {
  return digitsOf(value).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
}

/** (73) 99999-0000 para celular, (73) 3222-1111 para fixo; número estrangeiro (com +) fica como digitado. */
export function formatPhone(value: string): string {
  if (value.trim().startsWith('+')) return value;
  const digits = digitsOf(value);
  // Acima de 11 dígitos (DDI sem "+"), o número fica só com os dígitos, sem cortar nenhum.
  if (digits.length <= 2 || digits.length > 11) return digits;
  const area = `(${digits.slice(0, 2)}) `;
  const rest = digits.slice(2);
  if (rest.length <= 4) return `${area}${rest}`;
  const split = rest.length === 9 ? 5 : 4;
  return `${area}${rest.slice(0, split)}-${rest.slice(split)}`;
}

/** Número do telefone como a API guarda: só dígitos, com "+" inicial para número estrangeiro. */
export function phoneDigits(value: string): string {
  return `${value.trim().startsWith('+') ? '+' : ''}${digitsOf(value)}`;
}

/** AAAA-MM-DD → DD/MM/AAAA, sem passar por fuso horário. */
export function calendarDate(value: string): string {
  return value.split('-').reverse().join('/');
}

/** Idade em anos completos numa data de referência (AAAA-MM-DD). */
export function ageOn(birthDate: string, today: string): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  const [nowYear, nowMonth, nowDay] = today.split('-').map(Number) as [number, number, number];
  return nowYear - year - (nowMonth < month || (nowMonth === month && nowDay < day) ? 1 : 0);
}
