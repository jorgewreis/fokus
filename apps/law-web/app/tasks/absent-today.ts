'use client';

import { useQuery } from '@tanstack/react-query';
import { lawQuery } from '../../lib/law-query';
import { todayInCourt } from '../../lib/dates';

/** Quem está afastado hoje, pela Agenda da unidade (REI-718). Uma consulta por minuto serve a todas as telas abertas. */
const REFRESH_MS = 60_000;
const none: ReadonlySet<string> = new Set();
// Fora do componente: o cache só refaz o conjunto quando a resposta muda.
const toSubjects = (rows: Array<{ subject: string }>): ReadonlySet<string> => new Set(rows.map((row) => row.subject));

export function useAbsentToday(): ReadonlySet<string> {
  // A chave leva o dia da unidade: depois da meia-noite, a consulta é outra.
  const query = useQuery({
    ...lawQuery<Array<{ subject: string }>>(`/agenda/absent?date=${todayInCourt()}`),
    staleTime: REFRESH_MS, retry: false, select: toSubjects,
  });
  // Sem a Agenda (módulo desligado ou erro), ninguém aparece como afastado.
  return query.data ?? none;
}

/** O nome com o aviso, para listas e seletores: o motivo do afastamento nunca aparece aqui. */
export const withAbsence = (name: string, subject: string | null | undefined, absent: ReadonlySet<string>): string =>
  subject && absent.has(subject) ? `${name} (afastado hoje)` : name;
