import type { LawCompetenceImpact, LawUnitCompetence } from '@fokus/contracts';
import { formatCourtDate } from '../../../lib/dates';

const joined = (names: readonly string[]) => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names);

export function competenceState(item: LawUnitCompetence): string {
  if (item.status === 'active') return item.since ? `Em uso desde ${formatCourtDate(item.since)}` : 'Em uso';
  if (item.stage === 'soon') return 'Em preparação';
  return item.status === 'removed' && item.since ? `Removida em ${formatCourtDate(item.since)}` : 'Não importada';
}

const SHOWN_SUGGESTIONS = 5;

/** O que muda e o que não muda, em frases curtas, para quem vai confirmar. */
export function impactLines(impact: LawCompetenceImpact, first = false, prescribing = false): string[] {
  const offered = joined(impact.offeredLists);
  // A vara criminal traz mais de vinte: a janela cita os primeiros, e a tela Modelos mostra todos, por etapa.
  const names = impact.suggestedTemplates;
  const suggested = names.length > SHOWN_SUGGESTIONS + 1 ? `${names.slice(0, SHOWN_SUGGESTIONS).join(', ')} e mais ${names.length - SHOWN_SUGGESTIONS}` : joined(names);
  if (impact.action === 'import') {
    return [
      impact.prescription === 'offered' && !prescribing ? 'A aba Imputações e o controle de prescrição passam a valer para todos os processos.' : '',
      offered ? `Modelos de lista que passam a ser oferecidos: ${offered}.` : '',
      suggested ? `Modelos de expedição sugeridos, em Modelos: ${suggested}. Cada um só vale depois de conferido e publicado.` : '',
      first ? 'Os processos sem competência definida passam a ter esta.' : '',
      first ? 'Nada mais do que a unidade já tem é alterado.' : 'Nada do que a unidade já tem é alterado.',
    ].filter(Boolean);
  }
  const kept = impact.chargedProcesses === null ? 'Processo que já tem imputação registrada continua acompanhado'
    : impact.chargedProcesses === 1 ? 'O único processo com imputação registrada continua acompanhado'
      : `Os ${impact.chargedProcesses.toLocaleString('pt-BR')} processos com imputação registrada continuam acompanhados`;
  return [
    impact.prescription === 'kept' ? `${kept}, com os avisos de prescrição. Os demais deixam de receber imputação.`
      : impact.prescription === 'none' ? 'A aba Imputações e o controle de prescrição deixam de aparecer. Nenhum processo tem imputação registrada.' : '',
    offered ? `Modelos de lista que deixam de ser oferecidos: ${offered}.` : '',
    suggested ? 'As sugestões de modelo de expedição desta competência deixam de aparecer. Os modelos já publicados continuam em uso, até a chefia arquivá-los.' : '',
    impact.lists.length > 0 ? `As listas da unidade continuam em uso, com registros e revisões: ${joined(impact.lists)}. A chefia arquiva a que não quiser mais.` : '',
    'Documentos, expedições, numeração e histórico ficam como estão. A competência pode ser importada de novo a qualquer momento.',
  ].filter(Boolean);
}
