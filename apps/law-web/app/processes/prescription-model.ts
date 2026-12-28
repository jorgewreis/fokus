import { LAW_CHARGE_FIELDS, LAW_HEINOUSNESS_LABELS, LAW_PRESCRIPTION_RISK_LABELS, LAW_SENTENCE_KIND_LABELS, LAW_SENTENCE_REGIME_LABELS, lawPenaltyText, type LawCharge, type LawChargeInput, type LawPenalProvision, type LawPrescription, type LawPrescriptionFilter,
  type LawPrescriptionMissing, type LawProcessPrescription } from '@fokus/contracts';
import { formatCivilDay } from '../../lib/dates';
import type { DoubleTagTone } from './double-tag';

/** Prescrição na tela (28/12/2026): regras sem React, para os testes. O texto nunca diz que o crime prescreveu: diz que o prazo da conta venceu. */

export const PRESCRIPTION_FILTER_LABELS: Record<LawPrescriptionFilter, string> = {
  expired: 'Prazo vencido, conferir', high: 'Risco alto', medium: 'Risco médio', low: 'Risco baixo', suspended: 'Prazo suspenso', incomplete: 'Falta dado',
};
export const MISSING_LABELS: Record<LawPrescriptionMissing, string> = { fact_date: 'a data do fato', penalty: 'a pena máxima', received_date: 'a data do recebimento da denúncia', applied_penalty: 'a pena aplicada ou a indicação de que houve só multa' };

type Tagged = Pick<LawProcessPrescription, 'state' | 'limitOn' | 'risk' | 'suspendedOn'>;
/** `lead` abre a frase onde não há título de coluna; `date` é o fato e `mark`, a leitura dele. Nula quando nada é acompanhado. */
export function prescriptionTag(item: Tagged | null | undefined): { tone: DoubleTagTone; lead: string; date: string; mark: string } | null {
  if (!item) return null;
  const limit = item.limitOn ? formatCivilDay(item.limitOn) : '';
  switch (item.state) {
    case 'expired': return { tone: 'critical', lead: 'Prescrição:', date: `venceu em ${limit}`, mark: 'conferir' };
    case 'running': return { tone: item.risk === 'high' ? 'late' : item.risk === 'medium' ? 'warn' : 'calm', lead: 'Prescrição em', date: limit, mark: LAW_PRESCRIPTION_RISK_LABELS[item.risk ?? 'low'].toLowerCase() };
    case 'suspended': return { tone: 'calm', lead: 'Prescrição', date: 'suspensa', mark: item.suspendedOn ? `desde ${formatCivilDay(item.suspendedOn)}` : 'sem data' };
    case 'incomplete': return { tone: 'warn', lead: 'Prescrição', date: 'sem conta', mark: 'falta dado' };
    default: return null;
  }
}

export const chargeCount = (count: number): string => (count === 1 ? '1 imputação acompanhada' : `${count} imputações acompanhadas`);
export const prescriptionTip = (item: LawProcessPrescription): string => `${item.crime}. ${item.charges === 1 ? chargeCount(1) : `Pior situação entre ${chargeCount(item.charges)}`}.`;

