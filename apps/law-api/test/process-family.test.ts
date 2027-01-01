import { describe, expect, it } from 'vitest';
import { descendantsOf, familyOf, linkKindsFor, processPhase, suggestsLink, type ProcessLink } from '../src/process-family.js';

const link = (source: string, target: string, kind: ProcessLink['kind'] = 'succession'): ProcessLink => ({ id: `${source}>${target}`, source, target, kind, reason: null, since: '2026-12-31T12:00:00.000Z' });
const links = [link('flagrante', 'inquerito'), link('inquerito', 'acao'), link('inquerito', 'outra'), link('acao', 'desmembrado', 'severance'), link('protetiva', 'inquerito', 'support')];
const everyone = new Set(links.flatMap(({ source, target }) => [source, target]));
const shown = (current: string, readable: ReadonlySet<string> = everyone) => familyOf(current, links, readable).map((member) => `${member.relation}:${member.processId}`);

describe('família do processo', () => {
  it('mostra as origens na ordem dos fatos, o que saiu dele, os de mesma origem e os de apoio', () => {
    expect(shown('acao')).toEqual(['origin:flagrante', 'origin:inquerito', 'current:acao', 'severed:desmembrado', 'sibling:outra', 'support:protetiva']);
    expect(shown('flagrante')).toEqual(['current:flagrante', 'result:inquerito', 'result:acao', 'result:outra', 'severed:desmembrado']);
    expect(shown('desmembrado')).toEqual(['origin:flagrante', 'origin:inquerito', 'severed_from:acao', 'current:desmembrado', 'sibling:outra', 'support:protetiva']);
    expect(shown('protetiva')).toEqual(['current:protetiva', 'supported:inquerito']);
  });
  it('para no processo que o perfil não abre: o que está além dele não aparece', () => {
    expect(shown('acao', new Set(['acao', 'flagrante', 'protetiva', 'outra']))).toEqual(['origin:inquerito', 'current:acao', 'severed:desmembrado']);
  });
  it('acha o círculo que uma ligação nova fecharia', () => {
    expect([...descendantsOf('inquerito', links)].sort()).toEqual(['acao', 'desmembrado', 'outra']);
    expect(descendantsOf('x', [link('x', 'y'), link('y', 'x')])).toEqual(new Set(['y', 'x']));
  });
});

describe('fase pela classe', () => {
  it('vai do flagrante à execução, e a protetiva é de apoio', () => {
    expect([[280, 277, 268], [279, 277, 268], [278, 277, 268], [283, 281, 268], [386, 385, 268], [1268, 308, 268], [1464, 1459, 547], [7, 2], []].map(processPhase)).toEqual([1, 2, 2, 3, 4, 0, 3, null, null]);
  });
  it('o tipo da ligação sai do par: nada vem da fase posterior, e a protetiva é sempre de apoio', () => {
    const [inquiry, action, protective, unknown] = [[279, 277], [283, 281], [1268], []];
    expect(linkKindsFor(inquiry!, action!)).toEqual(['succession']);
    expect(linkKindsFor(action!, inquiry!)).toEqual([]);
    expect([linkKindsFor(protective!, action!), linkKindsFor(action!, protective!)]).toEqual([['support'], ['support']]);
    expect([linkKindsFor(inquiry!, inquiry!), linkKindsFor(unknown!, action!), linkKindsFor(action!, unknown!)]).toEqual(Array(3).fill(['support', 'succession']));
  });
  it('sugere só da fase anterior para a seguinte, ou o de apoio', () => {
    const [arrest, inquiry, action, protective] = [[280], [279, 277], [283, 281], [1268]];
    expect([suggestsLink(arrest!, inquiry!), suggestsLink(inquiry!, action!), suggestsLink(protective!, arrest!)]).toEqual([true, true, true]);
    expect([suggestsLink(action!, inquiry!), suggestsLink(inquiry!, inquiry!), suggestsLink(inquiry!, protective!), suggestsLink([7, 2], action!), suggestsLink(inquiry!, [])]).toEqual([false, false, false, false, false]);
  });
});
