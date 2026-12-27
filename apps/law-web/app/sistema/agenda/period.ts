export type Period = { startsOn: string; endsOn: string };

/**
 * O que impede salvar o período, por campo; nulo quando ele serve. É a mesma regra do servidor (`requireNotRetroactive`): cadastro novo
 * não aceita data anterior a hoje, e na edição o que já estava gravado pode ficar. O fim vazio vale como o próprio início.
 */
export function periodProblem({ startsOn, endsOn }: Period, today: string, kept?: Period): Partial<Period> | null {
  if (!startsOn) return null;
  const end = endsOn || startsOn;
  if (end < startsOn) return { endsOn: 'O fim não pode ser anterior ao início.' };
  if (kept && kept.startsOn === startsOn && kept.endsOn === end) return null;
  if (startsOn < today && kept?.startsOn !== startsOn) return { startsOn: 'O início não pode ser anterior a hoje.' };
  if (end < today) return { endsOn: 'O fim não pode ser anterior a hoje.' };
  return null;
}