/** O que está fora do controle também aparece dito, sem etiqueta. */
export function quietText(item: LawPrescription): string | null {
  return item.state === 'closed' ? 'Fora do controle' : item.state === 'imprescriptible' ? 'Imprescritível' : null;
}
export const missingText = (missing: readonly LawPrescriptionMissing[]): string => {
  const names = missing.map((code) => MISSING_LABELS[code]);
  return names.length === 0 ? '' : `Para calcular, falta ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`}.`;
};

export const emptyCharge = (): LawChargeInput => ({
  provisionCode: null, crime: null, device: null, manualMaxDays: null, factOn: null, termOn: null, termReason: null, attempted: false, increase: null, decrease: null, heinous: null,
  sexualViolenceAgainstWoman: false, imprescriptible: false, receivedOn: null, pronouncedOn: null, pronouncementConfirmedOn: null, stage: null, expectedSentenceOn: null, sentenceKind: null,
  sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, appliedDays: null, regime: null, fineOnly: false, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
});
/** Só os campos que a API recebe, sem o que ela calculou. */
export const inputOf = (charge: LawCharge): LawChargeInput => Object.fromEntries(LAW_CHARGE_FIELDS.map((field) => [field, charge[field]])) as unknown as LawChargeInput;

/** Houve condenação, na sentença ou no acórdão que reformou a absolvição. */
export const isConvicted = (charge: Pick<LawChargeInput, 'sentenceKind' | 'appealDecisionOn'>): boolean => charge.sentenceKind === 'conviction' || (charge.sentenceKind !== null && charge.appealDecisionOn !== null);

/** O que só existe na condenação, ou depois de escolhido o tipo da sentença, sai quando ele muda; senão a API recusaria um campo escondido. */
export function coherent(charge: LawChargeInput): LawChargeInput {
  const next = { ...charge };
  if (next.sentenceKind === null) { next.sentenceOn = null; next.sentencePublishedOn = null; next.appealDecisionOn = null; next.finalOn = null; }
  if (!isConvicted(next)) { next.fineOnly = false; next.appliedDays = null; next.regime = null; next.fineDays = null; next.finalForProsecutionOn = null; }
  if (next.fineOnly) { next.appliedDays = null; next.regime = null; }
  if (next.fineDays === null || next.fineNumerator === null || next.fineDenominator === null) { next.fineNumerator = null; next.fineDenominator = null; }
  // Motivo sem data não é descartado: a tela a exige. Data sem motivo é sobra de um motivo retirado.
  if (next.termReason === null) next.termOn = null;
  return next;
}

/** Pena em vigor na data do fato ou, sem ela, a atual. */
export function penaltyLine(provision: LawPenalProvision, factOn: string | null): string {
  if (provision.fixedTermYears) return `Prescreve em ${provision.fixedTermYears} anos, prazo fixado na própria lei.`;
  const version = factOn ? provision.versions.filter((item) => item.from <= factOn).at(-1) : provision.versions.at(-1);
  if (!version) return 'O catálogo não tem a pena da data do fato. Informe a pena máxima da época em Ajustes da pena e do prazo.';
  return `Pena de ${lawPenaltyText(version.minDays)} a ${lawPenaltyText(version.maxDays)} (${version.by}${factOn ? ', na data do fato' : ', em vigor'}).`;
}

export const money = (cents: number): string => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** A multa em uma linha, ou o que falta para calculá-la. */
export function fineLine(charge: Pick<LawCharge, 'fineDays' | 'fineNumerator' | 'fineDenominator' | 'fine'>): string | null {
  const { fine, fineDays } = charge;
  if (!fine || !fineDays) return null;
  const days = `${fineDays} ${fineDays === 1 ? 'dia-multa' : 'dias-multa'}`;
  if (fine.amountCents === null) {
    const needs = { fact_date: 'a data do fato', fraction: 'a fração do salário mínimo', wage: 'o salário mínimo da época, que não está na tabela' } as const;
    return `${days}. Para o valor, falta ${fine.missing.map((code) => needs[code]).join(' e ')}.`;
  }
  const { fineNumerator: top, fineDenominator: bottom } = charge;
  return `${days} de ${bottom === 1 ? `${top} ${top === 1 ? 'salário mínimo' : 'salários mínimos'}` : `${top}/${bottom} do salário mínimo`} de ${money(fine.wageCents!)}: ${money(fine.amountCents)}, sem correção monetária.`;
}

export type GuideLine = { label: string; value: string | null };
/**
 * O que a Guia pede, na ordem em que o servidor costuma lançar. Valor nulo é dado que falta, e a tela o diz. Sem prisão a pena é só de multa,
 * e então regime e pena de prisão não se aplicam, em vez de faltarem.
 */
export function guideLines(cnj: string, fullName: string, charge: LawCharge): GuideLine[] {
  const day = (value: string | null) => (value ? formatCivilDay(value) : null);
  const { fineDays, fineNumerator: top, fineDenominator: bottom, fine } = charge;
  const heinous = charge.heinous ?? charge.heinousSuggested;
  const fraction = top && bottom ? (bottom === 1 ? `${top} ${top === 1 ? 'salário mínimo' : 'salários mínimos'}` : `${top}/${bottom} do salário mínimo`) : null;
  return [
    { label: 'Processo', value: cnj }, { label: 'Réu', value: fullName }, { label: 'Crime', value: [charge.title, charge.reference].filter(Boolean).join(', ') || null },
    { label: 'Data do fato', value: day(charge.factOn) }, { label: 'Hediondo', value: heinous === 'none' ? 'Não' : LAW_HEINOUSNESS_LABELS[heinous] },
    { label: 'Recebimento da denúncia', value: day(charge.receivedOn) },
    { label: 'Sentença', value: charge.sentenceKind && charge.sentenceOn ? `${LAW_SENTENCE_KIND_LABELS[charge.sentenceKind]}, de ${day(charge.sentenceOn)}` : null },
    { label: 'Publicação da sentença', value: day(charge.sentencePublishedOn) },
    ...(charge.appealDecisionOn ? [{ label: 'Acórdão', value: day(charge.appealDecisionOn) }] : []),
    { label: 'Pena aplicada', value: charge.fineOnly ? 'Só multa' : charge.appliedDays !== null ? lawPenaltyText(charge.appliedDays) : null },
    ...(charge.fineOnly ? [] : [{ label: 'Regime inicial', value: charge.regime ? LAW_SENTENCE_REGIME_LABELS[charge.regime] : null }]),
    { label: 'Dias-multa', value: fineDays ? String(fineDays) : charge.fineOnly ? null : 'Sem multa informada' },
    ...(fineDays ? [{ label: 'Valor do dia-multa', value: fraction && fine?.wageCents ? `${fraction} de ${money(fine.wageCents)}` : fraction },
      { label: 'Valor da multa', value: fine?.amountCents != null ? `${money(fine.amountCents)}, sem correção monetária` : null }] : []),
    { label: 'Trânsito para a acusação', value: day(charge.finalForProsecutionOn) }, { label: 'Trânsito em julgado', value: day(charge.finalOn) },
  ];
}

const FIELD_NAMES: Partial<Record<keyof LawChargeInput, string>> = {
  provisionCode: 'o crime', crime: 'o nome do crime', device: 'o dispositivo legal', factOn: 'a data do fato', termOn: 'o termo inicial', termReason: 'o motivo do termo inicial', receivedOn: 'o recebimento da denúncia',
  pronouncedOn: 'a pronúncia', pronouncementConfirmedOn: 'a confirmação da pronúncia', expectedSentenceOn: 'a previsão da sentença', sentenceKind: 'o tipo da sentença', sentenceOn: 'a data da sentença',
  sentencePublishedOn: 'a publicação da sentença', appealDecisionOn: 'o acórdão', fineOnly: 'a indicação de só multa', appliedDays: 'a pena aplicada', regime: 'o regime', fineDays: 'os dias-multa', fineNumerator: 'a fração do dia-multa, entre 1/30 e 5 salários mínimos',
  finalForProsecutionOn: 'o trânsito para a acusação', finalOn: 'o trânsito em julgado',
};
export function chargeProblem(fields: readonly string[]): string {
  const names = fields.map((field) => FIELD_NAMES[field as keyof LawChargeInput] ?? 'um dos campos');
  return `Confira ${names.join(', ')}. As datas não podem ser futuras, salvo a previsão da sentença, e seguem a ordem do processo.`;
}
