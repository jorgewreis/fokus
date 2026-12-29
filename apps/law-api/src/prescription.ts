import { createHash } from 'node:crypto';
import { LAW_PRESCRIPTION_FILTERS, lawPenaltyText, type LawAlertLimits, type LawChargeInput, type LawChargeSuspensionInput, type LawPrescription, type LawPrescriptionFilter,
  type LawPrescriptionMissing, type LawPrescriptionRisk, type LawProcessIdle, type LawProcessPrescription } from '@fokus/contracts';
import { applicableVersion, findProvision, type FindProvision } from './penal-catalog.js';
import { addCivilDays, civilDaysBetween } from './unit-time-zone.js';

/**
 * Controle da prescrição da pretensão punitiva por réu e crime (Jorge, 28/12/2026). Funções puras: recebem a imputação, as suspensões, o
 * nascimento do réu e o dia de hoje, e devolvem o último dia do prazo com a conta aberta, linha a linha.
 *
 * O sistema avisa e nunca declara o crime prescrito: `expired` quer dizer "prazo vencido pela conta, conferir". Falta de dado também não
 * vira resposta: vira `incomplete`, com o que falta. As regras estão nos arts. 109 a 119 do Código Penal, conferidos no Planalto em 28/12/2026.
 */

/** Lei nº 12.234/2010: prazo mínimo de três anos (antes, dois) e fim da prescrição retroativa entre o fato e o recebimento da denúncia. */
const LAW_12234 = '2010-05-06';
/** Lei nº 15.160/2025: sem redução pela idade na violência sexual contra a mulher. */
const LAW_15160 = '2025-07-04';
/** Lei nº 9.271/1996: antes dela, o art. 366 do CPP não suspendia a prescrição, e o fato anterior não é alcançado. */
const LAW_9271 = '1996-06-17';
/** Lei nº 12.650/2012: crime sexual contra criança ou adolescente conta dos 18 anos da vítima. Lei nº 14.344/2022: também o violento. */
const LAW_12650 = '2012-05-18';
const LAW_14344 = '2022-07-09';
/** Lei nº 13.964/2019: suspensão durante recursos inadmissíveis aos Tribunais Superiores. */
const LAW_13964 = '2020-01-23';
const YEAR = 360;

export type ChargeFacts = LawChargeInput;
export type Suspension = LawChargeSuspensionInput;
export type PrescriptionContext = {
  birthDate: string | null;
  /** Pessoa jurídica não tem idade: nada a reduzir nem a avisar. */
  legalPerson?: boolean;
  suspensions: readonly Suspension[]; today: string; limits: LawAlertLimits;
  idle?: Pick<LawProcessIdle, 'level' | 'days'> | null;
  /** Catálogo com as mudanças que a unidade confirmou. */
  find?: FindProvision;
};

const br = (day: string) => day.split('-').reverse().join('/');
const dayCount = (count: number) => `${count} ${count === 1 ? 'dia' : 'dias'}`;
const termText = (months: number) => {
  const [years, rest] = [Math.floor(months / 12), months % 12];
  return [years ? `${years} ${years === 1 ? 'ano' : 'anos'}` : '', rest ? `${rest} meses` : ''].filter(Boolean).join(' e ');
};

/** O mesmo dia, `months` meses depois. Se o mês não o tem, o dia seguinte (Código Civil, art. 132, § 3º): 29/02 mais um ano é 01/03. */
export function addCivilMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 + months, date));
  const wanted = (((month - 1 + months) % 12) + 12) % 12;
  // `Date` transborda para o mês seguinte: 31/02 vira 03/03. Vale o primeiro dia dele.
  if (target.getUTCMonth() !== wanted) target.setUTCDate(1);
  return target.toISOString().slice(0, 10);
}
/** O dia do começo inclui-se no cômputo (art. 10): oito anos contados de 05/08/2020 terminam em 04/08/2028. */
const lastDayOf = (from: string, months: number) => addCivilDays(addCivilMonths(from, months), -1);

/** Prazo do art. 109, em meses, pela pena em dias. */
export function termMonthsOf(days: number, factOn: string): { months: number; item: string } {
  if (days > 12 * YEAR) return { months: 240, item: 'I' };
  if (days > 8 * YEAR) return { months: 192, item: 'II' };
  if (days > 4 * YEAR) return { months: 144, item: 'III' };
  if (days > 2 * YEAR) return { months: 96, item: 'IV' };
  if (days >= YEAR) return { months: 48, item: 'V' };
  return { months: factOn < LAW_12234 ? 24 : 36, item: 'VI' };
}

