/**
 * Menu lateral por módulo (REI-699; Gestão do Sistema em REI-712). Cada módulo assinável do Fokus Law tem uma seção própria,
 * com a sua página inicial (Painel) e as páginas de operação e de configuração. Gestão do Sistema
 * reúne o núcleo (usuários, permissões e auditoria) e fica no pé do trilho.
 *
 * Por ora a visibilidade segue as permissões do perfil; a chave de assinatura por módulo chega
 * com a separação das chaves (REI-703).
 */

import { LAW_CORE_MODULE, LAW_MODULE_MANIFEST, lawModulePlanDecision, type LawModuleManifestEntry } from '@fokus/contracts';
import { legacyHref, legacyKeyForPath, legacyPages } from './legacy';

/**
 * Os módulos de negócio vêm do manifesto único em @fokus/contracts (REI-837): nome, letra, rota base, permissão de leitura,
 * códigos de plano e dependências. Aqui fica só o que é da tela: os itens do painel de cada módulo.
 */
export type ModuleId = 'inicio' | 'sistema' | 'antigo' | (string & {});

export type ModuleLink = {
  href: string;
  label: string;
  permission?: string;
  /** Aparece se o perfil tiver qualquer uma destas permissões (o Painel geral resume vários módulos). */
  anyPermission?: readonly string[];
  /** Rotas que também marcam o item como atual (além do próprio href e das suas subpáginas). */
  matches?: readonly string[];
  /** Só destaca o item no endereço exato, para que um item irmão com prefixo comum não o acenda. */
  exact?: boolean;
  /** Seção do menu antigo, para agrupar as telas do site da Vara. */
  group?: string;
};

export type LawModule = {
  id: ModuleId;
  /** Aviso mostrado quando o módulo está fora do plano da unidade: o módulo aparece esmaecido e não abre (REI-726). */
  locked?: string;
  name: string;
  shortName?: string;
  /** Letra do círculo no trilho. */
  mark: string;
  /** Prefixo das rotas do módulo. */
  base: string;
  items: readonly ModuleLink[];
  settings: readonly ModuleLink[];
  /** Ação principal do painel (botão em pílula). */
  action?: ModuleLink;
  /** Fica no pé do trilho, separado dos módulos de negócio. */
  footer?: boolean;
  /** Tem uma página só: o item do menu leva direto a ela, sem lista para abrir. */
  direct?: boolean;
  /** Só existe para abrigar as telas do site antigo; some quando elas não estão ligadas. */
  legacyOnly?: boolean;
};

/** Leitura que abre o Painel geral e as telas de consulta da unidade: qualquer módulo do manifesto, perfis ou auditoria. */
const ANY_READ: readonly string[] = [...new Set([...LAW_MODULE_MANIFEST.filter((entry) => !entry.addon).map((entry) => entry.readPermission), 'profiles.read', 'audit.read'])];

type ModuleScreens = Pick<LawModule, 'items' | 'settings' | 'action'>;

