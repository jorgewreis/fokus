import { LAW_ALL_SPACES } from '@fokus/contracts';

/** O espaço reservado que lê todos os espaços ativos da unidade da sessão (REI-830). Só serve para leitura. */
export const isAllSpaces = (spaceId: string): boolean => spaceId === LAW_ALL_SPACES;

/** Caminho base da API de um espaço (ou do escopo de todos). */
export const spaceBase = (spaceId: string): string => `/workspaces/${encodeURIComponent(spaceId)}`;

/** Texto do escopo dos indicadores da Central e do Painel geral: todos os espaços ativos da unidade. */
export function spaceScopeLabel(count: number): string {
  return count === 1 ? 'Único espaço da unidade' : `Todos os espaços da unidade · ${count} espaços`;
}

/** Junta listas de itens com código, na ordem em que aparecem: o primeiro de cada código vale (catálogos por espaço). */
export function mergeByCode<T extends { code: string }>(lists: readonly (readonly T[] | undefined)[]): T[] {
  const seen = new Map<string, T>();
  for (const item of lists.flatMap((list) => list ?? [])) if (!seen.has(item.code)) seen.set(item.code, item);
  return [...seen.values()];
}

/** As chaves a marcar como lidas, por espaço: com todos os espaços, o de cada aviso; senão, o da lista. */
export function readsBySpace(items: readonly { key: string; spaceId: string }[], listSpace: string): Map<string, string[]> {
  const bySpace = new Map<string, string[]>();
  for (const item of items) {
    const space = isAllSpaces(listSpace) ? item.spaceId : listSpace;
    bySpace.set(space, [...bySpace.get(space) ?? [], item.key]);
  }
  return bySpace;
}
