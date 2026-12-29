import type { LawChargeInput, LawChargeSuspensionInput } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_LIMITS } from '../src/alert-limits.js';
import { fineOf, MINIMUM_WAGES } from '../src/minimum-wage.js';
import { applicableVersion, findProvision, heinousnessOn, PENAL_CATALOG, searchProvisions, years } from '../src/penal-catalog.js';
import { abstractPenalty, addCivilMonths, comparePrescriptions, countPrescriptions, prescriptionFingerprint, prescriptionOf, termMonthsOf, worstPrescription, type PrescriptionContext } from '../src/prescription.js';

const empty: LawChargeInput = {
  provisionCode: null, crime: null, device: null, manualMaxDays: null, factOn: null, termOn: null, termReason: null, attempted: false, increase: null, decrease: null, heinous: null,
  sexualViolenceAgainstWoman: false, imprescriptible: false, receivedOn: null, pronouncedOn: null, pronouncementConfirmedOn: null, stage: null, expectedSentenceOn: null, sentenceKind: null,
  sentenceOn: null, sentencePublishedOn: null, appealDecisionOn: null, appliedDays: null, regime: null, fineOnly: false, fineDays: null, fineNumerator: null, fineDenominator: null, finalForProsecutionOn: null, finalOn: null, closeReason: null,
};
const theft: LawChargeInput = { ...empty, provisionCode: 'cp-155', factOn: '2020-03-10', receivedOn: '2020-08-05' };
const adult = '1985-01-01';
const context = (more: Partial<PrescriptionContext> = {}): PrescriptionContext => ({ birthDate: adult, suspensions: [], today: '2026-12-28', limits: { ...DEFAULT_ALERT_LIMITS }, ...more });
const run = (charge: Partial<LawChargeInput>, more: Partial<PrescriptionContext> = {}) => prescriptionOf({ ...theft, ...charge }, context(more));
const suspension = (startedOn: string, endedOn: string | null, reason: LawChargeSuspensionInput['reason'] = 'conditional_suspension') => ({ startedOn, endedOn, reason });

describe('catálogo de crimes', () => {
  it('não repete código, ordena as redações e nunca tem mínimo acima do máximo', () => {
    expect(new Set(PENAL_CATALOG.map((item) => item.code)).size).toBe(PENAL_CATALOG.length);
    for (const item of PENAL_CATALOG) {
      expect(item.versions.map((version) => version.from), item.code).toEqual(item.versions.map((version) => version.from).sort());
      for (const version of item.versions) { expect(version.min, item.code).toBeLessThanOrEqual(version.max); expect(item.fixedTermYears ?? version.max, item.code).toBeGreaterThan(0); }
    }
  });

  it.each([['roubo', 'cp-157'], ['157', 'cp-157'], ['trafico', 'drogas-33'], ['11.343 33', 'drogas-33'], ['11343 33 § 4º', 'drogas-33-p-4'], ['lei maria da penha', 'mpenha-24-a'], ['latroc', 'cp-157-p-3-ii']])('acha %s', (query, code) => {
    expect(searchProvisions(query).map((item) => item.code)).toContain(code);
  });
  it('número casa inteiro, e busca vazia não devolve o catálogo todo', () => {
    expect(searchProvisions('15').some((item) => item.device.includes('155'))).toBe(false);
    expect(searchProvisions('  ')).toEqual([]); expect(searchProvisions('art.')).toEqual([]);
  });

  it('usa a pena da data do fato, e a posterior só quando é mais benéfica', () => {
    const plain = findProvision('cp-155')!;
    expect(applicableVersion(plain, '2026-05-03')?.version.max).toBe(years(4));
    expect(applicableVersion(plain, '2026-05-04')?.version.max).toBe(years(6));
    expect(applicableVersion(findProvision('cp-288-associacao-armada')!, '2012-01-01')).toMatchObject({ retroactive: true, version: { max: years(4.5) } });
    expect(applicableVersion(findProvision('cp-121-a')!, '2024-10-09')).toBeNull();
  });
  it('sugere hediondo só a partir da lei que o incluiu', () => {
    const armed = findProvision('cp-157-p-2-a')!;
    expect(heinousnessOn(armed, '2020-01-22')).toBe('none'); expect(heinousnessOn(armed, '2020-01-23')).toBe('heinous');
    expect(heinousnessOn(findProvision('drogas-33')!, '2015-01-01')).toBe('equivalent');
  });
});

