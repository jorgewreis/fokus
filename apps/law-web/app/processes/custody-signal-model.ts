import type { LawCustodySignal, LawCustodySignalKind } from '@fokus/contracts';
import { formatCivilDay } from '../../lib/dates';

/** Prisão ou soltura que o DataJud informa e a ficha não registra (01/01/2027). O andamento não traz o nome: o texto pede conferência. */
const plural = (count: number): string => (count === 1 ? '1 réu ainda consta como preso' : `${count} réus ainda constam como presos`);

export const custodySignalText = (signal: LawCustodySignal): string => `O DataJud informa${signal.inherited ? ', no processo de origem,' : ''} ${signal.act} em ${formatCivilDay(signal.on)}, e ${
  signal.kind === 'arrest' ? 'nenhum réu consta como preso neste processo' : `${plural(signal.detained)} neste processo`}. O andamento não diz qual réu.${signal.releasedOn ? ` Há soltura em ${formatCivilDay(signal.releasedOn)}: confira se foi de todos.` : ''}`;

export const CUSTODY_SIGNAL_ACTIONS: Record<LawCustodySignalKind, { register: string; none: string; help: string }> = {
  arrest: { register: 'Registrar na aba Pessoas', none: 'Não há prisão a registrar',
    help: 'Use quando o mandado ainda não foi cumprido ou a prisão já terminou. O aviso volta se o DataJud informar outro andamento de prisão.' },
  release: { register: 'Encerrar na aba Pessoas', none: 'Não há soltura a registrar',
    help: 'Use quando a soltura é de outro réu ou o alvará ainda não foi cumprido. O aviso volta se o DataJud informar outra soltura.' },
};
