'use client';

import type { LawSectorMoveAct, LawSectorMoveActInput } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';

export const ACTS_PATH = '/sector-move-acts';
export type ActRules = { acts: LawSectorMoveAct[]; sectors: Array<{ id: string; name: string }>; entrySectorId: string | null };

export type ActDraft = { act: string; sectorId: string; templateId: string; movements: LawSectorMoveAct['movements'] };

export const blankAct: ActDraft = { act: '', sectorId: '', templateId: '', movements: [] };

/** O setor para onde o ato leva o processo. O ato desligado na tela antiga de Setores não leva a nenhum. */
export const destinationOf = (item: LawSectorMoveAct): string | null => (item.enabled ? item.sectorId : null);

export const draftOfAct = (item: LawSectorMoveAct): ActDraft => ({
  act: item.act, sectorId: destinationOf(item) ?? '', templateId: item.templateId ?? '', movements: item.movements,
});

const inputOf = (item: LawSectorMoveAct): LawSectorMoveActInput => ({
  act: item.act, enabled: item.enabled, sectorId: item.sectorId, templateId: item.templateId, movements: item.movements.map((movement) => movement.code),
});

/** A lista inteira com o ato novo (`from` nulo) ou alterado. Os outros vão como estão. */
export function withAct(acts: readonly LawSectorMoveAct[], from: string | null, draft: ActDraft): LawSectorMoveActInput[] {
  const saved: LawSectorMoveActInput = { act: draft.act.trim().replace(/\s+/g, ' '), enabled: true, sectorId: draft.sectorId || null,
    templateId: draft.templateId || null, movements: draft.movements.map((movement) => movement.code) };
  return from === null ? [...acts.map(inputOf), saved] : acts.map((item) => (item.act === from ? saved : inputOf(item)));
}

/** Só troca o ato que sugere o modelo. Setor e situação dos atos ficam como estão, inclusive os desligados na tela antiga. */
export const withSuggestion = (acts: readonly LawSectorMoveAct[], templateId: string, suggestedBy: string, act: string): LawSectorMoveActInput[] =>
  acts.map((item) => inputOf(item.act === act ? { ...item, templateId } : item.act === suggestedBy ? { ...item, templateId: null } : item));

export const withoutAct = (acts: readonly LawSectorMoveAct[], act: string): LawSectorMoveActInput[] => acts.filter((item) => item.act !== act).map(inputOf);

export const useActs = () => useQuery(lawQuery<ActRules>(ACTS_PATH));

/** Depois de gravar, a resposta do servidor substitui a lista no cache: toda tela aberta vê a mesma. */
export function keepActs(next: Partial<ActRules>): void {
  getLawQueryClient().setQueryData<ActRules>(lawQueryKey(ACTS_PATH), (current) => (current ? { ...current, ...next } : current));
}

export async function saveActs(acts: readonly LawSectorMoveActInput[]): Promise<void> {
  const response = await lawSend('PUT', ACTS_PATH, { acts });
  keepActs(await response.json() as Pick<ActRules, 'acts'>);
}