describe('prazo do art. 109', () => {
  it.each([[years(12) + 1, 240], [years(12), 192], [years(8) + 1, 192], [years(8), 144], [years(4) + 1, 144], [years(4), 96], [years(2) + 1, 96], [years(2), 48], [years(1), 48], [years(1) - 1, 36]])('%i dias de pena: %i meses', (days, months) => {
    expect(termMonthsOf(days, '2020-01-01').months).toBe(months);
  });
  it('menos de um ano: dois anos para o fato anterior a 06/05/2010', () => {
    expect(termMonthsOf(100, '2010-05-05').months).toBe(24); expect(termMonthsOf(100, '2010-05-06').months).toBe(36);
  });
  it('dia que não existe no mês final passa ao seguinte, e o prazo não perde um dia', () => {
    expect(addCivilMonths('2024-02-29', 12)).toBe('2025-03-01'); expect(addCivilMonths('2025-03-31', 18)).toBe('2026-10-01'); expect(addCivilMonths('2023-12-15', 1)).toBe('2024-01-15');
    const threat = { provisionCode: 'cp-147', factOn: '2024-01-10' };
    expect(run({ ...threat, receivedOn: '2024-02-29' }).limitOn).toBe('2027-02-28'); expect(run({ ...threat, receivedOn: '2024-02-28' }).limitOn).toBe('2027-02-27');
  });
  it('aumento, tentativa e diminuição seguem a maior pena possível', () => {
    expect(abstractPenalty({ ...theft, attempted: true }).days).toBe(960);
    expect(abstractPenalty({ ...theft, increase: '1/3', decrease: '1/6' }).days).toBe(1600);
    expect(abstractPenalty({ ...theft, manualMaxDays: 720 }).days).toBe(720);
  });
});

