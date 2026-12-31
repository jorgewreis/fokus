import type { LawChargeStage, LawControlListDetainee, LawCustodyType, LawDetaineeCharge, LawSentenceRegime } from '@fokus/contracts';
import { LAW_CHARGE_STAGE_LABELS, LAW_CUSTODY_TYPE_LABELS, LAW_SENTENCE_KIND_LABELS, LAW_SENTENCE_REGIME_LABELS, lawPenaltyText } from '@fokus/contracts';
import { daysBetween, formatCivilDay, type CivilDay } from '../../../lib/dates';

/** "Prisão preventiva" vira "Preventiva": a lista inteira é de prisão. */
export function custodyName(type: LawCustodyType): string {
  const name = type === 'sentence' ? 'condenação' : type === 'other' ? LAW_CUSTODY_TYPE_LABELS.other : LAW_CUSTODY_TYPE_LABELS[type].replace(/^Prisão (em )?/, '');
  return name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1);
}

/** Tempo de prisão contado do início da mais antiga em vigor. Nulo quando só há prisão por processo que o perfil não abre. */
export function detainedFor(since: CivilDay | null, today: CivilDay): string | null {
  if (!since) return null;
  const days = daysBetween(since, today);
  return days <= 0 ? 'preso desde hoje' : `preso há ${days.toLocaleString('pt-BR')} ${days === 1 ? 'dia' : 'dias'}`;
}

export type Fact = { label: string; lines: string[] };

/** Fase, sentença, pena e prescrição de um crime. O que não foi informado não aparece; sem sentença, a pena diz isso. */
export function chargeFacts(charge: LawDetaineeCharge, today: CivilDay): Fact[] {
  const phase = [
    charge.receivedOn && `Denúncia recebida em ${formatCivilDay(charge.receivedOn)}`,
    !charge.sentenceOn && charge.stage && LAW_CHARGE_STAGE_LABELS[charge.stage as LawChargeStage],
    !charge.sentenceOn && charge.expectedSentenceOn && `Sentença prevista para ${formatCivilDay(charge.expectedSentenceOn)}`,
  ].filter((line): line is string => Boolean(line));
  const penalty = charge.fineOnly ? 'Só multa' : charge.appliedDays !== null ? lawPenaltyText(charge.appliedDays) : null;
  const regime = charge.regime ? `regime ${LAW_SENTENCE_REGIME_LABELS[charge.regime as LawSentenceRegime].toLocaleLowerCase('pt-BR')}` : null;
  return [
    ...(phase.length ? [{ label: 'Fase', lines: phase }] : []),
    ...(charge.sentenceOn ? [{ label: 'Sentença', lines: [`${charge.sentenceKind ? `${LAW_SENTENCE_KIND_LABELS[charge.sentenceKind]}, de ` : ''}${formatCivilDay(charge.sentenceOn)}`] }] : []),
    { label: 'Pena', lines: [[penalty, regime].filter(Boolean).join(', ') || (charge.sentenceOn ? 'Não informada' : 'Sem sentença')] },
    // O Law calcula o limite e pede conferência; nunca declara a prescrição.
    ...(charge.prescriptionOn ? [{ label: 'Prescrição', lines: [charge.prescriptionOn < today ? `limite passou em ${formatCivilDay(charge.prescriptionOn)}, conferir` : `limite em ${formatCivilDay(charge.prescriptionOn)}`] }] : []),
  ];
}

/** Os processos em que há prisão vêm no corpo do cartão; os demais, numa linha só. */
export const splitProcesses = ({ processes }: LawControlListDetainee) => ({ held: processes.filter((item) => item.situation === 'detained'), free: processes.filter((item) => item.situation !== 'detained') });