/** Telas de cada módulo do manifesto. Um módulo sem entrada aqui abre só o Painel, com a permissão de leitura dele. */
const moduleScreens: Readonly<Record<string, ModuleScreens>> = {
  expedicoes: {
    items: [
      { href: '/expedicoes', label: 'Painel', permission: 'work.read', exact: true },
      { href: '/expedicoes/tarefas', label: 'Tarefas e expedições', permission: 'work.read', exact: true },
      { href: '/expedicoes/tarefas?visao=quadro', label: 'Quadro', permission: 'work.read' },
      { href: '/expedicoes/tarefas?visao=calendario', label: 'Calendário', permission: 'work.read' },
      { href: '/expedicoes/listas', label: 'Listas de controle', permission: 'work.read' },
      { href: '/expedicoes/relatorios', label: 'Relatórios', permission: 'work.read' },
    ],
    // Espaços e Hierarquia (tipos, fluxo e limites) são estrutura interna: as telas continuam no endereço delas, fora do menu (Jorge, 23/12/2026).
    settings: [
      { href: '/expedicoes/configuracao/modelos', label: 'Modelos', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/listas', label: 'Listas', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/numeracao', label: 'Numeração', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/atos', label: 'Atos', permission: 'work.catalog.manage' },
    ],
    action: { href: '/expedicoes/tarefas?nova=expedicao', label: 'Nova expedição', permission: 'work.create' },
  },
  processos: {
    items: [
      { href: '/processos', label: 'Painel', permission: 'process.read', exact: true },
      { href: '/processos/acervo', label: 'Acervo', permission: 'process.read' },
    ],
    settings: [],
    action: { href: '/processos/novo', label: 'Novo processo', permission: 'process.create' },
  },
  pessoas: {
    items: [
      { href: '/pessoas', label: 'Painel', permission: 'person.read', exact: true },
      { href: '/pessoas/lista', label: 'Contatos', permission: 'person.read' },
      { href: '/pessoas/duplicados', label: 'Duplicados', permission: 'person.merge' },
    ],
    settings: [],
    action: { href: '/pessoas/lista?nova=pessoa', label: 'Nova pessoa', permission: 'person.manage' },
  },
};

/** Monta a lista do trilho: Início, os módulos do manifesto na ordem dele, Gestão do Sistema e as telas antigas. */
export function buildLawModules(manifest: readonly LawModuleManifestEntry<string>[] = LAW_MODULE_MANIFEST): readonly LawModule[] {
  const business: LawModule[] = manifest.filter((entry) => !entry.addon).map((entry) => ({
    id: entry.key, name: entry.name, shortName: entry.shortName, mark: entry.mark, base: entry.webBase,
    ...(moduleScreens[entry.key] ?? { items: [{ href: entry.webBase, label: 'Painel', permission: entry.readPermission, exact: true }], settings: [] }),
  }));
  return [
    {
      // Painel geral: a página inicial, com o resumo dos módulos (cartões que cada usuário organiza).
      // O item leva direto ao painel, sem subitem (Jorge, 26/12/2026).
      id: 'inicio', name: 'Início', mark: '', base: '/', direct: true,
      items: [{ href: '/', label: 'Painel geral', anyPermission: ANY_READ, exact: true }], settings: [],
    },
    ...business,
    systemModule,
    legacyModule,
  ];
}

const systemModule: LawModule = {
  id: LAW_CORE_MODULE.key,
  name: LAW_CORE_MODULE.name,
  shortName: LAW_CORE_MODULE.shortName,
  mark: LAW_CORE_MODULE.mark,
  base: LAW_CORE_MODULE.webBase,
  footer: true,
  items: [
    // Sem Painel (decisão do Jorge, 11/12/2026): o módulo abre em Usuários. Unidade e Assinatura
    // entram aqui, nesta ordem, à medida que forem entregues (REI-711). A Agenda é de consulta para
    // todos da unidade, por isso aparece para quem lê qualquer coisa.
    { href: '/sistema/usuarios', label: 'Usuários', permission: 'profiles.read' },
    { href: '/sistema/perfis', label: 'Perfis', permission: 'profiles.read' },
    // Painéis da ficha (REI-864): o que cada aba exige de permissão, para quem lê os perfis.
    { href: '/sistema/paineis', label: 'Painéis da ficha', permission: 'profiles.read' },
    { href: '/sistema/agenda', label: 'Agenda', anyPermission: ANY_READ },
    // Unidade é de consulta para quem tem perfil ativo; só gerencia as políticas quem tem unit.policies.manage.
    { href: '/sistema/unidade', label: 'Unidade', anyPermission: ANY_READ },
    // Cada pessoa ajusta as próprias preferências; saíram do sino (Jorge, 24/12/2026).
    { href: '/sistema/notificacoes', label: 'Notificações', anyPermission: ANY_READ },
    // Setores é a estrutura da unidade (lotação, permissões, sigilo), usada por Expedições e Tarefas; Processos só o consome.
    { href: '/sistema/setores', label: 'Setores', permission: 'process.catalog.manage' },
    { href: '/sistema/assinatura', label: 'Assinatura', permission: 'subscription.read' },
    { href: '/sistema/auditoria', label: 'Auditoria', permission: 'audit.read' },
    // Distribuição por produção (REI-854): prévia auditada; não grava assignee na fase 2.
    { href: '/sistema/distribuicao', label: 'Distribuição', permission: 'work.catalog.manage' },
    // Integrações (REI-843): fila de consultas e TPU, para quem administra a unidade.
    { href: '/sistema/integracoes', label: 'Integrações', permission: 'unit.policies.manage' },
  ],
  settings: [],
};

const legacyModule: LawModule = {
  // Telas do site antigo da Vara, agrupadas pelas seções do menu de lá (Etapa 1 da migração).
  id: 'antigo',
  name: 'Antigo',
  mark: 'A',
  base: '/legado',
  legacyOnly: true,
  items: [],
  settings: [],
};

export const lawModules: readonly LawModule[] = buildLawModules();

export type LegacyOptions = {
  /** A origem do site antigo está configurada nesta instalação. */
  enabled: boolean;
  /** Chaves que o usuário pode abrir no site; sem a lista, todas aparecem e o site confere na abertura. */
  allowedKeys?: ReadonlySet<string> | null;
};

const NO_LEGACY: LegacyOptions = { enabled: false };

function legacyLinks(options: LegacyOptions, permissions: readonly string[]): ModuleLink[] {
  // Sem perfil ou sem módulo ligado na unidade (permissões vazias), o Fokus não oferece nada, nem o site antigo.
  if (!options.enabled || permissions.length === 0) return [];
  return legacyPages
    .filter((page) => !options.allowedKeys || options.allowedKeys.has(page.key))
    .map((page) => ({ href: legacyHref(page.key), label: page.label, group: page.group }));
}

function pathOf(href: string): string {
  return href.split('?')[0] ?? href;
}

export function canSee(link: ModuleLink, permissions: readonly string[]): boolean {
  if (link.anyPermission) return link.anyPermission.some((permission) => permissions.includes(permission));
  return !link.permission || permissions.includes(link.permission);
}

/** Disponibilidade dos módulos na assinatura da unidade, como o Law a recebe do Cloud (REI-719). */
export type PlanAvailability = {
  planName: string | null;
  status: string;
  modules: ReadonlyArray<{ code: string; status: string }>;
  offers: Readonly<Record<string, readonly string[]>>;
} | null;


const joinPlans = (names: readonly string[]) => (names.length <= 2 ? names.join(' ou ') : `${names.slice(0, -1).join(', ')} ou ${names[names.length - 1]}`);

/**
 * Módulos que o plano da unidade não inclui, com o aviso de cada um. Sem dados do Cloud, ou com a assinatura fora de
 * situação normal, nada é bloqueado no menu: o acesso de verdade continua sendo decidido pelo servidor.
 */
export function lockedModules(availability: PlanAvailability, manifest: readonly LawModuleManifestEntry<string>[] = LAW_MODULE_MANIFEST): ReadonlyMap<ModuleId, string> {
  const locked = new Map<ModuleId, string>();
  if (!availability) return locked;
  const byKey = new Map(manifest.map((entry) => [entry.key, entry]));
  // A mesma decisão da API (lawModulePlanDecision): primeiro o próprio módulo, depois os que ele exige (REI-703).
  for (const entry of manifest.filter((candidate) => !candidate.addon)) {
    const own = lawModulePlanDecision(availability, entry.key, [{ ...entry, requires: [] }]);
    if (!own.allowed) {
      if (own.reason === 'inactive') {
        locked.set(entry.key, `Este módulo está ${own.status === 'expired' ? 'vencido' : 'suspenso'} na assinatura da unidade. Regularize pelo painel administrativo.`);
        continue;
      }
      const plans = [...new Set(entry.planCodes.flatMap((code) => availability.offers[code] ?? []))];
      locked.set(entry.key, plans.length > 0
        ? `Este módulo não faz parte do plano ${availability.planName ?? 'da unidade'}. Está disponível no plano ${joinPlans(plans)} ou por contratação pelo painel administrativo.`
        : `Este módulo não faz parte do plano ${availability.planName ?? 'da unidade'}. Está disponível em outros planos ou por contratação pelo painel administrativo.`);
      continue;
    }
    const full = lawModulePlanDecision(availability, entry.key, manifest);
    if (!full.allowed) {
      const needed = byKey.get(full.module);
      locked.set(entry.key, `${entry.shortName} depende do módulo ${needed?.shortName ?? full.module}, que não está ativo na assinatura da unidade. Regularize pelo painel administrativo.`);
    }
  }
  return locked;
}

/** Os módulos que o perfil pode abrir, cada um só com os itens que lhe são permitidos. Os fora do plano seguem na lista, marcados como `locked`. */
export function visibleModules(permissions: readonly string[], legacy: LegacyOptions = NO_LEGACY, locks: ReadonlyMap<ModuleId, string> = new Map(),
  modules: readonly LawModule[] = lawModules): LawModule[] {
  return modules
    .map((module) => ({
      ...module,
      locked: locks.get(module.id),
      items: module.legacyOnly ? legacyLinks(legacy, permissions) : module.items.filter((item) => canSee(item, permissions)),
      settings: module.settings.filter((item) => canSee(item, permissions)),
      action: module.action && canSee(module.action, permissions) ? module.action : undefined,
    }))
    .filter((module) => module.items.length > 0 || module.settings.length > 0);
}

/** Página inicial de um módulo: o primeiro item que o perfil pode abrir. */
export function moduleHome(module: LawModule): string {
  return (module.items[0] ?? module.settings[0])?.href ?? module.base;
}

/** O módulo a que a rota pertence, para destacar o círculo e abrir o painel certo. */
export function moduleForPath(pathname: string): ModuleId | null {
  if (legacyKeyForPath(pathname)) return 'antigo';
  const found = lawModules.find((module) => pathname === module.base || pathname.startsWith(`${module.base}/`));
  return found?.id ?? null;
}

/**
 * Destaque do item atual. Itens com consulta (Quadro, Calendário) não acendem pela rota,
 * porque dividem a página com Tarefas e expedições.
 */
export function isCurrentLink(pathname: string, link: ModuleLink): boolean {
  if (link.href.includes('?')) return false;
  const path = pathOf(link.href);
  if (pathname === path) return true;
  if (link.exact) return false;
  return pathname.startsWith(`${path}/`) || Boolean(link.matches?.some((match) => pathname === match || pathname.startsWith(`${match}/`)));
}

/**
 * Para onde a raiz `/` leva: o painel do primeiro módulo de negócio disponível. Sem nenhum, vai ao
 * painel de Expedições, que explica a falta de perfil ou de permissão.
 */
export function landingPath(permissions: readonly string[]): string {
  const first = visibleModules(permissions).find((module) => !module.footer && !module.legacyOnly && module.id !== 'inicio');
  return first ? moduleHome(first) : '/expedicoes';
}

export type Crumb = { label: string; href?: string };

/** Rotas fora dos módulos que também têm nome na trilha. */
const LOOSE_PAGES: Readonly<Record<string, string>> = { '/minhas-sessoes': 'Minhas sessões', '/sugestoes': 'Sugestões' };

/**
 * Trilha da barra superior (REI-891), tirada do mesmo menu que o perfil vê: Início, módulo e página. O último item é a
 * página atual e não tem link. Uma rota que o menu não conhece para no módulo, em vez de inventar um nome.
 */
export function breadcrumb(pathname: string, modules: readonly LawModule[]): Crumb[] {
  const home: Crumb = { label: 'Início', href: '/' };
  const loose = LOOSE_PAGES[pathname];
  if (loose) return [home, { label: loose }];
  const found = modules.find((module) => module.id === moduleForPath(pathname));
  if (!found) return [home];
  const links = [...found.items, ...found.settings, ...(found.action ? [found.action] : [])];
  const page = links.filter((link) => isCurrentLink(pathname, link)).sort((a, b) => b.href.length - a.href.length)[0];
  if (found.id === 'inicio') return [home, ...(page ? [{ label: page.label }] : [])];
  const label = found.shortName ?? found.name;
  // As telas do site antigo não têm uma página inicial do módulo.
  if (!page) return [home, { label }];
  return [home, found.legacyOnly || moduleHome(found) === page.href ? { label } : { label, href: moduleHome(found) }, { label: page.label }];
}
