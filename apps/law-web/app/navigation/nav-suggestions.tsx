'use client';

import type { LawNoticeBell } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Icon } from '@fokus/ui';
import { lawQuery } from '../../lib/law-query';
import { BELL_PATH, BELL_REFRESH_MS } from '../notice-bell-model';
import { betaLeft, rememberScreen, SUGGESTIONS_PATH } from '../sugestoes/suggestions-model';
import { MODULE_SWITCH } from './nav-item';

/**
 * Atalho para Sugestões no rodapé do menu (Jorge, 29/12/2026): só o ícone, com o nome na dica; na gaveta do celular, que não tem dica, o
 * nome vem escrito. No período beta da unidade a linha ganha nome, destaque e quantos dias faltam. O período vem na mesma leitura do sino.
 */
export function NavSuggestions({ pathname, rail, onNavigate }: { pathname: string; rail: boolean; onNavigate?: () => void }) {
  const { data } = useQuery({ ...lawQuery<LawNoticeBell>(BELL_PATH), refetchInterval: BELL_REFRESH_MS });
  const beta = data?.beta ?? null;
  const named = !rail && (onNavigate !== undefined || beta !== null);
  const name = beta ? 'Beta: dê sua opinião' : 'Sugestões';
  const left = beta && betaLeft(beta);
  const current = pathname === SUGGESTIONS_PATH;
  return (
    <Link className={`law-navigation__module${beta || current ? ' is-active' : ''}`} href={SUGGESTIONS_PATH} data-beta={beta ? '' : undefined} data-named={named || undefined}
      aria-label={named ? undefined : [name, left].filter(Boolean).join(', ')} data-tip={named ? undefined : left ? `${name} (${left})` : 'Sugestões e problemas'}
      aria-current={current ? 'page' : undefined} transitionTypes={current ? undefined : MODULE_SWITCH} onClick={() => { rememberScreen(pathname); onNavigate?.(); }}>
      <span className="law-navigation__mark" aria-hidden="true"><Icon name="lightbulb" size={22} /></span>
      {named && <span className="law-navigation__label">{name}{left && <><br /><small>{left}</small></>}</span>}
    </Link>
  );
}
