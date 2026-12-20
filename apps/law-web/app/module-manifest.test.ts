import { describe, expect, it } from 'vitest';
import { LAW_MODULE_MANIFEST, LAW_PERMISSION_CATALOG, type LawModuleManifestEntry } from '@fokus/contracts';
import { buildLawModules, lawModules, lockedModules, visibleModules } from './modules';
import { HOME_CARDS, HOME_MODULE_ORDER } from './inicio/home-catalog';

/** Manifesto único (REI-837): o menu, os bloqueios do plano e o catálogo do Início saem dele. */
describe('manifesto de módulos no Law Web', () => {
  const ficticio: LawModuleManifestEntry<string> = {
    key: 'ficticio', name: 'Gestão Fictícia', shortName: 'Fictício', mark: 'F', webBase: '/ficticio', readPermission: 'work.read',
    planCodes: ['ficticio'], requires: [], apiPrefixes: ['ficticio'], apiNested: [],
  };
  const manifest = [...LAW_MODULE_MANIFEST, ficticio] as readonly LawModuleManifestEntry<string>[];

  it('um módulo fictício registrado só no manifesto aparece no menu, com o Painel dele', () => {
    const modules = buildLawModules(manifest);
    const visible = visibleModules(['work.read'], undefined, new Map(), modules);
    const added = visible.find((module) => module.id === 'ficticio');
    expect(added).toMatchObject({ name: 'Gestão Fictícia', mark: 'F', base: '/ficticio', items: [{ href: '/ficticio', label: 'Painel' }] });
    // Antes de Gestão do Sistema, depois dos módulos de negócio de antes.
    expect(modules.map((module) => module.id)).toEqual(['inicio', 'expedicoes', 'processos', 'pessoas', 'ficticio', 'sistema', 'antigo']);
  });

  it('e fica esmaecido quando o plano não o inclui', () => {
    const plan = { planName: 'Básico', status: 'active', modules: [{ code: 'processos', status: 'active' }], offers: { ficticio: ['Completo'] } };
    expect(lockedModules(plan, manifest).get('ficticio')).toBe('Este módulo não faz parte do plano Básico. Está disponível no plano Completo ou por contratação pelo painel administrativo.');
    expect(lockedModules({ ...plan, modules: [...plan.modules, { code: 'ficticio', status: 'active' }] }, manifest).has('ficticio')).toBe(false);
  });

  it('nome, letra e rota dos módulos de negócio vêm do manifesto', () => {
    for (const entry of LAW_MODULE_MANIFEST.filter((candidate) => !candidate.addon)) {
      expect(lawModules.find((module) => module.id === entry.key)).toMatchObject({ name: entry.name, mark: entry.mark, base: entry.webBase });
    }
  });

  it('o Início agrupa os cartões pelos módulos do manifesto e cada permissão do cartão existe no catálogo', () => {
    expect(HOME_MODULE_ORDER).toEqual(['Expedições', 'Processos', 'Pessoas', 'Sistema']);
    const ids = new Set(LAW_PERMISSION_CATALOG.map((entry) => entry.id));
    expect(Object.values(HOME_CARDS).filter((card) => !ids.has(card.permission))).toEqual([]);
  });
});
