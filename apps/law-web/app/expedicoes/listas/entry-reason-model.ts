import type { LawProcessActs } from '@fokus/contracts';
import { courtDay, formatCivilDay, type CivilDay } from '../../../lib/dates';

type ProcessAct = LawProcessActs['acts'][number];

/** Prefixo do valor da opção: separa o ato do processo do nome de um ato cadastrado na mesma lista. */
export const PROCESS_ACT = 'processo:';
export const OTHER_REASON = 'outro';

/** O dia do ato no fuso da vara; nulo quando a fonte não o informa. */
export const actDay = ({ at }: ProcessAct): CivilDay | null => (!at ? null : at.includes('T') ? courtDay(at) : at.slice(0, 10));

/** O texto que fica no registro: o ato e o dia, como a relação em PDF o mostra. */
export function actReason(act: ProcessAct): string {
  const day = actDay(act);
  return `${act.title.slice(0, 180)}${day ? `, de ${formatCivilDay(day)}` : ''}`;
}

/** Por que a lista traz, ou não traz, os atos do processo. */
export function actsNote(data: LawProcessActs | undefined, isError: boolean): string {
  if (data?.acts.length) return '';
  if (data) return data.consultedAt ? 'O DataJud não traz despacho, decisão nem sentença deste processo. Escolha um ato cadastrado.' : 'O DataJud ainda não trouxe os andamentos deste processo. Escolha um ato cadastrado.';
  return isError ? 'Não foi possível consultar os andamentos deste processo. Escolha um ato cadastrado.' : 'Buscando os atos do processo…';
}