describe('contagem', () => {
  it('denúncia de 05/08/2020 com pena de 4 anos: 04/08/2028', () => {
    expect(run({})).toMatchObject({ state: 'running', limitOn: '2028-08-04', risk: 'low', remainingDays: 585, missing: [] });
  });
  it('menor de 21 anos no fato: metade; no dia em que faz 21, não', () => {
    expect(run({}, { birthDate: '1999-03-11', today: '2024-01-01' }).limitOn).toBe('2024-08-04');
    expect(run({}, { birthDate: '1999-03-10' }).limitOn).toBe('2028-08-04');
  });
  it('setenta anos: conta a data da sentença ou, sem ela, hoje', () => {
    expect(run({}, { birthDate: '1956-12-28' }).limitOn).toBe('2024-08-04');
    const convicted = { sentenceKind: 'conviction', sentenceOn: '2026-12-01', sentencePublishedOn: '2026-12-02' } as const;
    expect(run(convicted, { birthDate: '1956-12-20' }).limitOn).toBe('2034-12-01'); expect(run(convicted, { birthDate: '1956-12-01' }).state).toBe('expired');
    // Absolvido, ainda pode ser condenado em recurso depois dos 70: vale a idade de hoje ou, reformada a sentença, a da data do acórdão.
    const acquitted = { sentenceKind: 'acquittal', sentenceOn: '2024-07-01' } as const;
    expect(run(acquitted, { birthDate: '1954-08-01', today: '2024-07-15' }).limitOn).toBe('2024-08-04');
    expect(run({ ...acquitted, appealDecisionOn: '2024-07-20' }, { birthDate: '1954-08-01', today: '2026-01-01' }).limitOn).toBe('2032-07-19');
  });
  it('quem fará 70 anos antes do fim do prazo aparece com a data útil, e não de surpresa', () => {
    const old = { birthDate: '1957-01-10' };
    const result = run({}, old);
    expect(result).toMatchObject({ state: 'running', limitOn: '2027-01-09', risk: 'high', remainingDays: 12 }); expect(result.reasons.join(' ')).toContain('70 anos em 10/01/2027');
    expect(run({}, { ...old, today: '2027-01-10' })).toMatchObject({ state: 'expired', limitOn: '2024-08-04' });
    expect(run({ expectedSentenceOn: '2027-01-05' }, old)).toMatchObject({ limitOn: '2028-08-04', risk: 'low' });
    expect(run({ receivedOn: '2025-08-05' }, { birthDate: '1958-01-10' }).limitOn).toBe('2029-08-04');
  });
  it('violência sexual contra a mulher a partir de 04/07/2025: sem redução', () => {
    const rape = { provisionCode: 'cp-213', receivedOn: '2025-09-01', sexualViolenceAgainstWoman: true };
    expect(run({ ...rape, factOn: '2025-07-04' }, { birthDate: '2006-01-01' }).limitOn).toBe('2041-08-31');
    expect(run({ ...rape, factOn: '2025-07-03' }, { birthDate: '2006-01-01' }).limitOn).toBe('2033-08-31');
  });
  it('sem nascimento, calcula e avisa que o prazo pode ser menor', () => {
    const result = run({}, { birthDate: null });
    expect(result.limitOn).toBe('2028-08-04'); expect(result.warnings.join(' ')).toContain('data de nascimento');
  });
  it('a sentença condenatória interrompe pela publicação; a absolutória, não', () => {
    expect(run({ sentenceKind: 'conviction', sentenceOn: '2024-01-10', sentencePublishedOn: '2024-01-15' }).limitOn).toBe('2032-01-14');
    expect(run({ sentenceKind: 'acquittal', sentenceOn: '2024-01-10', sentencePublishedOn: '2024-01-15' }).limitOn).toBe('2028-08-04');
    expect(run({ sentenceKind: 'conviction', sentenceOn: '2024-01-10' }).warnings.join(' ')).toContain('publicação');
  });
  it('trânsito para a acusação: rege a pena aplicada, inclusive para trás', () => {
    const sentenced = { sentenceKind: 'conviction', sentenceOn: '2024-01-10', sentencePublishedOn: '2024-01-15', finalForProsecutionOn: '2024-02-01' } as const;
    expect(run({ ...sentenced, appliedDays: years(1) }, { today: '2025-01-01' }).limitOn).toBe('2028-01-14');
    const retroactive = run({ ...sentenced, appliedDays: 200 }, { today: '2025-01-01' });
    expect(retroactive).toMatchObject({ state: 'expired', limitOn: '2023-08-04' }); expect(retroactive.reasons[0]).toContain('pela pena aplicada');
    expect(run({ ...sentenced, finalForProsecutionOn: null, appliedDays: 200 }, { today: '2025-01-01' }).state).toBe('running');
  });
  it('a retroativa entre o fato e a denúncia só alcança fato anterior a 06/05/2010', () => {
    const late = { receivedOn: '2015-05-01', sentenceKind: 'conviction', sentenceOn: '2016-01-10', sentencePublishedOn: '2016-01-10', finalForProsecutionOn: '2016-02-01', appliedDays: years(1) } as const;
    expect(run({ ...late, factOn: '2010-05-05' }, { today: '2016-03-01' }).state).toBe('expired');
    expect(run({ ...late, factOn: '2010-05-06' }, { today: '2016-03-01' }).state).toBe('running');
  });
  it('só multa aplicada: dois anos', () => {
    expect(run({ sentenceKind: 'conviction', sentenceOn: '2022-01-10', sentencePublishedOn: '2022-01-10', finalForProsecutionOn: '2022-02-01', fineOnly: true, fineDays: 10 }, { today: '2022-03-01' }).limitOn).toBe('2024-01-09');
  });
  it('dias-multa sem a pena de prisão é dado faltando, e não só multa', () => {
    expect(run({ sentenceKind: 'conviction', sentenceOn: '2024-01-10', sentencePublishedOn: '2024-01-15', finalForProsecutionOn: '2024-02-01', fineDays: 10 })).toMatchObject({ state: 'incomplete', missing: ['applied_penalty'], limitOn: null });
  });
  it('o acórdão condenatório recomeça a contagem, mesmo quando só confirma', () => {
    const upheld = { sentenceKind: 'conviction', sentenceOn: '2018-01-10', sentencePublishedOn: '2018-01-10', finalForProsecutionOn: '2018-02-01', appliedDays: years(1), receivedOn: '2015-06-01', factOn: '2015-01-01' } as const;
    expect(run(upheld, { today: '2024-01-01' }).state).toBe('expired'); expect(run({ ...upheld, appealDecisionOn: '2021-01-10' }, { today: '2024-01-01' })).toMatchObject({ state: 'running', limitOn: '2025-01-09' });
  });
  it('crime permanente sem a data do fato diz que ela falta', () => {
    expect(run({ factOn: null, termOn: '2016-06-01', termReason: 'permanent' })).toMatchObject({ state: 'incomplete', missing: ['fact_date'] });
  });
  it('crime permanente segue a lei da cessação (Súmula 711)', () => {
    const kept = { provisionCode: 'cp-148', factOn: '2009-06-01', termOn: '2011-06-01', receivedOn: '2015-08-01', sentenceKind: 'conviction', sentenceOn: '2016-06-01', sentencePublishedOn: '2016-06-01', finalForProsecutionOn: '2016-07-01', appliedDays: years(1) } as const;
    expect(run({ ...kept, termReason: 'permanent' }, { today: '2016-08-01' })).toMatchObject({ state: 'running', limitOn: '2020-05-31' });
  });
  it('regra mais grave não alcança fato anterior, e a tela diz por quê', () => {
    const child = { provisionCode: 'cp-213', factOn: '2006-06-01', termOn: '2016-06-01', termReason: 'victim_adult', receivedOn: '2023-06-01' } as const;
    const old = run(child, { today: '2024-01-01' });
    expect(old).toMatchObject({ state: 'expired', limitOn: '2022-05-31' }); expect(old.warnings.join(' ')).toContain('12.650/2012');
    expect(run({ ...child, factOn: '2012-05-18' }, { today: '2024-01-01' })).toMatchObject({ state: 'running', limitOn: '2039-05-31' });
    const appeal = [suspension('2021-06-01', '2022-05-01', 'appeals')];
    expect(run({ factOn: '2020-01-22' }, { suspensions: appeal }).limitOn).toBe('2028-08-04'); expect(run({ factOn: '2020-01-23' }, { suspensions: appeal }).limitOn).toBe('2029-07-04');
  });
  it('ação proposta antes do termo inicial: conta do recebimento da denúncia', () => {
    expect(run({ provisionCode: 'cp-213', factOn: '2014-01-01', termOn: '2022-01-01', termReason: 'victim_adult', receivedOn: '2015-01-01' }).limitOn).toBe('2030-12-31');
  });
  it('art. 28 da Lei de Drogas: dois anos, sem depender da pena', () => {
    expect(run({ provisionCode: 'drogas-28', receivedOn: '2026-01-10' }, { today: '2026-02-01' })).toMatchObject({ state: 'expired' });
    expect(run({ provisionCode: 'drogas-28', factOn: '2025-12-01', receivedOn: '2026-01-10' }).limitOn).toBe('2028-01-09');
  });
});

