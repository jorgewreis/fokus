'use client';

import { useSyncExternalStore } from 'react';

/** Listas iniciais do cadastro sintético, na ordem aprovada. */
export const DEFAULT_EXPEDITION_ORIGINS = [
  'Despacho',
  'Decisão',
  'Audiência',
  'Petição',
  'Ofício',
  'Interno da unidade',
] as const;

export const DEFAULT_EXPEDITION_DETERMINATIONS = [
  'Intimar',
  'Citar',
  'Juntar documento',
  'Expedir',
  'Cumprir',
  'Arquivar',
] as const;

export type ExpeditionOptionKind = 'origin' | 'determination';

type Catalog = {
  origins: string[];
  determinations: string[];
};

const empty: Catalog = {
  origins: [...DEFAULT_EXPEDITION_ORIGINS],
  determinations: [...DEFAULT_EXPEDITION_DETERMINATIONS],
};

let catalog: Catalog = {
  origins: [...DEFAULT_EXPEDITION_ORIGINS],
  determinations: [...DEFAULT_EXPEDITION_DETERMINATIONS],
};

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function listOf(kind: ExpeditionOptionKind): string[] {
  return kind === 'origin' ? catalog.origins : catalog.determinations;
}

function replace(kind: ExpeditionOptionKind, next: string[]) {
  catalog = kind === 'origin'
    ? { origins: next, determinations: catalog.determinations }
    : { origins: catalog.origins, determinations: next };
  emit();
}

/** Snapshot estável até a próxima alteração (obrigatório para useSyncExternalStore). */
export function getExpeditionOptionCatalog(): Catalog {
  return catalog;
}

export function subscribeExpeditionOptionCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Só para testes: restaura as listas iniciais. */
export function resetExpeditionOptionCatalog(): void {
  catalog = {
    origins: [...DEFAULT_EXPEDITION_ORIGINS],
    determinations: [...DEFAULT_EXPEDITION_DETERMINATIONS],
  };
  emit();
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export type CatalogChangeResult = { ok: true } | { ok: false; error: string };

export function addExpeditionOption(kind: ExpeditionOptionKind, value: string): CatalogChangeResult {
  const label = normalize(value);
  if (!label) return { ok: false, error: 'Informe o texto da opção.' };
  if (label.length > 120) return { ok: false, error: 'A opção deve ter no máximo 120 caracteres.' };
  const list = listOf(kind);
  if (list.some((item) => item.toLocaleLowerCase('pt-BR') === label.toLocaleLowerCase('pt-BR'))) {
    return { ok: false, error: 'Essa opção já existe.' };
  }
  replace(kind, [...list, label]);
  return { ok: true };
}

export function renameExpeditionOption(kind: ExpeditionOptionKind, from: string, value: string): CatalogChangeResult {
  const label = normalize(value);
  if (!label) return { ok: false, error: 'Informe o texto da opção.' };
  if (label.length > 120) return { ok: false, error: 'A opção deve ter no máximo 120 caracteres.' };
  const list = listOf(kind);
  const index = list.indexOf(from);
  if (index < 0) return { ok: false, error: 'A opção não existe mais.' };
  if (list.some((item, position) => position !== index && item.toLocaleLowerCase('pt-BR') === label.toLocaleLowerCase('pt-BR'))) {
    return { ok: false, error: 'Essa opção já existe.' };
  }
  const next = [...list];
  next[index] = label;
  replace(kind, next);
  return { ok: true };
}

export function removeExpeditionOption(kind: ExpeditionOptionKind, value: string): CatalogChangeResult {
  const list = listOf(kind);
  if (!list.includes(value)) return { ok: false, error: 'A opção não existe mais.' };
  if (list.length <= 1) return { ok: false, error: 'Mantenha ao menos uma opção na lista.' };
  replace(kind, list.filter((item) => item !== value));
  return { ok: true };
}

/** Lê as listas sintéticas atuais e reage a alterações na mesma sessão do navegador. */
export function useExpeditionOptionCatalog(): Catalog {
  return useSyncExternalStore(subscribeExpeditionOptionCatalog, getExpeditionOptionCatalog, () => empty);
}
