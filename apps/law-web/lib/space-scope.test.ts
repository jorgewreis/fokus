import { describe, expect, it } from 'vitest';
import { groupKey, taskRowKey } from '../app/tasks/format';
import { isAllSpaces, mergeByCode, readsBySpace, spaceBase, spaceScopeLabel } from './space-scope';

describe('escopo de todos os espaços da unidade (REI-830)', () => {
  it('reconhece o espaço reservado e monta o caminho da API', () => {
    expect(isAllSpaces('all')).toBe(true);
    expect(isAllSpaces('space-1')).toBe(false);
    expect(spaceBase('all')).toBe('/workspaces/all');
    expect(spaceBase('espaço/1')).toBe('/workspaces/espa%C3%A7o%2F1');
  });

  it('escreve o escopo dos indicadores', () => {
    expect(spaceScopeLabel(1)).toBe('Único espaço da unidade');
    expect(spaceScopeLabel(3)).toBe('Todos os espaços da unidade · 3 espaços');
  });

  it('junta os catálogos pelo código, ficando com o primeiro nome', () => {
    expect(mergeByCode([[{ code: 'a', name: 'A1' }, { code: 'b', name: 'B' }], undefined, [{ code: 'a', name: 'A2' }, { code: 'c', name: 'C' }]]))
      .toEqual([{ code: 'a', name: 'A1' }, { code: 'b', name: 'B' }, { code: 'c', name: 'C' }]);
  });

  it('marca cada aviso como lido no próprio espaço quando a lista tem todos', () => {
    const items = [{ key: 'k1', spaceId: 's1' }, { key: 'k2', spaceId: 's2' }, { key: 'k3', spaceId: 's1' }];
    expect([...readsBySpace(items, 'all')]).toEqual([['s1', ['k1', 'k3']], ['s2', ['k2']]]);
    // Num espaço só, a lista manda: o mesmo comportamento de antes.
    expect([...readsBySpace(items, 's9')]).toEqual([['s9', ['k1', 'k2', 'k3']]]);
  });

  it('separa tarefas e grupos pelo espaço só no agregado', () => {
    expect(taskRowKey({ id: 't1', spaceId: 's1' }, false)).toBe('t1');
    expect(taskRowKey({ id: 't1', spaceId: 's1' }, true)).toBe('s1/t1');
    expect(groupKey(null)).toBe('standalone');
    expect(groupKey('e1')).toBe('e1');
    expect(groupKey(null, 's2')).toBe('s2/standalone');
    expect(groupKey('e1', 's2')).toBe('s2/e1');
  });
});