describe('suspensões', () => {
  it('encerrada, soma os dias; sobreposta, conta uma vez', () => {
    expect(run({}, { suspensions: [suspension('2022-01-01', '2022-01-31')] }).limitOn).toBe('2028-09-03');
    expect(run({}, { suspensions: [suspension('2022-01-01', '2022-01-31'), suspension('2022-01-11', '2022-02-10')] }).limitOn).toBe('2028-09-13');
  });
  it('anterior ao marco não conta, e a que começa depois do fim não ressuscita o prazo', () => {
    expect(run({}, { suspensions: [suspension('2020-04-01', '2020-05-01')] }).limitOn).toBe('2028-08-04');
    expect(run({}, { today: '2029-01-01', suspensions: [suspension('2028-08-05', null)] }).state).toBe('expired');
  });
  it('aberta: sem data, com o que resta por correr', () => {
    expect(run({}, { suspensions: [suspension('2026-08-05', null)] })).toMatchObject({ state: 'suspended', limitOn: null, suspendedOn: '2026-08-05', remainingDays: 731 });
  });
  it('art. 366: volta a correr depois do prazo do art. 109 (Súmula 415)', () => {
    const absent = [suspension('2021-08-05', null, 'absent_defendant')];
    expect(run({}, { suspensions: absent })).toMatchObject({ state: 'suspended', suspendedOn: '2021-08-05', limitOn: '2036-08-04' });
    expect(run({}, { suspensions: absent, today: '2029-08-05' })).toMatchObject({ state: 'running', limitOn: '2036-08-04' });
  });
  it('art. 366 não alcança fato anterior à Lei 9.271/1996', () => {
    expect(run({ factOn: '1996-06-16', receivedOn: '1997-01-01' }, { today: '1998-01-01', birthDate: '1960-01-01', suspensions: [suspension('1997-06-01', null, 'absent_defendant')] }).state).toBe('running');
  });
});

