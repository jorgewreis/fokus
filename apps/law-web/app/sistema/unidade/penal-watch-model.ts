import { lawPenaltyText, type LawPenalChange, type LawPenalChangeProvision, type LawPenalDecision } from '@fokus/contracts';

/** Mudanças na lei penal (28/12/2026): regras da tela, sem React, para os testes. */
export type VersionDraft = { code: string; name: string; device: string; include: boolean; minDays: number | null; maxDays: number | null };

const changed = (item: LawPenalChangeProvision) => item.minDays !== item.currentMinDays || item.maxDays !== item.currentMaxDays;
/** Vem marcado só o que o sistema leu no texto novo e difere do atual; o resto, a pessoa marca se for o caso. */
export const draftOf = (change: LawPenalChange): VersionDraft[] => change.provisions.map((item) => ({ code: item.code, name: item.name, device: item.device, include: item.read && changed(item), minDays: item.minDays, maxDays: item.maxDays }));

export const rangeText = (min: number | null, max: number | null): string => (max === null ? 'sem pena no catálogo' : `${min ? `${lawPenaltyText(min)} a ` : 'até '}${lawPenaltyText(max)}`);

/** A lei que mudou, quando o texto novo a cita: "(Redação dada pela Lei nº 15.397, de 2026)". Vale a última nota. */
export function lawCitedIn(text: string | null, before: string | null): string {
  const cited = [...(text ?? '').matchAll(/\((?:Reda[çc][ãa]o dada|Inclu[íi]d[oa])[^)]*?(Lei(?: Complementar)?|Medida Provis[óo]ria)\s+n?[º°o.]*\s*([\d.]+),? de (?:\d+[^)]*?)?(\d{4})\)/gi)].map((match) => `${match[1]} nº ${match[2]!.replace(/\.$/, '')}/${match[3]}`);
  const known = before ?? '';
  return [...cited].reverse().find((item) => !known.includes(item.split(' nº ')[1]!.split('/')[0]!)) ?? cited.at(-1) ?? '';
}

/** O pedido à API ou o que falta, em português. */
export function decisionOf(drafts: readonly VersionDraft[], effectiveOn: string, by: string): { body: LawPenalDecision } | { problem: string } {
  const chosen = drafts.filter((item) => item.include);
  if (chosen.length === 0) return { problem: 'Marque ao menos um dispositivo com a pena nova ou use "Não altera a pena".' };
  if (!effectiveOn || !by.trim()) return { problem: 'Informe a lei que mudou o artigo e a data em que ela entrou em vigor.' };
  const wrong = chosen.find((item) => !item.name.trim() || item.maxDays === null || (item.minDays ?? 0) > item.maxDays);
  if (wrong) return { problem: `Confira ${wrong.device}: ${wrong.name.trim() ? 'a pena máxima é obrigatória e não pode ser menor que a mínima' : 'dê um nome ao crime'}.` };
  return { body: { decision: 'applied', effectiveOn, by: by.trim(), versions: chosen.map((item) => ({ code: item.code, name: item.name.trim(), minDays: item.minDays ?? 0, maxDays: item.maxDays! })) } };
}
