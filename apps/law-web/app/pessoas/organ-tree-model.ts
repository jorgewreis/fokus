import type { LawOrganNode } from '@fokus/contracts';

/**
 * Modelo da árvore de órgãos da aba Estrutura (REI-799): decide quais linhas aparecem e para onde vai o foco, sem
 * depender do DOM. O padrão de teclado é o de tree view do WAI-ARIA (setas, Home, End; direita e esquerda abrem e
 * fecham ramos ou sobem e descem um nível).
 */
export type OrganRow = {
  node: LawOrganNode;
  hasChildren: boolean;
  expanded: boolean;
  /** Posição entre os irmãos (a partir de 1) e quantos irmãos há, para aria-posinset e aria-setsize. */
  position: number;
  siblings: number;
};

/** Filhos de cada órgão, na ordem em que a API os entregou (profundidade, cada nível em ordem alfabética). */
export function childrenOf(nodes: readonly LawOrganNode[]): Map<string | null, LawOrganNode[]> {
  const children = new Map<string | null, LawOrganNode[]>();
  for (const node of nodes) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  return children;
}

/** O ramo do órgão aberto abre expandido: os órgãos acima dele e ele próprio; os demais ramos começam recolhidos. */
export function initialExpanded(nodes: readonly LawOrganNode[], currentId: string): ReadonlySet<string> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const open = new Set<string>();
  for (let node = byId.get(currentId); node; node = node.parentId ? byId.get(node.parentId) : undefined) {
    if (open.has(node.id)) break;
    open.add(node.id);
  }
  return open;
}

/** As linhas visíveis, em ordem: um ramo recolhido esconde todos os descendentes. */
export function visibleRows(nodes: readonly LawOrganNode[], expanded: ReadonlySet<string>): OrganRow[] {
  const children = childrenOf(nodes);
  const rows: OrganRow[] = [];
  const visit = (node: LawOrganNode, position: number, siblings: number) => {
    const below = children.get(node.id) ?? [];
    const open = below.length > 0 && expanded.has(node.id);
    rows.push({ node, hasChildren: below.length > 0, expanded: open, position, siblings });
    if (open) below.forEach((child, index) => visit(child, index + 1, below.length));
  };
  const roots = children.get(null) ?? [];
  roots.forEach((root, index) => visit(root, index + 1, roots.length));
  return rows;
}

export type TreeKey = 'ArrowDown' | 'ArrowUp' | 'ArrowRight' | 'ArrowLeft' | 'Home' | 'End';
export const TREE_KEYS: readonly TreeKey[] = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'];

/** Para onde vai o foco e como ficam os ramos depois de uma tecla. `focusId` repete o atual quando a tecla não muda nada. */
export function navigate(rows: readonly OrganRow[], focusId: string, key: TreeKey, expanded: ReadonlySet<string>): { focusId: string; expanded: ReadonlySet<string> } {
  const index = rows.findIndex((row) => row.node.id === focusId);
  const row = rows[index];
  if (!row) return { focusId: rows[0]?.node.id ?? focusId, expanded };
  const at = (position: number) => rows[Math.min(Math.max(position, 0), rows.length - 1)]!.node.id;
  switch (key) {
    case 'ArrowDown': return { focusId: at(index + 1), expanded };
    case 'ArrowUp': return { focusId: at(index - 1), expanded };
    case 'Home': return { focusId: at(0), expanded };
    case 'End': return { focusId: at(rows.length - 1), expanded };
    case 'ArrowRight':
      if (row.hasChildren && !row.expanded) return { focusId, expanded: new Set([...expanded, focusId]) };
      return { focusId: row.expanded ? at(index + 1) : focusId, expanded };
    case 'ArrowLeft': {
      if (row.expanded) return { focusId, expanded: new Set([...expanded].filter((id) => id !== focusId)) };
      const parent = rows.find((candidate) => candidate.node.id === row.node.parentId);
      return { focusId: parent?.node.id ?? focusId, expanded };
    }
  }
}

/** Texto das contagens de uma linha: "2 subordinados · 5 processos"; sem subordinados nem processos, vazio. */
export function organCounts(node: Pick<LawOrganNode, 'subordinates' | 'processes'>): string {
  const parts = [`${node.subordinates} ${node.subordinates === 1 ? 'subordinado' : 'subordinados'}`];
  if (node.processes !== null) parts.push(`${node.processes} ${node.processes === 1 ? 'processo' : 'processos'}`);
  return parts.join(' · ');
}
