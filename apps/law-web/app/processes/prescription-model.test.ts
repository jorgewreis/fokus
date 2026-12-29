import type { LawCharge, LawPenalProvision } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { chargeProblem, coherent, emptyCharge, fineLine, guideLines, missingText, penaltyLine, prescriptionTag } from './prescription-model';

const item = (more: object) => ({ state: 'running' as const, limitOn: '2028-08-04', risk: 'low' as const, suspendedOn: null, ...more });

describe('etiqueta da prescrição', () => {
  it.each([
    [item({}), 'calm', '04/08/2028', 'risco baixo'], [item({ risk: 'medium' }), 'warn', '04/08/2028', 'risco médio'], [item({ risk: 'high' }), 'late', '04/08/2028', 'risco alto'],
    [item({ state: 'expired', risk: null }), 'critical', 'venceu em 04/08/2028', 'conferir'], [item({ state: 'suspended', limitOn: null, suspendedOn: '2026-08-05' }), 'calm', 'suspensa', 'desde 05/08/2026'],
    [item({ state: 'incomplete', limitOn: null }), 'warn', 'sem conta', 'falta dado'],
  ])('%o', (value, tone, date, mark) => expect(prescriptionTag(value)).toMatchObject({ tone, date, mark }));
  it('sem acompanhamento, não há etiqueta', () => { expect(prescriptionTag(null)).toBeNull(); expect(prescriptionTag(item({ state: 'closed' }))).toBeNull(); });
  it('diz tudo o que falta', () => expect(missingText(['fact_date', 'penalty'])).toBe('Para calcular, falta a data do fato e a pena máxima.'));
});

describe('formulário', () => {
  it('ao desfazer a condenação, leva junto o que só existe nela', () => {
    const convicted = { ...emptyCharge(), sentenceKind: 'conviction' as const, sentenceOn: '2024-01-01', appliedDays: 720, fineDays: 10, fineNumerator: 1, fineDenominator: 30, finalForProsecutionOn: '2024-02-01' };
    expect(coherent(convicted)).toEqual(convicted);
    expect(coherent({ ...convicted, sentenceKind: 'acquittal' })).toMatchObject({ sentenceOn: '2024-01-01', appliedDays: null, fineDays: null, fineNumerator: null, finalForProsecutionOn: null });
    expect(coherent({ ...convicted, sentenceKind: null })).toEqual(emptyCharge());
    expect(coherent({ ...emptyCharge(), termReason: 'permanent' }).termReason).toBe('permanent'); expect(coherent({ ...emptyCharge(), termOn: '2024-01-01' }).termOn).toBeNull();
    expect(coherent({ ...convicted, sentenceKind: 'acquittal', appealDecisionOn: '2025-01-01' })).toMatchObject({ appliedDays: 720, fineDays: 10 });
    expect(coherent({ ...convicted, fineOnly: true })).toMatchObject({ appliedDays: null, fineDays: 10 });
  });
  it('mostra a pena da data do fato e avisa quando o catálogo não a tem', () => {
    const theft = { fixedTermYears: null, versions: [{ from: '1942-01-01', minDays: 360, maxDays: 1440, kind: 'reclusion', by: 'Redação original' }, { from: '2026-05-04', minDays: 360, maxDays: 2160, kind: 'reclusion', by: 'Lei nº 15.397/2026' }] } as unknown as LawPenalProvision;
    expect(penaltyLine(theft, '2020-01-01')).toBe('Pena de 1 ano a 4 anos (Redação original, na data do fato).');
    expect(penaltyLine(theft, null)).toContain('a 6 anos'); expect(penaltyLine({ ...theft, versions: theft.versions.slice(1) }, '2020-01-01')).toContain('Informe a pena máxima da época');
  });
  it('nomeia o campo recusado', () => expect(chargeProblem(['receivedOn'])).toContain('o recebimento da denúncia'));
});

it('multa: valor por extenso, ou o que falta', () => {
  const fine = (more: object, value: object) => fineLine({ fineDays: 500, fineNumerator: 1, fineDenominator: 30, fine: { amountCents: 1_741_666, wageCents: 104_500, wageFrom: '2020-02-01', wageBy: null, missing: [], ...value }, ...more } as unknown as LawCharge)?.replace(/\u00a0/g, ' ');
  expect(fine({}, {})).toBe('500 dias-multa de 1/30 do salário mínimo de R$ 1.045,00: R$ 17.416,66, sem correção monetária.');
  expect(fine({}, { amountCents: null, missing: ['fraction'] })).toBe('500 dias-multa. Para o valor, falta a fração do salário mínimo.');
  expect(fine({ fine: null }, {})).toBeUndefined();
});

describe('dados para a Guia', () => {
  const charge = (more: object) => ({ ...emptyCharge(), id: 'c1', title: 'Furto simples', reference: 'Código Penal, art. 155, caput', heinousSuggested: 'none', factOn: '2020-03-10', receivedOn: '2020-08-05',
    sentenceKind: 'conviction', sentenceOn: '2026-11-03', fine: null, ...more }) as unknown as LawCharge;
  const of = (more: object) => Object.fromEntries(guideLines('0000001-11.2020.8.05.0103', 'Ana Fictícia', charge(more)).map((line) => [line.label, line.value?.replace(/\u00a0/g, ' ') ?? null]));
  it('traz o que foi cadastrado e deixa nulo o que falta', () => {
    expect(of({ appliedDays: 720, regime: 'semi_open', heinous: 'equivalent' })).toMatchObject({ Processo: '0000001-11.2020.8.05.0103', 'Réu': 'Ana Fictícia', Crime: 'Furto simples, Código Penal, art. 155, caput',
      'Data do fato': '10/03/2020', Hediondo: 'Equiparado a hediondo', 'Sentença': 'Condenatória, de 03/11/2026', 'Publicação da sentença': null, 'Pena aplicada': '2 anos', 'Regime inicial': 'Semiaberto',
      'Dias-multa': 'Sem multa informada', 'Trânsito em julgado': null });
  });
  it('só multa: sem regime, com o valor calculado', () => {
    const lines = of({ fineOnly: true, fineDays: 10, fineNumerator: 1, fineDenominator: 30, fine: { amountCents: 34_833, wageCents: 104_500, wageFrom: '2020-02-01', wageBy: null, missing: [] } });
    expect(lines).toMatchObject({ 'Pena aplicada': 'Só multa', 'Dias-multa': '10', 'Valor do dia-multa': '1/30 do salário mínimo de R$ 1.045,00', 'Valor da multa': 'R$ 348,33, sem correção monetária' });
    expect(lines).not.toHaveProperty('Regime inicial'); expect(lines).not.toHaveProperty('Acórdão');
  });
});
