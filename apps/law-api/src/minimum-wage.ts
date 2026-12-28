import type { LawChargeFine } from '@fokus/contracts';

/**
 * Salário mínimo por início de vigência, em centavos: a base do dia-multa é o maior salário vigente ao tempo do fato (Código Penal,
 * art. 49, § 1º). A tabela começa no real; o fato anterior fica sem valor, e a pessoa o informa no documento.
 * Conferido em duas fontes em 28/12/2026. Valor novo entra no fim da lista.
 */
export const MINIMUM_WAGES: ReadonlyArray<readonly [from: string, cents: number]> = [
  ['1995-05-01', 10_000], ['1996-05-01', 11_200], ['1997-05-01', 12_000], ['1998-05-01', 13_000], ['1999-05-01', 13_600], ['2000-04-03', 15_100], ['2001-04-01', 18_000],
  ['2002-04-01', 20_000], ['2003-04-01', 24_000], ['2004-05-01', 26_000], ['2005-05-01', 30_000], ['2006-04-01', 35_000], ['2007-04-01', 38_000], ['2008-03-01', 41_500],
  ['2009-02-01', 46_500], ['2010-01-01', 51_000], ['2011-01-01', 54_000], ['2011-03-01', 54_500], ['2012-01-01', 62_200], ['2013-01-01', 67_800], ['2014-01-01', 72_400],
  ['2015-01-01', 78_800], ['2016-01-01', 88_000], ['2017-01-01', 93_700], ['2018-01-01', 95_400], ['2019-01-01', 99_800], ['2020-01-01', 103_900], ['2020-02-01', 104_500],
  ['2021-01-01', 110_000], ['2022-01-01', 121_200], ['2023-01-01', 130_200], ['2023-05-01', 132_000], ['2024-01-01', 141_200], ['2025-01-01', 151_800], ['2026-01-01', 162_100],
  ['2027-01-01', 174_300],
];

/** Depois do último ano da tabela, nulo: usar o salário antigo daria um valor errado sem aviso. */
export const minimumWageOn = (day: string) => (day.slice(0, 4) > MINIMUM_WAGES.at(-1)![0].slice(0, 4) ? null
  : MINIMUM_WAGES.reduce<{ from: string; cents: number } | null>((found, [from, cents]) => (from <= day ? { from, cents } : found), null));

/**
 * Valor histórico da pena de multa: dias-multa × fração × salário mínimo da data do fato, sem as frações de centavo (art. 11). A correção
 * monetária do art. 49, § 2º, não entra: depende da data da execução e do índice adotado pelo juízo.
 */
export function fineOf(charge: { factOn: string | null; fineDays: number | null; fineNumerator: number | null; fineDenominator: number | null }): LawChargeFine | null {
  if (charge.fineDays === null) return null;
  const wage = charge.factOn ? minimumWageOn(charge.factOn) : null;
  const { fineNumerator, fineDenominator } = charge;
  const missing: LawChargeFine['missing'] = [
    ...(charge.factOn ? [] : ['fact_date' as const]), ...(fineNumerator && fineDenominator ? [] : ['fraction' as const]), ...(charge.factOn && !wage ? ['wage' as const] : []),
  ];
  return {
    amountCents: wage && fineNumerator && fineDenominator ? Math.floor((charge.fineDays * fineNumerator * wage.cents) / fineDenominator) : null,
    wageCents: wage?.cents ?? null, wageFrom: wage?.from ?? null, wageBy: null, missing,
  };
}