describe('estados que não são prazo', () => {
  it('falta de dado vira incompleto, e nunca prescrito', () => {
    expect(run({ factOn: null }).missing).toEqual(['fact_date', 'penalty']);
    expect(run({ provisionCode: 'cp-121-a' }).missing).toEqual(['penalty']);
    expect(run({ receivedOn: null, factOn: '2010-01-01' })).toMatchObject({ state: 'incomplete', missing: ['received_date'], limitOn: null });
    // Com pronúncia ou sentença, o intervalo longo desde o fato também é falta do recebimento.
    expect(run({ receivedOn: null, factOn: '2012-01-10', sentenceKind: 'conviction', sentenceOn: '2022-01-10', sentencePublishedOn: '2022-01-10' })).toMatchObject({ state: 'incomplete', missing: ['received_date'] });
    expect(run({ receivedOn: null, factOn: '2012-01-10', pronouncedOn: '2022-01-10' }).state).toBe('incomplete');
    expect(run({ receivedOn: null }).warnings.join(' ')).toContain('data do fato');
  });
  it('vencido pede conferência e não diz que prescreveu', () => {
    const result = run({}, { today: '2028-08-05' });
    expect(result).toMatchObject({ state: 'expired', limitOn: '2028-08-04', risk: null });
    expect(JSON.stringify(result)).not.toMatch(/prescrit|prescreveu/i); expect(run({}, { today: '2028-08-04' }).state).toBe('running');
  });
  it('encerrada, imprescritível e com trânsito em julgado saem do controle', () => {
    expect(run({ closeReason: 'acquitted' }).state).toBe('closed'); expect(run({ imprescriptible: true }).state).toBe('imprescriptible');
    expect(run({ sentenceKind: 'conviction', sentenceOn: '2024-01-10', sentencePublishedOn: '2024-01-10', finalOn: '2024-03-01', appliedDays: years(2) }).state).toBe('closed');
    // O prazo vencido entre a sentença e o trânsito continua à vista.
    const late = { receivedOn: '2020-05-01', sentenceKind: 'conviction', sentenceOn: '2021-01-02', sentencePublishedOn: '2021-01-02', finalForProsecutionOn: '2021-02-01', appliedDays: years(1) } as const;
    expect(run({ ...late, finalOn: '2026-01-01' })).toMatchObject({ state: 'expired', limitOn: '2025-01-01' }); expect(run({ ...late, finalOn: '2025-01-01' }).state).toBe('closed');
  });
});

