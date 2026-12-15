'use client';

import { useQuery } from '@tanstack/react-query';
import { lawGet } from '../../lib/law-api';
import { todayInCourt } from '../../lib/dates';

/** Quem está afastado hoje, pela Agenda da unidade (REI-718). Uma consulta por minuto serve a todas as telas abertas. */
const REFRESH_MS = 60_000;
const none: ReadonlySet<string> = new Set();

/** Sem a Agenda (módulo desligado ou erro), ninguém aparece como afastado: a falha também fica no cache por um minuto. */
const absentOn = (day: string): Promise<ReadonlySet<string>> =>
  lawGet<Array<{ subject: string }>>(`/agenda/absent?date=${day}`)
    .then((rows): ReadonlySet<string> => new Set(rows.map((row) => row.subject)))
    .catch(() => none);

export function useAbsentToday(): ReadonlySet<string> {
  // A chave leva o dia da unidade: depois da meia-noite, a consulta é outra.
  const day = todayInCourt();
  const query = useQuery({ queryKey: ['law-absent-today', day], queryFn: () => absentOn(day), staleTime: REFRESH_MS });
  return query.data ?? none;
}

/** O nome com o aviso, para listas e seletores: o motivo do afastamento nunca aparece aqui. */
export const withAbsence = (name: string, subject: string | null | undefined, absent: ReadonlySet<string>): string =>
  subject && absent.has(subject) ? `${name} (afastado hoje)` : name;
