'use client';

import { useSyncExternalStore } from 'react';

/**
 * Helpers de autoalocação (REI-671).
 * A política `allowSelfClaimWhenAllocated` é persistida no servidor e vem na lista de tarefas.
 * O catálogo em memória abaixo permanece só para testes/legado e não é a fonte de verdade.
 */
type Catalog = ReadonlyMap<string, boolean>;

let catalog: Catalog = new Map();
const listeners = new Set<() => void>();
const empty: Catalog = new Map();

function emit() {
  for (const listener of listeners) listener();
}

export function getSelfClaimPolicies(): Catalog {
  return catalog;
}

export function subscribeSelfClaimPolicies(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Só para testes: limpa as políticas da sessão. */
export function resetSelfClaimPolicies(): void {
  catalog = new Map();
  emit();
}

export function rememberSelfClaimPolicy(taskId: string, allowSelfClaimWhenAllocated: boolean): void {
  const next = new Map(catalog);
  next.set(taskId, allowSelfClaimWhenAllocated);
  catalog = next;
  emit();
}

export function selfClaimPolicyOf(taskId: string): boolean | undefined {
  return catalog.get(taskId);
}

/**
 * Quem pode autoalocar-se ao executar/assumir.
 * Vaga: sempre. Outro responsável: só se o flag do cadastro permitir.
 */
export function maySelfClaim(args: {
  assigneeSubject: string | null | undefined;
  actorSubject: string;
  allowWhenAllocated: boolean | undefined;
}): boolean {
  const assignee = args.assigneeSubject ?? null;
  if (!assignee) return true;
  if (assignee === args.actorSubject) return false;
  return args.allowWhenAllocated === true;
}

export function useSelfClaimPolicies(): Catalog {
  return useSyncExternalStore(subscribeSelfClaimPolicies, getSelfClaimPolicies, () => empty);
}
