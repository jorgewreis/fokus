'use client';

import { isLawOrganStructure, type LawOrganStructure } from '@fokus/contracts';
import { Button, LoadingState } from '@fokus/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent } from 'react';
import { lawGet } from '../../lib/law-api';
import { lawQueryKey } from '../../lib/law-query';
import { initialExpanded, navigate, organCounts, TREE_KEYS, visibleRows, type OrganRow, type TreeKey } from './organ-tree-model';

/**
 * Aba Estrutura da ficha do órgão (REI-799, modelo B): a árvore recuada do órgão de nível mais alto até o último
 * subordinado, com o órgão aberto destacado. Padrão tree view do WAI-ARIA: um só item no Tab (roving tabindex), setas
 * para andar, abrir e recolher ramos, Home e End, Enter para abrir a ficha do órgão. Os ramos também abrem e recolhem
 * pelo clique no triângulo. Cada linha traz só a razão social; os totais, só os do órgão aberto (Jorge, 28/12/2026).
 */
export function OrganStructurePanel({ personId, canManage, onOpen, onAddSubordinate, onChangeParent }: {
  personId: string;
  canManage: boolean;
  onOpen: (personId: string) => void;
  onAddSubordinate: () => void;
  onChangeParent: () => void;
}) {
  // A estrutura é lida a cada abertura da aba: ela muda por outras fichas, e nenhuma cópia velha deve ser mostrada.
  const path = `/people/${encodeURIComponent(personId)}/structure`;
  const structure = useQuery({
    queryKey: lawQueryKey(path),
    queryFn: ({ signal }) => lawGet<LawOrganStructure>(path, isLawOrganStructure, { signal }),
    gcTime: 0, refetchOnWindowFocus: false,
  });
  return (
    <section className="people-structure" aria-label="Estrutura de órgãos">
      <div className="people-structure__head">
        <p className="panel-note">Órgãos acima e abaixo desta pessoa jurídica. Use as setas para andar pela árvore e Enter para abrir a ficha do órgão.</p>
        {canManage && (
          <div className="people-structure__actions">
            <Button action="add" onClick={onAddSubordinate}>Adicionar subordinado</Button>
            <Button action="edit" onClick={onChangeParent}>Mudar órgão superior</Button>
          </div>
        )}
      </div>
      {structure.isPending && <LoadingState variant="lines" label="Carregando a estrutura…" count={4} />}
      {structure.isError && <p className="panel-error" role="alert">Não foi possível carregar a estrutura de órgãos. Tente de novo em instantes.</p>}
      {structure.data && <OrganTree structure={structure.data} onOpen={onOpen} />}
    </section>
  );
}

function OrganTree({ structure, onOpen }: { structure: LawOrganStructure; onOpen: (personId: string) => void }) {
  const { currentId, nodes } = structure;
  // Até a pessoa mexer, vale o estado inicial (ramo do órgão atual aberto); depois, o que ela abriu e recolheu.
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const expanded = chosen ?? initialExpanded(nodes, currentId);
  const rows = visibleRows(nodes, expanded);
  const [focused, setFocused] = useState(currentId);
  const focusId = rows.some((row) => row.node.id === focused) ? focused : currentId;
  const tree = useRef<HTMLDivElement>(null);
  const focusRow = (id: string) => {
    setFocused(id);
    requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>(`[data-organ-id="${CSS.escape(id)}"]`)?.focus());
  };

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id); else next.add(id);
    setChosen(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: OrganRow) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (row.node.id !== currentId) onOpen(row.node.id);
      return;
    }
    if (!TREE_KEYS.includes(event.key as TreeKey)) return;
    event.preventDefault();
    const next = navigate(rows, row.node.id, event.key as TreeKey, expanded);
    if (next.expanded !== expanded) setChosen(next.expanded);
    focusRow(next.focusId);
  };

  const alone = nodes.length === 1;
  return (
    <>
      <div ref={tree} role="tree" aria-label="Estrutura de órgãos" className="people-tree">
        {rows.map((row) => {
          const { node } = row;
          const current = node.id === currentId;
          return (
            <div key={node.id} role="treeitem" data-organ-id={node.id} className={`people-tree__row${current ? ' people-tree__row--current' : ''}`}
              aria-level={node.level} aria-posinset={row.position} aria-setsize={row.siblings}
              aria-expanded={row.hasChildren ? row.expanded : undefined} aria-selected={current}
              tabIndex={node.id === focusId ? 0 : -1} style={{ paddingInlineStart: `${(node.level - 1) * 20 + 8}px` }}
              onFocus={() => setFocused(node.id)} onKeyDown={(event) => onKeyDown(event, row)}
              onClick={() => { focusRow(node.id); if (!current) onOpen(node.id); }}>
              <span className={`people-tree__chevron${row.hasChildren ? '' : ' people-tree__chevron--leaf'}`} aria-hidden="true"
                onClick={(event) => { if (row.hasChildren) { event.stopPropagation(); toggle(node.id); focusRow(node.id); } }}>
                {row.hasChildren ? (row.expanded ? '▾' : '▸') : ''}
              </span>
              <span className="people-tree__name" title={node.fullName}>{node.fullName}</span>
              {current && (
                <span className="people-tree__detail">
                  <span className="people-tree__counts">{organCounts(node)}</span>
                  <span className="people-tree__here">você está aqui</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {alone && <p className="panel-note">Este órgão ainda não tem órgão superior nem subordinados.</p>}
      {structure.truncated && <p className="panel-note" role="status">A estrutura é muito grande e foi mostrada só até onde coube. Abra a ficha de um órgão do ramo para ver o restante.</p>}
    </>
  );
}