const fraction = (value: string) => { const [top, bottom] = value.split('/').map(Number) as [number, number]; return top / bottom; };

type Penalty = { days: number | null; fixedMonths: number | null; steps: LawPrescription['steps']; warnings: string[] };
/** A pena máxima que rege a prescrição antes do trânsito em julgado para a acusação, com tentativa e causas de aumento e diminuição. */
export function abstractPenalty(charge: ChargeFacts, find: FindProvision = findProvision): Penalty {
  const provision = find(charge.provisionCode);
  const steps: LawPrescription['steps'] = []; const warnings: string[] = [];
  if (provision?.fixedTermYears) return { days: null, fixedMonths: provision.fixedTermYears * 12, steps: [{ label: 'Prazo próprio', value: `${provision.fixedTermYears} anos, fixado na própria lei` }], warnings };
  let days = charge.manualMaxDays;
  if (days !== null) steps.push({ label: 'Pena máxima informada', value: lawPenaltyText(days) });
  else if (provision && governingDate(charge)) {
    const applicable = applicableVersion(provision, governingDate(charge)!);
    if (applicable) {
      days = applicable.version.max;
      steps.push({ label: 'Pena máxima', value: `${lawPenaltyText(days)} (${provision.device}, ${applicable.version.by})` });
      if (applicable.retroactive) warnings.push('A redação posterior ao fato tem pena menor e foi aplicada por ser mais benéfica.');
    } else warnings.push(`O catálogo não tem a pena de ${provision.device} na data do fato: informe a pena máxima da época.`);
  }
  if (days === null) return { days, fixedMonths: null, steps, warnings };
  const base = days;
  // Aumento pelo máximo e diminuição pelo mínimo: a prescrição segue a maior pena possível. Na tentativa, a menor redução é de um terço.
  if (charge.increase) days *= 1 + fraction(charge.increase);
  if (charge.attempted) days *= 2 / 3;
  if (charge.decrease) days *= 1 - fraction(charge.decrease);
  days = Math.floor(days + 1e-6);
  if (days !== base) steps.push({ label: charge.attempted ? 'Com tentativa, aumento ou diminuição' : 'Com aumento ou diminuição', value: lawPenaltyText(days) });
  return { days, fixedMonths: null, steps, warnings };
}

/** Data que diz a lei aplicável: no crime permanente, a da cessação (Súmula 711 do STF). */
export const governingDate = (charge: Pick<ChargeFacts, 'factOn' | 'termOn' | 'termReason'>): string | null => (charge.termReason === 'permanent' && charge.termOn ? charge.termOn : charge.factOn);
/** Primeira decisão que condenou: a sentença ou, na absolvição reformada, o acórdão. */
const convictedOn = (charge: ChargeFacts) => (charge.sentenceKind === 'conviction' ? charge.sentenceOn : charge.appealDecisionOn);
const seventyOn = (birthDate: string) => addCivilMonths(birthDate, 70 * 12);
const ageExempt = (charge: ChargeFacts) => charge.sexualViolenceAgainstWoman && governingDate(charge)! >= LAW_15160;

/** Idade que reduz o prazo pela metade (art. 115), com o motivo. Nula quando não reduz ou quando não há nascimento. */
function ageReduction(charge: ChargeFacts, context: PrescriptionContext): string | null {
  if (!context.birthDate || ageExempt(charge)) return null;
  if (governingDate(charge)! < addCivilMonths(context.birthDate, 21 * 12)) return 'o réu tinha menos de 21 anos na data do fato';
  // Sem condenação, vale a idade de hoje: quem já tem 70 anos os terá na data dela.
  const convicted = convictedOn(charge);
  return (convicted ?? context.today) >= seventyOn(context.birthDate) ? `o réu ${convicted ? 'tinha 70 anos ou mais na data da condenação' : 'já completou 70 anos'}` : null;
}

/** Causa de suspensão criada depois do fato e mais grave para o réu não o alcança. */
const ignoredSuspension = (charge: ChargeFacts, item: Suspension): string | null => {
  const on = governingDate(charge)!;
  if (item.reason === 'absent_defendant' && on < LAW_9271) return `A suspensão do art. 366 do CPP não conta: o fato é anterior a ${br(LAW_9271)}, quando a Lei nº 9.271/1996 a criou.`;
  if (item.reason === 'appeals' && on < LAW_13964) return `A suspensão por recurso inadmissível não conta: o fato é anterior a ${br(LAW_13964)}, quando a Lei nº 13.964/2019 a criou.`;
  return null;
};

