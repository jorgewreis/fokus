import { describe, expect, it } from 'vitest';
import { isCurrentLink, landingPath, lawModules, moduleForPath, visibleModules } from './modules';

const expedicoes = lawModules.find((module) => module.id === 'expedicoes')!;
const link = (label: string) => expedicoes.items.find((item) => item.label === label)!;

describe('menu lateral por módulo', () => {
  it('names the four sections as the approved plan does', () => {
    expect(lawModules.map((module) => module.name)).toEqual(['Gestão de Expedições', 'Gestão de Processos', 'Gestão de Pessoas', 'Gestão do Sistema']);
  });

  it('shows only the modules and items the profile may open', () => {
    const modules = visibleModules(['work.read', 'process.read']);
    expect(modules.map((module) => module.id)).toEqual(['expedicoes', 'processos', 'sistema']);
    expect(modules[0]!.settings).toEqual([]);
    expect(modules[0]!.action).toBeUndefined();
    expect(modules[2]!.items.map((item) => item.label)).toEqual(['Usuários e permissões']);
  });

  it('finds the module of a route', () => {
    expect(moduleForPath('/expedicoes/configuracao/modelos')).toBe('expedicoes');
    expect(moduleForPath('/processos')).toBe('processos');
    expect(moduleForPath('/sistema/auditoria')).toBe('sistema');
    expect(moduleForPath('/processosx')).toBeNull();
    expect(moduleForPath('/')).toBeNull();
  });

  it('lights one item at a time', () => {
    expect(isCurrentLink('/expedicoes', link('Painel'))).toBe(true);
    expect(isCurrentLink('/expedicoes/tarefas', link('Painel'))).toBe(false);
    expect(isCurrentLink('/expedicoes/tarefas', link('Tarefas e expedições'))).toBe(true);
    expect(isCurrentLink('/expedicoes/tarefas', link('Quadro'))).toBe(false);
    expect(isCurrentLink('/expedicoes/relatorios', link('Relatórios'))).toBe(true);
  });

  it('shows Contatos e partes to readers and Nova pessoa only to who manages the registry (REI-701)', () => {
    const reader = visibleModules(['person.read']).find((module) => module.id === 'pessoas');
    expect(reader?.items.map((item) => item.label)).toEqual(['Painel', 'Contatos e partes']);
    expect(reader?.action).toBeUndefined();
    const manager = visibleModules(['person.read', 'person.manage']).find((module) => module.id === 'pessoas');
    expect(manager?.action?.href).toBe('/pessoas/lista?nova=pessoa');
  });

  it('opens the panel of the first business module the profile may use', () => {
    expect(landingPath(['work.read', 'process.read'])).toBe('/expedicoes');
    expect(landingPath(['process.read'])).toBe('/processos');
    expect(landingPath(['person.read'])).toBe('/pessoas');
    expect(landingPath([])).toBe('/expedicoes');
  });
});
