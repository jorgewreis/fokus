'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { lawSend } from '../../lib/law-api';
import { getLawQueryClient, lawQuery, lawQueryKey } from '../../lib/law-query';

export type ExpeditionOptionKind = 'origin';

export type ExpeditionOptionCatalog = {
  origins: string[];
};

export type OptionListResult = { ok: true; list: string[] } | { ok: false; error: string };

const same = (a: string, b: string) => a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR');

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function checkLabel(value: string): { label: string } | { error: string } {
  const label = normalize(value);
  if (!label) return { error: 'Informe o texto da opção.' };
  if (label.length > 120) return { error: 'A opção deve ter no máximo 120 caracteres.' };
  return { label };
}

/** As três operações devolvem a lista nova; quem grava no servidor é a tela. */
export function withAddedOption(list: readonly string[], value: string): OptionListResult {
  const checked = checkLabel(value);
  if ('error' in checked) return { ok: false, error: checked.error };
  if (list.some((item) => same(item, checked.label))) return { ok: false, error: 'Essa opção já existe.' };
  return { ok: true, list: [...list, checked.label] };
}

export function withRenamedOption(list: readonly string[], from: string, value: string): OptionListResult {
  const checked = checkLabel(value);
  if ('error' in checked) return { ok: false, error: checked.error };
  const index = list.indexOf(from);
  if (index < 0) return { ok: false, error: 'A opção não existe mais.' };
  if (list.some((item, position) => position !== index && same(item, checked.label))) return { ok: false, error: 'Essa opção já existe.' };
  const next = [...list];
  next[index] = checked.label;
  return { ok: true, list: next };
}

export function withoutOption(list: readonly string[], value: string): OptionListResult {
  if (!list.includes(value)) return { ok: false, error: 'A opção não existe mais.' };
  if (list.length <= 1) return { ok: false, error: 'Mantenha ao menos uma opção na lista.' };
  return { ok: true, list: list.filter((item) => item !== value) };
}

const optionsPath = (spaceId: string) => `/workspaces/${encodeURIComponent(spaceId)}/expedition-options`;

export async function saveExpeditionOptions(spaceId: string, kind: ExpeditionOptionKind, options: readonly string[]): Promise<ExpeditionOptionCatalog> {
  const response = await lawSend('PUT', `${optionsPath(spaceId)}/${kind}`, { options });
  return await response.json() as ExpeditionOptionCatalog;
}

const NO_OPTIONS: ExpeditionOptionCatalog = { origins: [] };

export type ExpeditionOptionState = {
  catalog: ExpeditionOptionCatalog;
  status: 'loading' | 'ready' | 'failed';
  replace: (next: ExpeditionOptionCatalog) => void;
};

/** Lê a origem do banco da unidade; sem resposta, as listas ficam vazias e a falha aparece na tela. */
export function useExpeditionOptionCatalog(spaceId: string): ExpeditionOptionState {
  const path = optionsPath(spaceId);
  const query = useQuery({ ...lawQuery<ExpeditionOptionCatalog>(path), enabled: Boolean(spaceId) });
  // Depois de gravar, a resposta do servidor substitui a lista no cache: toda tela aberta vê a mesma.
  const replace = useCallback((next: ExpeditionOptionCatalog) => getLawQueryClient().setQueryData(lawQueryKey(path), next), [path]);
  const status: ExpeditionOptionState['status'] = query.isSuccess ? 'ready' : query.isError ? 'failed' : 'loading';
  return { catalog: query.data ?? NO_OPTIONS, status, replace };
}
