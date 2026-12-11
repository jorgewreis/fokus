'use client';

import { useEffect, useState } from 'react';
import { lawGet } from '../../lib/law-api';

/** Quem está afastado hoje, pela Agenda da unidade (REI-718). Uma consulta por minuto serve a todas as telas abertas. */
const REFRESH_MS = 60_000;
const none: ReadonlySet<string> = new Set();
let cached: { at: number; subjects: ReadonlySet<string> } | null = null;
let pending: Promise<ReadonlySet<string>> | null = null;

const localDay = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

function absentToday(): Promise<ReadonlySet<string>> {
  if (cached && Date.now() - cached.at < REFRESH_MS) return Promise.resolve(cached.subjects);
  pending ??= lawGet<Array<{ subject: string }>>(`/agenda/absent?date=${localDay(new Date())}`)
    .then((rows) => new Set(rows.map((row) => row.subject)) as ReadonlySet<string>)
    // Sem a Agenda (módulo desligado ou erro), ninguém aparece como afastado.
    .catch(() => none)
    .then((subjects) => { cached = { at: Date.now(), subjects }; pending = null; return subjects; });
  return pending;
}

export function useAbsentToday(): ReadonlySet<string> {
  const [subjects, setSubjects] = useState<ReadonlySet<string>>(cached?.subjects ?? none);
  useEffect(() => {
    let active = true;
    void absentToday().then((next) => { if (active) setSubjects(next); });
    return () => { active = false; };
  }, []);
  return subjects;
}

/** O nome com o aviso, para listas e seletores: o motivo do afastamento nunca aparece aqui. */
export const withAbsence = (name: string, subject: string | null | undefined, absent: ReadonlySet<string>): string =>
  subject && absent.has(subject) ? `${name} (afastado hoje)` : name;
