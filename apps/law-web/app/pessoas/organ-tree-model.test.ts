import { describe, expect, it } from 'vitest';
import type { LawOrganNode } from '@fokus/contracts';
import { initialExpanded, navigate, organCounts, visibleRows } from './organ-tree-model';

const node = (id: string, parentId: string | null, level: number, subordinates = 0): LawOrganNode =>
  ({ id, parentId, level, fullName: id.toUpperCase(), tradeName: null, subordinates, processes: null });
// pc ─ dpm ─ dt1, dt2
//    └ sspt ─ lab
const nodes = [node('pc', null, 1, 2), node('dpm', 'pc', 2, 2), node('dt1', 'dpm', 3), node('dt2', 'dpm', 3), node('sspt', 'pc', 2, 1), node('lab', 'sspt', 3)];

describe('árvore de órgãos da ficha (REI-799)', () => {
  it('abre expandido o ramo do órgão aberto e recolhe os demais', () => {
    const open = initialExpanded(nodes, 'dt2');
    expect([...open].sort()).toEqual(['dpm', 'dt2', 'pc']);
    expect(visibleRows(nodes, open).map((row) => row.node.id)).toEqual(['pc', 'dpm', 'dt1', 'dt2', 'sspt']);
  });

  it('marca nível, posição entre irmãos e se o ramo está aberto', () => {
    const rows = visibleRows(nodes, new Set(['pc', 'dpm']));
    expect(rows.map((row) => [row.node.id, row.node.level, row.position, row.siblings, row.hasChildren, row.expanded]))
      .toEqual([['pc', 1, 1, 1, true, true], ['dpm', 2, 1, 2, true, true], ['dt1', 3, 1, 2, false, false], ['dt2', 3, 2, 2, false, false], ['sspt', 2, 2, 2, true, false]]);
  });

  it('desce e sobe pelas linhas visíveis, sem passar das pontas, e vai ao começo e ao fim', () => {
    const rows = visibleRows(nodes, new Set(['pc']));
    const none = new Set(['pc']);
    expect(navigate(rows, 'pc', 'ArrowDown', none).focusId).toBe('dpm');
    expect(navigate(rows, 'dpm', 'ArrowDown', none).focusId).toBe('sspt');
    expect(navigate(rows, 'sspt', 'ArrowDown', none).focusId).toBe('sspt');
    expect(navigate(rows, 'pc', 'ArrowUp', none).focusId).toBe('pc');
    expect(navigate(rows, 'sspt', 'Home', none).focusId).toBe('pc');
    expect(navigate(rows, 'pc', 'End', none).focusId).toBe('sspt');
  });

  it('a seta para a direita abre o ramo e depois entra nele; a da esquerda fecha e depois sobe ao pai', () => {
    let expanded: ReadonlySet<string> = new Set(['pc']);
    let rows = visibleRows(nodes, expanded);
    const opened = navigate(rows, 'dpm', 'ArrowRight', expanded);
    expect(opened.focusId).toBe('dpm');
    expect(opened.expanded.has('dpm')).toBe(true);
    expanded = opened.expanded;
    rows = visibleRows(nodes, expanded);
    expect(navigate(rows, 'dpm', 'ArrowRight', expanded).focusId).toBe('dt1');
    expect(navigate(rows, 'dt1', 'ArrowRight', expanded)).toMatchObject({ focusId: 'dt1' });
    expect(navigate(rows, 'dt1', 'ArrowLeft', expanded).focusId).toBe('dpm');
    const closed = navigate(rows, 'dpm', 'ArrowLeft', expanded);
    expect(closed.focusId).toBe('dpm');
    expect(closed.expanded.has('dpm')).toBe(false);
    expect(navigate(visibleRows(nodes, closed.expanded), 'dpm', 'ArrowLeft', closed.expanded).focusId).toBe('pc');
    expect(navigate(rows, 'pc', 'ArrowLeft', new Set()).focusId).toBe('pc');
  });

  it('volta ao primeiro órgão se o foco estava numa linha que sumiu', () => {
    const rows = visibleRows(nodes, new Set());
    expect(navigate(rows, 'dt1', 'ArrowDown', new Set()).focusId).toBe('pc');
  });

  it('conta subordinados diretos e, quando o perfil lê processos, os processos', () => {
    expect(organCounts({ subordinates: 1, processes: null })).toBe('1 subordinado');
    expect(organCounts({ subordinates: 0, processes: 1 })).toBe('0 subordinados · 1 processo');
    expect(organCounts({ subordinates: 3, processes: 12 })).toBe('3 subordinados · 12 processos');
  });
});