describe('risco', () => {
  const at = (today: string, charge: Partial<LawChargeInput> = {}, more: Partial<PrescriptionContext> = {}) => run(charge, { today, ...more });
  it('segue os prazos configurados', () => {
    expect(at('2027-08-04').risk).toBe('low'); expect(at('2027-08-05').risk).toBe('medium'); expect(at('2028-02-06').risk).toBe('high');
    expect(at('2027-08-04', {}, { limits: { ...DEFAULT_ALERT_LIMITS, prescription_medium: 700 } }).risk).toBe('medium');
  });
  it('sentença prevista para depois do prazo é risco alto, por mais longe que esteja', () => {
    expect(at('2024-01-01', { expectedSentenceOn: '2028-08-05' })).toMatchObject({ risk: 'high' });
    expect(at('2024-01-01', { expectedSentenceOn: '2028-07-01' }).risk).toBe('medium'); expect(at('2024-01-01', { expectedSentenceOn: '2025-07-01' }).risk).toBe('low');
  });
  it('citação pendente e processo parado sobem um degrau cada, só com o prazo à vista', () => {
    const idle = { level: 'over', days: 110 } as const;
    expect(at('2027-01-01', { stage: 'citation' }).risk).toBe('medium'); expect(at('2027-01-01', { stage: 'citation' }, { idle }).risk).toBe('high');
    expect(at('2024-01-01', { stage: 'citation' }, { idle }).risk).toBe('low'); expect(at('2027-01-01', { stage: 'arguments' }).risk).toBe('low');
  });
});

describe('processo e conferência', () => {
  it('a pior imputação representa o processo, e a encerrada não entra', () => {
    const list = [{ title: 'Furto simples', prescription: run({}) }, { title: 'Ameaça', prescription: run({ provisionCode: 'cp-147', factOn: '2024-06-01', receivedOn: '2024-08-05' }) }, { title: 'Dano', prescription: run({ closeReason: 'acquitted' }) }];
    const worst = worstPrescription(list)!;
    expect(worst).toMatchObject({ crime: 'Ameaça', limitOn: '2027-08-04', risk: 'medium', charges: 2 });
    expect(worstPrescription(list.slice(2))).toBeNull();
    expect(countPrescriptions([worst, null])).toEqual({ expired: 0, high: 0, medium: 1, low: 0, suspended: 0, incomplete: 0 });
    expect(comparePrescriptions(worst, null)).toBeLessThan(0);
  });
  it('a conferência resiste ao passar dos dias e cai com mudança na conta', () => {
    const print = (charge: Partial<LawChargeInput>, today: string) => prescriptionFingerprint({ ...theft, ...charge }, run(charge, { today }));
    expect(print({}, '2026-12-28')).toBe(print({}, '2027-01-28'));
    expect(print({ expectedSentenceOn: '2027-01-01' }, '2026-12-28')).toBe(print({}, '2026-12-28'));
    expect(print({ receivedOn: '2020-08-06' }, '2026-12-28')).not.toBe(print({}, '2026-12-28'));
  });
});

describe('pena de multa', () => {
  it('dias × fração × salário mínimo da data do fato', () => {
    expect(fineOf({ factOn: '2020-01-31', fineDays: 10, fineNumerator: 1, fineDenominator: 30 })).toMatchObject({ amountCents: 34_633, wageCents: 103_900, wageFrom: '2020-01-01', missing: [] });
    expect(fineOf({ factOn: '2020-02-01', fineDays: 500, fineNumerator: 1, fineDenominator: 30 })?.amountCents).toBe(1_741_666);
  });
  it('diz o que falta em vez de estimar', () => {
    expect(fineOf({ factOn: null, fineDays: 10, fineNumerator: null, fineDenominator: null })).toMatchObject({ amountCents: null, missing: ['fact_date', 'fraction'] });
    expect(fineOf({ factOn: '1990-01-01', fineDays: 10, fineNumerator: 1, fineDenominator: 30 })?.missing).toEqual(['wage']);
    expect(fineOf({ factOn: '2020-01-01', fineDays: null, fineNumerator: 1, fineDenominator: 30 })).toBeNull();
  });
  it('a tabela está em ordem e só cresce', () => {
    for (const [index, [from, cents]] of MINIMUM_WAGES.entries()) if (index > 0) { expect(from > MINIMUM_WAGES[index - 1]![0]).toBe(true); expect(cents).toBeGreaterThan(MINIMUM_WAGES[index - 1]![1]); }
  });
});