type Period = { start: string; end: string | null };
/** Suspensões que contam para o prazo, sem sobreposição. A do art. 366 termina, no máximo, ao fim do prazo do art. 109 (Súmula 415 do STJ). */
function effectiveSuspensions(charge: ChargeFacts, suspensions: readonly Suspension[], months: number): Period[] {
  const periods = suspensions.filter((item) => !ignoredSuspension(charge, item)).map((item): Period => {
    if (item.reason !== 'absent_defendant') return { start: item.startedOn, end: item.endedOn };
    const cap = addCivilMonths(item.startedOn, months);
    return { start: item.startedOn, end: item.endedOn && item.endedOn < cap ? item.endedOn : cap };
  }).sort((a, b) => a.start.localeCompare(b.start));
  return periods.reduce<Period[]>((merged, period) => {
    const last = merged.at(-1);
    if (last && (last.end === null || period.start <= last.end)) last.end = last.end === null || period.end === null ? null : (period.end > last.end ? period.end : last.end);
    else merged.push({ ...period });
    return merged;
  }, []);
}

/** Último dia do prazo iniciado em `from`. Só suspende o que começou antes de ele acabar. `open` é a suspensão sem fim que o interrompeu. */
function limitFrom(from: string, months: number, periods: readonly Period[]): { limit: string; suspended: number; open: Period | null } {
  let limit = lastDayOf(from, months); let suspended = 0;
  for (const period of periods) {
    if (period.end !== null && period.end <= from) continue;
    if (period.start > limit) break;
    if (period.end === null) return { limit, suspended, open: period };
    const days = civilDaysBetween(period.start > from ? period.start : from, period.end);
    suspended += days; limit = addCivilDays(limit, days);
  }
  return { limit, suspended, open: null };
}

type Mark = { on: string; label: string };
/** Marcos que recomeçam a contagem (art. 117), em ordem. A sentença só interrompe se condenar, e pela publicação. */
function interruptions(charge: ChargeFacts): Mark[] {
  return [
    { on: charge.receivedOn, label: 'recebimento da denúncia' }, { on: charge.pronouncedOn, label: 'pronúncia' }, { on: charge.pronouncementConfirmedOn, label: 'decisão que confirmou a pronúncia' },
    { on: charge.sentenceKind === 'conviction' ? charge.sentencePublishedOn : null, label: 'publicação da sentença condenatória' },
    { on: charge.appealDecisionOn, label: 'publicação do acórdão condenatório' },
  ].filter((mark): mark is Mark => mark.on !== null).sort((a, b) => a.on.localeCompare(b.on));
}

const RISKS: readonly LawPrescriptionRisk[] = ['low', 'medium', 'high'];
/**
 * Risco por regra aberta, e não por estatística: a unidade lê o motivo e discorda se quiser. Parte dos dias que faltam; a sentença prevista
 * para depois do prazo leva direto ao alto; instrução ainda no começo e processo parado sobem um degrau quando o prazo já está à vista.
 */
export function riskOf(charge: ChargeFacts, left: number, limitOn: string, context: PrescriptionContext): { risk: LawPrescriptionRisk; reasons: string[] } {
  const { limits } = context;
  const reasons: string[] = [`${left === 0 ? 'O prazo termina hoje' : left === 1 ? 'Falta 1 dia' : `Faltam ${left} dias`}`];
  let level = left <= limits.prescription_high ? 2 : left <= limits.prescription_medium ? 1 : 0;
  if (!charge.sentenceOn) {
    if (charge.expectedSentenceOn && charge.expectedSentenceOn > limitOn) { level = 2; reasons.push(`Sentença prevista para ${br(charge.expectedSentenceOn)}, depois do prazo`); }
    else if (charge.expectedSentenceOn && charge.expectedSentenceOn < context.today) reasons.push(`A data prevista para a sentença (${br(charge.expectedSentenceOn)}) já passou: atualize-a`);
    else if (charge.expectedSentenceOn && civilDaysBetween(charge.expectedSentenceOn, limitOn) <= limits.prescription_last) {
      level = Math.max(level, 1); reasons.push(`Sentença prevista para ${br(charge.expectedSentenceOn)}, com pouca folga`);
    }
    const inSight = left <= 2 * limits.prescription_medium;
    if (inSight && (charge.stage === 'citation' || charge.stage === 'defense')) { level += 1; reasons.push(charge.stage === 'citation' ? 'A citação ainda não terminou' : 'A instrução ainda não começou'); }
    if (inSight && (context.idle?.level === 'over' || context.idle?.level === 'official')) { level += 1; reasons.push(`Sem ato do juiz há ${dayCount(context.idle.days ?? 0)}`); }
  }
  return { risk: RISKS[Math.min(level, 2)]!, reasons };
}

