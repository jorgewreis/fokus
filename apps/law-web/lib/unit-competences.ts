import type { LawUnitCompetencesView } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawQuery } from './law-query';

export const COMPETENCES_PATH = '/unit/competences';

/** Competências da unidade. Sem resposta (carregando, falha ou sem permissão), quem usa mostra tudo: esconder por engano faria falta. */
export function useUnitCompetences(enabled = true): LawUnitCompetencesView | undefined {
  return useQuery({ ...lawQuery<LawUnitCompetencesView>(COMPETENCES_PATH), enabled }).data;
}
