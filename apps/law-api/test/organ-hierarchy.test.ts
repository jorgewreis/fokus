import { describe, expect, it } from 'vitest';
import {
  isLawOrganStructure, isLawPeopleListPage, isLawPerson, isLawPersonListItem, isLawPersonRegistration, isLawPersonUpdate,
  LAW_ORGAN_MAX_DEPTH, type LawOrganNode,
} from '@fokus/contracts';
import { abbreviateOrganName, joinOrganPath, orderOrganNodes, organDepthFits, organName, ORGAN_REFUSAL_CODES } from '../src/organ-hierarchy.js';

const node = (id: string, parentId: string | null, level: number, name: string): LawOrganNode =>
  ({ id, parentId, level, fullName: name, tradeName: null, subordinates: 0, processes: null });

describe('nomes e caminhos dos órgãos (REI-799)', () => {
  it('usa o nome fantasia quando há, senão a razão social', () => {
    expect(organName({ fullName: 'Departamento de Polícia Metropolitana', tradeName: 'DPM' })).toBe('DPM');
    expect(organName({ fullName: 'Polícia Civil', tradeName: null })).toBe('Polícia Civil');
    expect(organName({ fullName: 'Polícia Civil', tradeName: '  ' })).toBe('Polícia Civil');
  });

  it('abrevia só o nome que passa do limite e junta o caminho do mais alto ao mais baixo', () => {
    expect(abbreviateOrganName('1ª DT')).toBe('1ª DT');
    expect(abbreviateOrganName('Superintendência de Polícia Técnica Científica do Estado')).toBe('Superintendência de Polícia Téc…');
    expect(abbreviateOrganName('Superintendência de Polícia Técnica Científica do Estado')).toHaveLength(32);
    expect(joinOrganPath([
      { fullName: 'Polícia Civil', tradeName: null }, { fullName: 'Departamento', tradeName: 'DPM' }, { fullName: 'Delegacia', tradeName: '1ª DT' },
    ])).toBe('Polícia Civil › DPM › 1ª DT');
  });

  it('cabe no teto de 6 níveis só quando o superior, o órgão e o seu ramo somam até 6', () => {
    expect(LAW_ORGAN_MAX_DEPTH).toBe(6);
    expect(organDepthFits(5, 0)).toBe(true);
    expect(organDepthFits(6, 0)).toBe(false);
    expect(organDepthFits(3, 2)).toBe(true);
    expect(organDepthFits(3, 3)).toBe(false);
    expect(organDepthFits(0, 5)).toBe(true);
  });

  it('dá um código próprio a cada recusa', () => {
    expect(new Set(Object.values(ORGAN_REFUSAL_CODES)).size).toBe(Object.keys(ORGAN_REFUSAL_CODES).length);
    expect(ORGAN_REFUSAL_CODES.cycle).toBe('organ_cycle');
    expect(ORGAN_REFUSAL_CODES.depth).toBe('organ_too_deep');
  });

  it('ordena a árvore em profundidade, cada nível em ordem alfabética, e descarta linhas sem caminho até a raiz', () => {
    const ordered = orderOrganNodes('r', [
      node('c2', 'b', 3, 'Zeta'), node('b', 'r', 2, 'Bravo'), node('a', 'r', 2, 'álfa'), node('c1', 'b', 3, 'Alfa II'),
      node('orphan', 'ghost', 3, 'Órfã'), node('r', null, 1, 'Raiz'),
    ]);
    expect(ordered.map((item) => item.id)).toEqual(['r', 'a', 'b', 'c1', 'c2']);
  });
});

describe('contrato do órgão superior (REI-799)', () => {
  it('aceita parentId no cadastro e na edição, texto ou nulo, e recusa vazio e tipo errado', () => {
    expect(isLawPersonRegistration({ nature: 'legal', fullName: 'Delegacia', parentId: 'abc' })).toBe(true);
    expect(isLawPersonRegistration({ nature: 'legal', fullName: 'Delegacia', parentId: null })).toBe(true);
    expect(isLawPersonUpdate({ parentId: null })).toBe(true);
    expect(isLawPersonUpdate({ parentId: '' })).toBe(false);
    expect(isLawPersonUpdate({ parentId: 7 })).toBe(false);
    expect(isLawPersonUpdate({ parentId: 'x'.repeat(65) })).toBe(false);
  });

  it('aceita a pessoa e a linha da lista com ou sem o órgão superior', () => {
    const person = {
      organizationId: 'o', unitId: 'u', id: 'p', nature: 'legal', fullName: 'Delegacia', tradeName: null, birthDate: null, birthplace: null,
      createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z',
    };
    expect(isLawPerson(person)).toBe(true);
    expect(isLawPerson({ ...person, parentId: 'sup' })).toBe(true);
    expect(isLawPerson({ ...person, parentId: '' })).toBe(false);
    const item = { ...person, parentId: 'sup', document: null, city: null, parentPath: 'Polícia Civil › DPM' };
    expect(isLawPersonListItem(item)).toBe(true);
    expect(isLawPersonListItem({ ...item, parentPath: '' })).toBe(false);
    expect(isLawPeopleListPage({ people: [{ ...person, document: null, city: null }], nextCursor: null })).toBe(true);
  });

  it('valida a árvore devolvida pela ficha', () => {
    const structure = {
      currentId: 'b', rootId: 'a', truncated: false,
      nodes: [
        { id: 'a', parentId: null, level: 1, fullName: 'Polícia Civil', tradeName: null, subordinates: 1, processes: 2 },
        { id: 'b', parentId: 'a', level: 2, fullName: 'Departamento', tradeName: 'DPM', subordinates: 0, processes: null },
      ],
    };
    expect(isLawOrganStructure(structure)).toBe(true);
    expect(isLawOrganStructure({ ...structure, nodes: [{ ...structure.nodes[0], level: 7 }] })).toBe(false);
    expect(isLawOrganStructure({ ...structure, nodes: [{ ...structure.nodes[0], subordinates: -1 }] })).toBe(false);
    expect(isLawOrganStructure({ ...structure, truncated: 'sim' })).toBe(false);
    expect(isLawOrganStructure({ ...structure, extra: true })).toBe(false);
  });
});
