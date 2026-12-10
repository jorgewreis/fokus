/**
 * Menu lateral por módulo (REI-699). Cada módulo assinável do Fokus Law tem uma seção própria,
 * com a sua página inicial (Painel) e as páginas de operação e de configuração. Gestão do Sistema
 * reúne o núcleo (usuários, permissões e auditoria) e fica no pé do trilho.
 *
 * Por ora a visibilidade segue as permissões do perfil; a chave de assinatura por módulo chega
 * com a separação das chaves (REI-703).
 */

export type ModuleId = 'expedicoes' | 'processos' | 'pessoas' | 'sistema';

export type ModuleLink = {
  href: string;
  label: string;
  permission?: string;
  /** Rotas que também marcam o item como atual (além do próprio href e das suas subpáginas). */
  matches?: readonly string[];
  /** Só destaca o item no endereço exato, para que um item irmão com prefixo comum não o acenda. */
  exact?: boolean;
};

export type LawModule = {
  id: ModuleId;
  name: string;
  /** Letra do círculo no trilho. */
  mark: string;
  /** Cor do círculo, da paleta do Fokus Law. */
  color: string;
  /** Prefixo das rotas do módulo. */
  base: string;
  items: readonly ModuleLink[];
  settings: readonly ModuleLink[];
  /** Ação principal do painel (botão em pílula). */
  action?: ModuleLink;
  /** Fica no pé do trilho, separado dos módulos de negócio. */
  footer?: boolean;
};

export const lawModules: readonly LawModule[] = [
  {
    id: 'expedicoes',
    name: 'Gestão de Expedições',
    mark: 'E',
    color: '#b7be7e',
    base: '/expedicoes',
    items: [
      { href: '/expedicoes', label: 'Painel', permission: 'work.read', exact: true },
      { href: '/expedicoes/tarefas', label: 'Tarefas e expedições', permission: 'work.read', exact: true },
      { href: '/expedicoes/tarefas?visao=quadro', label: 'Quadro', permission: 'work.read' },
      { href: '/expedicoes/tarefas?visao=calendario', label: 'Calendário', permission: 'work.read' },
      { href: '/expedicoes/relatorios', label: 'Relatórios', permission: 'work.read' },
    ],
    settings: [
      { href: '/expedicoes/configuracao/modelos', label: 'Modelos', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/espacos', label: 'Espaços e etapas', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/hierarquia', label: 'Hierarquia de tipos', permission: 'work.catalog.manage' },
      { href: '/expedicoes/configuracao/origem', label: 'Origem', permission: 'work.catalog.manage' },
    ],
    action: { href: '/expedicoes/tarefas?nova=expedicao', label: 'Nova expedição', permission: 'work.create' },
  },
  {
    id: 'processos',
    name: 'Gestão de Processos',
    mark: 'P',
    color: '#e7ebc9',
    base: '/processos',
    items: [
      { href: '/processos', label: 'Painel', permission: 'process.read', exact: true },
      { href: '/processos/lista', label: 'Processos', permission: 'process.read' },
    ],
    settings: [
      { href: '/processos/configuracao/setores', label: 'Setores', permission: 'work.catalog.manage' },
    ],
    action: { href: '/processos/novo', label: 'Novo processo', permission: 'process.create' },
  },
  {
    id: 'pessoas',
    name: 'Gestão de Pessoas',
    mark: 'P',
    color: '#efe9f6',
    base: '/pessoas',
    items: [
      { href: '/pessoas', label: 'Painel', permission: 'person.read', exact: true },
      { href: '/pessoas/lista', label: 'Contatos e partes', permission: 'person.read' },
    ],
    settings: [],
    action: { href: '/pessoas/lista?nova=pessoa', label: 'Nova pessoa', permission: 'person.manage' },
  },
  {
    id: 'sistema',
    name: 'Gestão do Sistema',
    mark: 'S',
    color: '#d9d4e3',
    base: '/sistema',
    footer: true,
    items: [
      { href: '/sistema/usuarios', label: 'Usuários e permissões' },
      { href: '/sistema/auditoria', label: 'Auditoria', permission: 'audit.read' },
    ],
    settings: [],
  },
];

function pathOf(href: string): string {
  return href.split('?')[0] ?? href;
}

export function canSee(link: ModuleLink, permissions: readonly string[]): boolean {
  return !link.permission || permissions.includes(link.permission);
}

/** Os módulos que o perfil pode abrir, cada um só com os itens que lhe são permitidos. */
export function visibleModules(permissions: readonly string[]): LawModule[] {
  return lawModules
    .map((module) => ({
      ...module,
      items: module.items.filter((item) => canSee(item, permissions)),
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
  const first = visibleModules(permissions).find((module) => !module.footer);
  return first ? moduleHome(first) : '/expedicoes';
}
