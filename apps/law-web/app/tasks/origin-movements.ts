import type { LawActMovement, LawActMovements } from '@fokus/contracts';
import { formatCivilDay, formatCourtMoment } from '../../lib/dates';

/** Prefixo do valor da opção: separa a movimentação do nome de um ato na mesma lista. */
export const MOVEMENT_OPTION = 'movimentacao:';

/** Data e hora da movimentação; só o dia, quando a fonte não informa a hora. */
export const movementWhen = (at: string | null): string => (!at ? 'sem data' : at.includes('T') ? formatCourtMoment(at) : formatCivilDay(at));

/** Data, título e, quando o título não é o próprio ato, o ato a que corresponde. */
export const movementLabel = ({ at, title, act, expeditions }: LawActMovement): string =>
  `${movementWhen(at)} · ${title}${title === act ? '' : ` (${act})`}${expeditions ? ' · já tem expedição' : ''}`;

/** Por que a lista traz, ou não traz, movimentações do processo. */
export function movementsNote({ data, isError }: { data?: LawActMovements; isError: boolean }): string {
  if (data?.movements.length) return 'Escolha a movimentação que deu origem à expedição ou, se ela ainda não aparece, o ato.';
  if (data) return data.consultedAt ? 'Nenhuma movimentação do DataJud corresponde aos atos cadastrados. Escolha o ato.' : 'O DataJud ainda não trouxe as movimentações deste processo. Escolha o ato.';
  return isError ? 'Não foi possível consultar as movimentações deste processo. Escolha o ato.' : 'Consultando as movimentações do processo…';
}
