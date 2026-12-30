import { lawProcessOffers, type LawCompetenceCode, type LawCompetenceUse, type LawProcessListItem, type LawUnitCompetencesView } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawQuery } from './law-query';

export const COMPETENCES_PATH = '/unit/competences';

/** Competências da unidade. Sem resposta (carregando, falha ou sem permissão), quem usa mostra tudo: esconder por engano faria falta. */
export function useUnitCompetences(enabled = true): LawUnitCompetencesView | undefined {
  return useQuery({ ...lawQuery<LawUnitCompetencesView>(COMPETENCES_PATH), enabled }).data;
}

export const activeCompetences = (view: LawUnitCompetencesView | undefined): LawCompetenceCode[] | undefined =>
  view?.competences.filter((item) => item.status === 'active').map((item) => item.code);

/** A prescrição neste processo: a da unidade, salvo se a competência dele não a trouxer. Sem resposta, indefinida, e a tela mostra tudo. */
export function processPrescription(view: LawUnitCompetencesView | undefined, item: Pick<LawProcessListItem, 'competence' | 'prescription'>): LawCompetenceUse | undefined {
  if (!view || view.prescription !== 'offered') return view?.prescription;
  if (lawProcessOffers('features', 'processos.prescricao', item.competence, activeCompetences(view)!)) return 'offered';
  return item.prescription ? 'kept' : 'none';
}
