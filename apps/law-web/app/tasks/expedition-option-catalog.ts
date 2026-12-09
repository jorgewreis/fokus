'use client';

import { useCallback, useEffect, useState } from 'react';
import { lawGet, lawSend } from '../../lib/law-api';

export type ExpeditionOptionKind = 'origin' | 'determination';

export type ExpeditionOptionCatalog = {
  origins: string[];
  determinations: string[];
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

export type ExpeditionOptionState = {
  catalog: ExpeditionOptionCatalog;
  status: 'loading' | 'ready' | 'failed';
  replace: (next: ExpeditionOptionCatalog) => void;
};

/** Lê origem e determinação do banco da unidade; sem resposta, as listas ficam vazias e a falha aparece na tela. */
export function useExpeditionOptionCatalog(spaceId: string): ExpeditionOptionState {
  const [catalog, setCatalog] = useState<ExpeditionOptionCatalog>({ origins: [], determinations: [] });
  const [status, setStatus] = useState<ExpeditionOptionState['status']>('loading');
  useEffect(() => {
    if (!spaceId) return;
    let active = true;
    setStatus('loading');
    lawGet<ExpeditionOptionCatalog>(optionsPath(spaceId)).then(
      (result) => { if (active) { setCatalog(result); setStatus('ready'); } },
      () => { if (active) setStatus('failed'); },
    );
    return () => { active = false; };
  }, [spaceId]);
  const replace = useCallback((next: ExpeditionOptionCatalog) => setCatalog(next), []);
  return { catalog, status, replace };
}