const blank: LawPrescription = { state: 'closed', limitOn: null, risk: null, reasons: [], missing: [], warnings: [], suspendedOn: null, remainingDays: null, steps: [] };

export function prescriptionOf(charge: ChargeFacts, context: PrescriptionContext): LawPrescription {
  const { today } = context;
  if (charge.closeReason) return { ...blank, reasons: ['Imputação encerrada'] };
  if (charge.imprescriptible) return { ...blank, state: 'imprescriptible', reasons: ['Crime imprescritível (Constituição, art. 5º, XLII e XLIV)'] };

  if (charge.finalOn && charge.sentenceKind !== 'conviction' && !charge.appealDecisionOn) return { ...blank, reasons: ['Trânsito em julgado sem condenação'] };

  const penalty = abstractPenalty(charge, context.find);
  const { steps, warnings } = penalty;
  const law = governingDate(charge);
  // A data do fato é pedida mesmo quando a cessação (crime permanente) já dá a lei aplicável: sem ela a conta não começa.
  const missing: LawPrescriptionMissing[] = [...(charge.factOn && law ? [] : ['fact_date' as const]), ...(penalty.days === null && penalty.fixedMonths === null ? ['penalty' as const] : [])];
  if (!charge.factOn || !law || missing.length > 0) return { ...blank, state: 'incomplete', missing, warnings, steps };

  const reduction = ageReduction(charge, context);
  const half = (months: number) => (reduction ? months / 2 : months);
  const abstract = penalty.fixedMonths === null ? termMonthsOf(penalty.days!, law) : { months: penalty.fixedMonths, item: null };
  steps.push({ label: 'Prazo', value: `${termText(abstract.months)}${abstract.item ? ` (Código Penal, art. 109, ${abstract.item})` : ''}` });
  if (reduction) steps.push({ label: 'Redução pela idade', value: `${termText(half(abstract.months))}: ${reduction} (art. 115)` });
  if (!context.birthDate && !context.legalPerson) warnings.push('Sem a data de nascimento do réu, não se sabe se o prazo cai pela metade (art. 115). Cadastre-a para fechar a conta.');
  for (const item of context.suspensions) { const ignored = ignoredSuspension(charge, item); if (ignored) warnings.push(ignored); }

  // Pena aplicada: rege o prazo quando não cabe mais aumentá-la (art. 110, § 1º). Só multa aplicada: dois anos (art. 114, I).
  const settled = convictedOn(charge) !== null && Boolean(charge.finalForProsecutionOn ?? charge.finalOn);
  let applied: { months: number; text: string } | null = null;
  if (settled && penalty.fixedMonths === null) {
    if (charge.appliedDays !== null) { const term = termMonthsOf(charge.appliedDays, law); applied = { months: term.months, text: `pena aplicada de ${lawPenaltyText(charge.appliedDays)} (art. 110, § 1º, e art. 109, ${term.item})` }; }
    else if (charge.fineOnly) applied = { months: 24, text: 'só pena de multa (art. 114, I)' };
  }
  if (applied) steps.push({ label: 'Prazo pela pena aplicada', value: `${termText(half(applied.months))}: ${applied.text}` });
  if (charge.sentenceKind === 'conviction' && !charge.sentencePublishedOn) warnings.push('A sentença condenatória só interrompe o prazo na data da publicação: informe-a.');

  // A regra dos 18 anos da vítima não alcança fato anterior à lei que a criou.
  const lateStart = charge.termReason === 'victim_adult' && charge.factOn < LAW_12650;
  if (lateStart) warnings.push(`A contagem a partir dos 18 anos da vítima não vale para fato anterior a ${br(LAW_12650)} (Lei nº 12.650/2012): a conta segue da data do fato.`);
  else if (charge.termReason === 'victim_adult' && charge.factOn < LAW_14344) warnings.push(`Para fato anterior a ${br(LAW_14344)}, a contagem a partir dos 18 anos da vítima só vale em crime sexual (Leis nº 12.650/2012 e nº 14.344/2022): confira.`);
  const informed = charge.termOn !== null && !lateStart;
  const start = informed ? charge.termOn! : charge.factOn;
  const interrupted = interruptions(charge);
  // Ação proposta antes do termo inicial informado: o prazo só começa no primeiro marco.
  const marks: Mark[] = interrupted[0] && start > interrupted[0].on ? interrupted : [{ on: start, label: informed ? 'termo inicial informado' : 'data do fato' }, ...interrupted];
  const periods = effectiveSuspensions(charge, context.suspensions, half(abstract.months));
  // Intervalos já encerrados: o prazo pode ter vencido entre dois marcos, inclusive pela pena aplicada (prescrição retroativa).
  for (const [index, mark] of marks.entries()) {
    const next = marks[index + 1];
    if (!next) break;
    const beforeCharge = mark.on < (charge.receivedOn ?? '') || (index === 0 && !charge.receivedOn);
    const terms = [half(abstract.months), ...(applied && (!beforeCharge || law < LAW_12234) ? [half(applied.months)] : [])];
    const { limit, open } = limitFrom(mark.on, Math.min(...terms), periods);
    if (!open && limit < next.on) {
      // Sem o recebimento da denúncia, o intervalo longo mostra que falta um marco, e não que o prazo venceu.
      if (index === 0 && !charge.receivedOn) return { ...blank, state: 'incomplete', missing: ['received_date'], warnings, steps, reasons: [`O prazo teria terminado antes de ${next.label}: informe o recebimento da denúncia`] };
      const retroactive = terms.length > 1 && limitFrom(mark.on, terms[0]!, periods).limit >= next.on;
      steps.push({ label: 'Intervalo vencido', value: `de ${br(mark.on)} (${mark.label}) a ${br(next.on)} (${next.label}), com o prazo terminando em ${br(limit)}` });
      return { ...blank, state: 'expired', limitOn: limit, warnings, steps,
        reasons: [`O prazo teria vencido em ${br(limit)}, antes de ${next.label}${retroactive ? ', pela pena aplicada' : ''}: conferir`] };
    }
  }
  if (settled && !applied && penalty.fixedMonths === null) return { ...blank, state: 'incomplete', missing: ['applied_penalty'], warnings, steps, reasons: ['A sentença já é definitiva para a acusação, e o prazo passa a seguir a pena aplicada'] };
  const from = marks.at(-1)!;
  const months = applied ? half(applied.months) : half(abstract.months);
  const { limit, suspended, open } = limitFrom(from.on, months, periods);
  // O último trecho vai até o trânsito em julgado: prazo vencido antes dele não some com o encerramento.
  if (charge.finalOn && !open && limit < charge.finalOn) {
    steps.push({ label: 'Intervalo vencido', value: `de ${br(from.on)} (${from.label}) a ${br(charge.finalOn)} (trânsito em julgado), com o prazo terminando em ${br(limit)}` });
    return { ...blank, state: 'expired', limitOn: limit, warnings, steps, reasons: [`O prazo teria vencido em ${br(limit)}, antes do trânsito em julgado: conferir`] };
  }
  if (charge.finalOn) return { ...blank, warnings, steps, reasons: ['Trânsito em julgado: a pretensão punitiva terminou, e a prescrição da execução é controlada no juízo dela'] };

  steps.push({ label: 'Contagem desde', value: `${br(from.on)} (${from.label})` });
  if (suspended > 0) steps.push({ label: 'Tempo suspenso', value: dayCount(suspended) });
  if (open) {
    const since = open.start > from.on ? open.start : from.on;
    const remainingDays = civilDaysBetween(since, limit) + 1;
    steps.push({ label: 'Suspenso desde', value: `${br(open.start)}, com ${dayCount(remainingDays)} por correr` });
    return { ...blank, state: 'suspended', warnings, steps, suspendedOn: open.start, remainingDays, reasons: ['Prazo suspenso, sem data para voltar a correr'] };
  }
  steps.push({ label: 'Último dia do prazo', value: br(limit) });
  const left = civilDaysBetween(today, limit);
  if (left < 0) {
    // Sem o recebimento da denúncia, a conta desde o fato não mostra vencimento: mostra que falta um dado.
    if (!charge.receivedOn) return { ...blank, state: 'incomplete', missing: ['received_date'], warnings, steps, reasons: ['Pela data do fato, o prazo já teria terminado: informe o recebimento da denúncia'] };
    return { ...blank, state: 'expired', limitOn: limit, warnings, steps, remainingDays: left, reasons: [`O prazo terminou em ${br(limit)} pela conta: conferir`] };
  }
  if (!charge.receivedOn) warnings.push('Sem o recebimento da denúncia, a contagem segue da data do fato.');
  const paused = periods.find((period) => period.start <= today && period.end !== null && today < period.end);
  if (paused) return { ...blank, state: 'suspended', limitOn: limit, warnings, steps, suspendedOn: paused.start, remainingDays: left, reasons: [`Prazo suspenso, com retomada em ${br(paused.end!)}`] };
  // Quem faz 70 anos antes da condenação passa ao prazo pela metade de um dia para o outro: o prazo útil é o que resta até lá.
  const seventy = context.birthDate && !reduction && !ageExempt(charge) && convictedOn(charge) === null ? seventyOn(context.birthDate) : null;
  if (seventy && seventy <= limit) {
    const halved = limitFrom(from.on, months / 2, periods).limit;
    const useful = halved < seventy ? addCivilDays(seventy, -1) : halved;
    const note = `O réu faz 70 anos em ${br(seventy)}. Sem condenação até lá, o prazo cai pela metade e termina em ${br(halved)} (art. 115)`;
    if (charge.expectedSentenceOn && charge.expectedSentenceOn >= today && charge.expectedSentenceOn < seventy) warnings.push(`${note}. A sentença está prevista para antes.`);
    else {
      steps.push({ label: 'Aos 70 anos do réu', value: `prazo pela metade a partir de ${br(seventy)}, com fim em ${br(halved)}; data útil para a condenação: ${br(useful)}` });
      const usefulLeft = civilDaysBetween(today, useful);
      const { risk, reasons } = riskOf(charge, usefulLeft, useful, context);
      return { ...blank, state: 'running', limitOn: useful, warnings, steps, remainingDays: usefulLeft, risk, reasons: [...reasons, note] };
    }
  }
  return { ...blank, state: 'running', limitOn: limit, warnings, steps, remainingDays: left, ...riskOf(charge, left, limit, context) };
}

