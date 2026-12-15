import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Conta de data e fuso só em `lib/dates.ts` (REI-777, etapa 3d). Fórmula própria fora dele costuma errar o dia
 * depois das 21h na Bahia (o dia em UTC já virou) ou mostrar a hora no fuso do navegador.
 */
const WEB = fileURLToPath(new URL('..', import.meta.url));
const ROOTS = ['app', 'lib'].map((dir) => join(WEB, dir));
const OWNER = join(WEB, 'lib', 'dates.ts');

const forbidden: Array<[RegExp, string]> = [
  [/86_?400_?000/, 'milissegundos de um dia: use addDays, addCalendarDays ou elapsedDays'],
  [/['"]America\/Bahia['"]/, 'fuso escrito à mão: use courtTimeZone() ou os formatadores de lib/dates'],
  [/toISOString\(\)\.slice\(0,\s*10\)/, 'dia em UTC: use todayInCourt ou courtDay'],
  [/T00:00:00/, 'meia-noite escrita à mão: use courtMidnight ou as funções de dia civil'],
  [/T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}/, 'deslocamento de fuso escrito à mão: use courtMidnight ou courtNoon'],
  [/timeZone:\s*['"]/, 'fuso escrito à mão: o fuso da unidade vem da sessão (lib/dates)'],
  [/\bDateTimeFormat\(/, 'formatador próprio: use formatInCourt ou formatCivilDay'],
  [/\.toLocale(Date|Time)String\(/, 'formatação no fuso do navegador: use os formatadores de lib/dates'],
  [/new Date\([^)]*\)\.toLocaleString\(/, 'formatação no fuso do navegador: use formatInCourt'],
  [/getTimezoneOffset|Date\.UTC\(|getUTC(Day|Date|Month|FullYear)\(/, 'conta de calendário à mão: use lib/dates'],
];

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return sources(path);
  return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
});

describe('datas do Law', () => {
  it('fazem conta de dia e de fuso só em lib/dates.ts', () => {
    const found = ROOTS.flatMap(sources).filter((file) => file !== OWNER).flatMap((file) => {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      return lines.flatMap((line, index) => forbidden
        .filter(([pattern]) => pattern.test(line))
        .map(([, hint]) => `${relative(WEB, file)}:${index + 1} ${hint}`));
    });
    expect(found).toEqual([]);
  });
});
