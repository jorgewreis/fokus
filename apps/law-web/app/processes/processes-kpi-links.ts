import type { LawIdleListFilter, LawPrescriptionFilter } from '@fokus/contracts';

/** Processos parados: a faixa contada no painel abre a mesma lista no Acervo. */
export const acervoHrefForPrescription = (level: LawPrescriptionFilter): string => `/processos/acervo?prescricao=${level}`;
export const acervoHrefForIdle = (level: LawIdleListFilter): string => `/processos/acervo?parado=${level}`;

/** Destino do Acervo para cada KPI do painel (REI-849). */
export type ProcessKpiKind = 'total' | 'withNews' | 'noSituation' | 'restricted';

export function acervoHrefForKpi(kind: ProcessKpiKind): string {
  switch (kind) {
    case 'total':
      return '/processos/acervo';
    case 'withNews':
      return '/processos/acervo?novidade=1';
    case 'noSituation':
      return '/processos/acervo?situacao=none';
    case 'restricted':
      return '/processos/acervo?restritos=1';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}
