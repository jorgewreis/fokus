import { describe, expect, it } from 'vitest';
import { canSearchTasks, cnjQuery, freeSearches, matchesCommand, paletteLinks, processHref, taskCodeQuery, taskHref } from './command-palette-model';
import { visibleModules } from './modules';

const reader = ['work.read', 'work.create', 'process.read'];

describe('paletteLinks', () => {
  it('offers only the screens and actions the profile sees in the rail', () => {
    const { go, create } = paletteLinks(visibleModules(reader));
    const hrefs = go.map((link) => link.href);
    expect(hrefs).toContain('/expedicoes/relatorios');
    expect(hrefs).toContain('/processos/acervo');
    expect(hrefs).not.toContain('/expedicoes/configuracao/modelos');
    expect(hrefs).not.toContain('/sistema/auditoria');
    expect(create.map((link) => link.label)).toEqual(['Nova expedição']);
  });

  it('keeps one entry per address and a unique value even for repeated labels', () => {
    const { go } = paletteLinks(visibleModules(reader));
    expect(new Set(go.map((link) => link.href)).size).toBe(go.length);
    const panels = go.filter((link) => link.label === 'Painel');
    expect(panels.length).toBeGreaterThan(1);
    expect(new Set(panels.map((link) => link.value)).size).toBe(panels.length);
  });

  it('leaves out modules the unit plan does not include', () => {
    const locks = new Map([['processos', 'fora do plano'] as const]);
    const { go } = paletteLinks(visibleModules(reader, { enabled: false }, locks));
    expect(go.some((link) => link.href.startsWith('/processos'))).toBe(false);
    expect(go.some((link) => link.href.startsWith('/expedicoes'))).toBe(true);
  });
});

describe('taskCodeQuery', () => {
  it('reads short task codes in the forms people type', () => {
    expect(taskCodeQuery('TAR-091234')).toBe('TAR-091234');
    expect(taskCodeQuery(' tar 091234 ')).toBe('TAR-091234');
    expect(taskCodeQuery('tar091234')).toBe('TAR-091234');
  });

  it('waits for three digits and ignores other prefixes', () => {
    expect(taskCodeQuery('TAR-09')).toBeNull();
    expect(taskCodeQuery('EXP-091234')).toBeNull();
    expect(taskCodeQuery('relatórios')).toBeNull();
  });
});

describe('cnjQuery', () => {
  it('accepts a valid CNJ with or without the mask and returns it formatted', () => {
    expect(cnjQuery('0000001-59.2026.8.05.0001')).toBe('0000001-59.2026.8.05.0001');
    expect(cnjQuery('00000015920268050001')).toBe('0000001-59.2026.8.05.0001');
  });

  it('rejects a wrong check digit or an incomplete number', () => {
    expect(cnjQuery('0000001-58.2026.8.05.0001')).toBeNull();
    expect(cnjQuery('0000001-59.2026')).toBeNull();
  });
});

describe('addresses and free search', () => {
  it('builds the addresses the screens read', () => {
    expect(processHref('0000001-59.2026.8.05.0001')).toBe('/processos/acervo?cnj=0000001-59.2026.8.05.0001');
    expect(taskHref('TAR-091234', 'task 1')).toBe('/expedicoes/tarefas?q=TAR-091234&abrir=task%201');
  });

  it('searches tasks only for readers and within the length the API accepts', () => {
    expect(canSearchTasks('of', reader)).toBe(true);
    expect(canSearchTasks('o', reader)).toBe(false);
    expect(canSearchTasks('ofício', ['process.read'])).toBe(false);
    expect(canSearchTasks('x'.repeat(101), reader)).toBe(false);
  });

  it('matches commands by the words typed, with or without accents, and not by loose letters', () => {
    expect(matchesCommand('Gestão de Expedições Relatórios /expedicoes/relatorios', 'relatorio')).toBe(1);
    expect(matchesCommand('tema Escuro', 'modo escuro', ['tema', 'modo', 'dark'])).toBe(1);
    expect(matchesCommand('Site antigo · Cartório Cartas Expedidas /legado/cartas', 'Ana')).toBe(0);
  });

  it('searches text only in the screens the profile opens and the plan includes (REI-891)', () => {
    const places = (permissions: string[], locks = new Map<string, string>(), text = 'ana & cia') =>
      freeSearches(text, permissions, visibleModules(permissions, { enabled: false }, locks)).map((search) => search.href);
    expect(places(['work.read', 'process.read', 'person.read'])).toEqual(['/processos/acervo?q=ana%20%26%20cia', '/pessoas/lista?q=ana%20%26%20cia', '/expedicoes/tarefas?q=ana%20%26%20cia']);
    expect(places(['process.read'])).toEqual(['/processos/acervo?q=ana%20%26%20cia']);
    expect(places(['process.read', 'person.read'], new Map([['pessoas', 'fora do plano']]))).toEqual(['/processos/acervo?q=ana%20%26%20cia']);
    expect(places(['process.read'], undefined, 'a')).toEqual([]);
    // CPF não vai ao endereço: só a tela de contatos, sem o texto.
    expect(places(['work.read', 'process.read', 'person.read'], undefined, '529.982.247-25')).toEqual(['/pessoas/lista']);
    expect(places(['work.read', 'process.read'], undefined, '52998224725')).toEqual([]);
  });
});
