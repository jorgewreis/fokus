/**
 * Feriados nacionais de um ano (REI-716): os fixos e os que dependem da Páscoa. É só uma sugestão para a
 * chefia revisar antes de salvar; estaduais (Bahia) e municipais (Ilhéus) são cadastrados à mão.
 */
export type EventKind = 'national_holiday' | 'state_holiday' | 'municipal_holiday' | 'optional_point' | 'recess' | 'no_office_day';
export type Coverage = 'full' | 'half';

export type SuggestedHoliday = {
  startsOn: string;
  endsOn: string;
  kind: EventKind;
  description: string;
  coverage: Coverage;
  /** Começa desmarcado: depende do regimento do tribunal e muda os prazos. */
  optional?: boolean;
};

const pad = (value: number) => String(value).padStart(2, '0');
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Domingo de Páscoa (calendário gregoriano), pelo algoritmo de Meeus, Jones e Butcher. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function shift(date: string, days: number): string {
  return iso(new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000));
}

export function nationalHolidays(year: number): SuggestedHoliday[] {
  const easter = easterSunday(year);
  const one = (startsOn: string, description: string, kind: EventKind = 'national_holiday', coverage: Coverage = 'full'): SuggestedHoliday =>
    ({ startsOn, endsOn: startsOn, kind, description, coverage });
  const list: SuggestedHoliday[] = [
    one(`${year}-01-01`, 'Confraternização Universal'),
    one(shift(easter, -48), 'Carnaval (segunda-feira)', 'optional_point'),
    one(shift(easter, -47), 'Carnaval (terça-feira)', 'optional_point'),
    one(shift(easter, -46), 'Quarta-feira de Cinzas (até as 14h)', 'optional_point', 'half'),
    one(shift(easter, -2), 'Sexta-feira Santa'),
    one(`${year}-04-21`, 'Tiradentes'),
    one(`${year}-05-01`, 'Dia do Trabalho'),
    one(shift(easter, 60), 'Corpus Christi', 'optional_point'),
    one(`${year}-09-07`, 'Independência do Brasil'),
    one(`${year}-10-12`, 'Nossa Senhora Aparecida'),
    one(`${year}-11-02`, 'Finados'),
    one(`${year}-11-15`, 'Proclamação da República'),
    one(`${year}-11-20`, 'Dia da Consciência Negra'),
    one(`${year}-12-25`, 'Natal'),
    { startsOn: `${year}-12-20`, endsOn: `${year + 1}-01-06`, kind: 'recess', description: 'Recesso forense', coverage: 'full', optional: true },
  ];
  return list.sort((left, right) => left.startsOn.localeCompare(right.startsOn));
}
