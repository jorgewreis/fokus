import { describe, expect, it } from 'vitest';
import { breadcrumb, isCurrentLink, landingPath, lawModules, lockedModules, moduleForPath, moduleHome, visibleModules, type PlanAvailability } from './modules';

const expedicoes = lawModules.find((module) => module.id === 'expedicoes')!;
const link = (label: string) => expedicoes.items.find((item) => item.label === label)!;

describe('menu lateral por módulo', () => {
  it('names the four sections as the approved plan does, after the Início', () => {
    expect(lawModules.filter((module) => !module.legacyOnly && module.id !== 'inicio').map((module) => module.name)).toEqual(['Gestão de Expedições', 'Gestão de Processos', 'Gestão de Contatos', 'Gestão do Sistema']);
  });

  it('shows only the modules and items the profile may open', () => {
    const modules = visibleModules(['work.read', 'process.read']);
    expect(modules.map((module) => module.id)).toEqual(['inicio', 'expedicoes', 'processos', 'sistema']);
    expect(modules[1]!.settings).toEqual([]);
    expect(modules[1]!.action).toBeUndefined();
  });

  it('opens Gestão do Sistema on Usuários, without a Painel, with Agenda and Unidade for any reader (REI-712, REI-716, REI-720)', () => {
    const sistema = (permissions: string[]) => visibleModules(permissions).find((module) => module.id === 'sistema');
    expect(sistema(['profiles.read', 'audit.read'])?.items.map((item) => item.label)).toEqual(['Usuários', 'Perfis', 'Painéis da ficha', 'Agenda', 'Unidade', 'Notificações', 'Auditoria']);
    expect(moduleHome(sistema(['profiles.read', 'audit.read'])!)).toBe('/sistema/usuarios');
    expect(sistema(['audit.read'])?.items.map((item) => item.label)).toEqual(['Agenda', 'Unidade', 'Notificações', 'Auditoria']);
    expect(moduleHome(sistema(['audit.read'])!)).toBe('/sistema/agenda');
    expect(sistema(['work.read'])?.items.map((item) => item.label)).toEqual(['Agenda', 'Unidade', 'Notificações']);
    expect(moduleHome(sistema(['work.read'])!)).toBe('/sistema/agenda');
    expect(sistema(['subscription.read'])?.items.map((item) => item.label)).toEqual(['Assinatura']);
    // Integrações (REI-843) é de quem administra a unidade: só com unit.policies.manage, o menu tem só ela.
    expect(sistema(['unit.policies.manage'])?.items.map((item) => item.label)).toEqual(['Integrações']);
    // Setores fica entre Unidade e Assinatura e só aparece a quem gerencia os setores.
    expect(sistema(['work.read', 'process.catalog.manage', 'subscription.read'])?.items.map((item) => item.label)).toEqual(['Agenda', 'Unidade', 'Notificações', 'Setores', 'Assinatura']);
  });

  it('finds the module of a route', () => {
    expect(moduleForPath('/expedicoes/configuracao/modelos')).toBe('expedicoes');
    expect(moduleForPath('/processos')).toBe('processos');
    expect(moduleForPath('/sistema/auditoria')).toBe('sistema');
    expect(moduleForPath('/processosx')).toBeNull();
    expect(moduleForPath('/')).toBe('inicio');
  });

  it('opens the Início to any reader of a module and to nobody else', () => {
    expect(visibleModules(['person.read']).map((module) => module.id)).toContain('inicio');
    expect(visibleModules(['profiles.read']).map((module) => module.id)).toContain('inicio');
    expect(visibleModules(['audit.read']).map((module) => module.id)).toContain('inicio');
    expect(visibleModules(['unit.policies.manage']).map((module) => module.id)).not.toContain('inicio');
    expect(visibleModules([]).map((module) => module.id)).not.toContain('inicio');
  });

  it('lights one item at a time', () => {
    expect(isCurrentLink('/expedicoes', link('Painel'))).toBe(true);
    expect(isCurrentLink('/expedicoes/tarefas', link('Painel'))).toBe(false);
    expect(isCurrentLink('/expedicoes/tarefas', link('Tarefas e expedições'))).toBe(true);
    expect(isCurrentLink('/expedicoes/tarefas', link('Quadro'))).toBe(false);
    expect(isCurrentLink('/expedicoes/relatorios', link('Relatórios'))).toBe(true);
  });

  it('shows Contatos to readers and Nova pessoa only to who manages the registry (REI-701)', () => {
    const reader = visibleModules(['person.read']).find((module) => module.id === 'pessoas');
    expect(reader?.items.map((item) => item.label)).toEqual(['Painel', 'Contatos']);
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

  it('hides Antigo unless the old site is configured', () => {
    expect(visibleModules(['work.read']).map((module) => module.id)).not.toContain('antigo');
  });

  it('groups every old page under Antigo, in the order of the old menu', () => {
    const antigo = visibleModules(['work.read'], { enabled: true }).find((module) => module.id === 'antigo')!;
    expect([...new Set(antigo.items.map((item) => item.group))]).toEqual(['Cartório', 'Gabinete', 'Sala de Audiências', 'Estudantes']);
    expect(antigo.items[0]).toEqual({ href: '/legado/cartasexpedidas', label: 'Cartas Expedidas', group: 'Cartório' });
    expect(antigo.footer).toBeUndefined();
  });

  it('shows only the old pages the site allows when it sends the list', () => {
    const antigo = visibleModules(['work.read'], { enabled: true, allowedKeys: new Set(['salapauta']) }).find((module) => module.id === 'antigo');
    expect(antigo?.items.map((item) => item.label)).toEqual(['Pauta de Audiências']);
    expect(visibleModules(['work.read'], { enabled: true, allowedKeys: new Set() }).map((module) => module.id)).not.toContain('antigo');
  });

  it('offers nothing, not even Antigo, to a profile without permissions', () => {
    expect(visibleModules([], { enabled: true }).map((module) => module.id)).not.toContain('antigo');
  });

  it('lights Antigo on an old page and never lands there', () => {
    expect(moduleForPath('/legado/guias')).toBe('antigo');
    expect(landingPath([])).toBe('/expedicoes');
  });
});

describe('menu por plano da unidade (REI-726)', () => {
  const plan = (modules: Array<{ code: string; status: string }>, status = 'active'): PlanAvailability => ({
    planName: 'Gestão de Expedientes', status, modules,
    offers: { expedicoes: ['Cartório Criminal', 'Cartório Cível'], tarefas: ['Advocacia'], contatos: [] },
  });

  it('marks as locked the module the plan does not include and names the plans that do', () => {
    const locks = lockedModules(plan([{ code: 'processos', status: 'active' }, { code: 'contatos', status: 'active' }]));
    expect([...locks.keys()]).toEqual(['expedicoes']);
    expect(locks.get('expedicoes')).toBe('Este módulo não faz parte do plano Gestão de Expedientes. Está disponível no plano Cartório Criminal, Cartório Cível ou Advocacia ou por contratação pelo painel administrativo.');
  });
  it('treats Tarefas as part of Expedições and a suspended module as locked with another notice', () => {
    expect(lockedModules(plan([{ code: 'processos', status: 'active' }, { code: 'tarefas', status: 'active' }])).has('expedicoes')).toBe(false);
    const locks = lockedModules(plan([{ code: 'processos', status: 'suspended' }, { code: 'contatos', status: 'expired' }, { code: 'expedicoes', status: 'active' }]));
    expect(locks.get('processos')).toContain('suspenso');
    expect(locks.get('pessoas')).toContain('vencido');
  });
  it('locks Expedições too when Processos is out of the plan, because it depends on Processos (REI-703)', () => {
    const locks = lockedModules(plan([{ code: 'contatos', status: 'active' }, { code: 'expedicoes', status: 'active' }]));
    expect([...locks.keys()].sort()).toEqual(['expedicoes', 'processos']);
    expect(locks.get('expedicoes')).toContain('depende do módulo Processos');
  });
  it('locks nothing without data from the Cloud or with the subscription out of its normal state', () => {
    expect(lockedModules(null).size).toBe(0);
    expect(lockedModules(plan([], 'active')).size).toBe(0);
    expect(lockedModules(plan([{ code: 'processos', status: 'active' }], 'suspended')).size).toBe(0);
  });
  it('keeps a locked module in the list, flagged, and hides links the profile cannot open', () => {
    const locks = lockedModules(plan([{ code: 'processos', status: 'active' }]));
    const modules = visibleModules(['work.read', 'process.read'], undefined, locks);
    expect(modules.find((module) => module.id === 'expedicoes')?.locked).toContain('Gestão de Expedientes');
    expect(modules.find((module) => module.id === 'processos')?.locked).toBeUndefined();
    expect(modules.find((module) => module.id === 'pessoas')).toBeUndefined();
  });
});

describe('trilha da barra superior (REI-891)', () => {
  const modules = visibleModules(['work.read', 'work.create', 'process.read', 'process.create', 'person.read']);
  const trail = (path: string) => breadcrumb(path, modules).map((crumb) => (crumb.href ? `${crumb.label}(${crumb.href})` : crumb.label));
  it('goes from the Início to the page, with the module linking to its first screen', () => {
    expect(trail('/')).toEqual(['Início(/)', 'Painel geral']);
    expect(trail('/processos')).toEqual(['Início(/)', 'Processos', 'Painel']);
    expect(trail('/processos/acervo')).toEqual(['Início(/)', 'Processos(/processos)', 'Acervo']);
    expect(trail('/processos/novo')).toEqual(['Início(/)', 'Processos(/processos)', 'Novo processo']);
    expect(trail('/expedicoes/tarefas')).toEqual(['Início(/)', 'Expedições(/expedicoes)', 'Tarefas e expedições']);
    expect(trail('/minhas-sessoes')).toEqual(['Início(/)', 'Minhas sessões']);
  });
  it('does not name what the profile does not see, nor invents a page', () => {
    expect(trail('/sistema/auditoria')).toEqual(['Início(/)', 'Sistema']);
    expect(breadcrumb('/pessoas/lista', visibleModules(['work.read'])).map((crumb) => crumb.label)).toEqual(['Início']);
  });
});