/** Impressão do que forma a conta. Enquanto for a mesma, a conferência humana continua valendo; o passar dos dias não a altera. */
export function prescriptionFingerprint(charge: ChargeFacts, result: LawPrescription): string {
  const steps = result.steps.map((step) => `${step.label}: ${step.value}`);
  return createHash('sha256').update(JSON.stringify([charge.provisionCode, charge.crime, charge.device, charge.factOn, charge.closeReason, charge.imprescriptible, result.limitOn, result.missing, steps])).digest('hex');
}

/** Pior situação primeiro. O que está incompleto vem antes do risco baixo, porque pode esconder um prazo curto. */
const SEVERITY: readonly LawPrescriptionFilter[] = ['expired', 'high', 'medium', 'incomplete', 'low', 'suspended'];
export const prescriptionGroup = (item: Pick<LawPrescription, 'state' | 'risk'>): LawPrescriptionFilter | null =>
  item.state === 'running' ? item.risk ?? 'low' : item.state === 'closed' || item.state === 'imprescriptible' ? null : item.state;

/** A imputação que representa o processo na lista: a de pior situação e, entre iguais, a de prazo mais próximo. */
export function worstPrescription(charges: ReadonlyArray<{ title: string; prescription: LawPrescription }>): LawProcessPrescription | null {
  const tracked = charges.flatMap(({ title, prescription }) => { const group = prescriptionGroup(prescription); return group ? [{ title, prescription, rank: SEVERITY.indexOf(group) }] : []; })
    .sort((a, b) => a.rank - b.rank || (a.prescription.limitOn ?? '9999').localeCompare(b.prescription.limitOn ?? '9999'));
  const [first] = tracked;
  if (!first) return null;
  const { state, limitOn, risk, suspendedOn } = first.prescription;
  return { state, limitOn, risk, suspendedOn, crime: first.title.slice(0, 160), charges: tracked.length };
}
export const comparePrescriptions = (a: LawProcessPrescription | null, b: LawProcessPrescription | null): number => {
  const key = (item: LawProcessPrescription | null) => { const group = item ? prescriptionGroup(item) : null; return `${group ? SEVERITY.indexOf(group) : 9}${item?.limitOn ?? '9999'}`; };
  return key(a).localeCompare(key(b));
};
export const countPrescriptions = (items: ReadonlyArray<LawProcessPrescription | null>): Record<LawPrescriptionFilter, number> =>
  Object.fromEntries(LAW_PRESCRIPTION_FILTERS.map((filter) => [filter, items.filter((item) => item && prescriptionGroup(item) === filter).length])) as Record<LawPrescriptionFilter, number>;
