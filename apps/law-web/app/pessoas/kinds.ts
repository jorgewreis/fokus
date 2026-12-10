import type { LawPersonKind } from '@fokus/contracts';

/** Nomes dos tipos de pessoa no singular (formulário, tabela) e no plural (painel, filtros). */
export const personKindLabel: Record<LawPersonKind, string> = {
  defendant: 'Réu',
  witness: 'Testemunha',
  victim: 'Vítima',
  lawyer: 'Advogado',
  other: 'Outro',
};

export const personKindPlural: Record<LawPersonKind, string> = {
  defendant: 'Réus',
  witness: 'Testemunhas',
  victim: 'Vítimas',
  lawyer: 'Advogados',
  other: 'Outros',
};

/** Cores das barras por tipo, da paleta do Fokus Law. */
export const personKindColor: Record<LawPersonKind, string> = {
  defendant: '#3B1F5C',
  victim: '#B0463A',
  witness: '#6B4A91',
  lawyer: '#5F6D1A',
  other: '#B7BE7E',
};
