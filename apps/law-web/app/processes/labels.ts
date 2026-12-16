import type { LawPersonListItem, LawProcessDefendant } from '@fokus/contracts';
import { documentLabels } from '../pessoas/person-format';
import { formatCourtDate } from '../../lib/dates';

/** Níveis de sigilo padrão do CNJ (0 a 5), na ordem do seletor aprovado no protótipo da REI-657. */
export const secrecyLevels = [
  { level: 0, label: 'Público' },
  { level: 1, label: 'Segredo de justiça' },
  { level: 2, label: 'Sigilo mínimo' },
  { level: 3, label: 'Sigilo médio' },
  { level: 4, label: 'Sigilo intenso' },
  { level: 5, label: 'Sigilo absoluto' },
] as const;

export const secrecyLabel = (level: number): string => secrecyLevels[Number(level)]?.label ?? 'Desconhecido';

/** Só 0–5. Evita Number("") === 0, que forçaria Público se o select viesse vazio. */
export const parseSecrecyLevel = (raw: string): number | null => (/^[0-5]$/.test(raw) ? Number(raw) : null);

/**
 * Aviso alinhado a `409 court_consultation_restricted` (API: sigilo > 0).
 * Grau 1 (segredo de justiça) também não consulta DataJud/DJEN — REI-669.
 */
export const COURT_CONSULTATION_RESTRICTED_NOTE =
  'Processo com sigilo grau 1 ou superior: a consulta ao DataJud e ao DJEN não é enviada.';

/** Só os quatro últimos dígitos chegam do servidor; o restante aparece mascarado. */
export const maskedCpf = (defendant: Pick<LawProcessDefendant, 'cpfLast4'>): string => {
  if (!defendant.cpfLast4) return 'Sem CPF';
  return `***.***.*${defendant.cpfLast4.slice(0, 2)}-${defendant.cpfLast4.slice(2)}`;
};

/** Exibição do identificador do réu: CPF mascarado ou identificação alternativa (REI-666). */
export const defendantIdentityLabel = (defendant: Pick<LawProcessDefendant, 'cpfLast4' | 'alternativeId'>): string => {
  if (defendant.cpfLast4) return maskedCpf(defendant);
  return `Sem CPF · ${defendant.alternativeId?.trim() || 'identificação provisória'}`;
};

export const formatCpfInput = (value: string): string => {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
};

export const shortDate = (iso: string): string => formatCourtDate(iso);
export const sourceNames = { datajud: 'DataJud', djen: 'DJEN' } as const;

/** Data sem hora (AAAA-MM-DD) em dd/mm/aaaa, sem passar por fuso. */
export const plainDate = (value: string): string => value.split('-').reverse().join('/');

/**
 * Linha do resultado da busca em Vincular pessoa: natureza, documento já mascarado pelo servidor, cidade e nascimento.
 * É o que distingue dois homônimos; o número completo nunca chega ao navegador (REI-771).
 */
export function searchResultLine(entry: LawPersonListItem): string {
  const parts = [entry.nature === 'legal' ? 'Pessoa jurídica' : 'Pessoa física',
    entry.document ? `${documentLabels[entry.document.type]} ${entry.document.masked}` : 'Sem documento'];
  // Órgão subordinado: o caminho dos órgãos acima o distingue de outro de mesmo nome (REI-799).
  if (entry.parentPath) parts.push(entry.parentPath);
  if (entry.city) parts.push(entry.city);
  if (entry.birthDate && entry.nature !== 'legal') parts.push(`nascida em ${entry.birthDate.split('-').reverse().join('/')}`);
  return parts.join(' · ');
}
