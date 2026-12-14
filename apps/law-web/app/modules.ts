/**
 * Menu lateral por módulo (REI-699; Gestão do Sistema em REI-712). Cada módulo assinável do Fokus Law tem uma seção própria,
 * com a sua página inicial (Painel) e as páginas de operação e de configuração. Gestão do Sistema
 * reúne o núcleo (usuários, permissões e auditoria) e fica no pé do trilho.
 *
 * Por ora a visibilidade segue as permissões do perfil; a chave de assinatura por módulo chega
 * com a separação das chaves (REI-703).
 */

import { legacyHref, legacyKeyForPath, legacyPages } from './legacy';

export type ModuleId = 'inicio' | 'expedicoes' | 'processos' | 'pessoas' | 'sistema' | 'antigo';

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
  /** Letra do círculo no trilho. */
  mark: string;
  /** Cor do círculo: token --law-module-<id> de styles.css, com o par do tema escuro. */
  color: string;
  /** Prefixo das rotas do módulo. */
  base: string;
  items: readonly ModuleLink[];
  settings: readonly ModuleLink[];
  /** Ação principal do painel (botão em pílula). */
  action?: ModuleLink;
  /** Fica no pé do trilho, separado dos módulos de negócio. */
  footer?: boolean;
  /** Só existe para abrigar as telas do site antigo; some quando elas não estão ligadas. */
  legacyOnly?: boolean;
};

export const lawModules: readonly LawModule[] = [
  {
    // Painel geral: a página inicial, com o resumo dos módulos (cartões que cada usuário organiza).
    id: 'inicio',
    name: 'Início',
    mark: '',
    color: 'var(--law-module-inicio)',
    base: '/',
    items: [{ href: '/', label: 'Painel geral', anyPermission: ['work.read', 'process.read', 'person.read', 'profiles.read', 'audit.read'], exact: true }],
    settings: [],
  },
  {
    id: 'expedicoes',
    name: 'Gestão de Expedições',
    mark: 'E',
    color: 'var(--law-module-expedicoes)',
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
    color: 'var(--law-module-processos)',
    base: '/processos',
    items: [
      { href: '/processos', label: 'Painel', permission: 'process.read', exact: true },
      { href: '/processos/acervo', label: 'Acervo', permission: 'process.read' },
    ],
    settings: [],
    action: { href: '/processos/novo', label: 'Novo processo', permission: 'process.create' },
  },
  {
    id: 'pessoas',
    name: 'Gestão de Contatos',
    mark: 'C',
    color: 'var(--law-module-pessoas)',
    base: '/pessoas',
    items: [
      { href: '/pessoas', label: 'Painel', permission: 'person.read', exact: true },
      { href: '/pessoas/lista', label: 'Contatos', permission: 'person.read' },
    ],
    settings: [],
    action: { href: '/pessoas/lista?nova=pessoa', label: 'Nova pessoa', permission: 'person.manage' },
  },
  {
    id: 'sistema',
    name: 'Gestão do Sistema',
    mark: 'S',
    color: 'var(--law-module-sistema)',
    base: '/sistema',
    footer: true,
    items: [
      // Sem Painel (decisão do Jorge, 11/12/2026): o módulo abre em Usuários. Unidade e Assinatura
      // entram aqui, nesta ordem, à medida que forem entregues (REI-711). A Agenda é de consulta para
      // todos da unidade, por isso aparece para quem lê qualquer coisa.
      { href: '/sistema/usuarios', label: 'Usuários', permission: 'profiles.read' },
      { href: '/sistema/perfis', label: 'Perfis', permission: 'profiles.read' },
      { href: '/sistema/agenda', label: 'Agenda', anyPermission: ['work.read', 'process.read', 'person.read', 'profiles.read', 'audit.read'] },
      // Unidade é de consulta para quem tem perfil ativo; só gerencia as políticas quem tem unit.policies.manage.
      { href: '/sistema/unidade', label: 'Unidade', anyPermission: ['work.read', 'process.read', 'person.read', 'profiles.read', 'audit.read'] },
      // Setores é a estrutura da unidade (lotação, permissões, sigilo), usada por Expedições e Tarefas; Processos só o consome.
      { href: '/sistema/setores', label: 'Setores', permission: 'process.catalog.manage' },
      { href: '/sistema/assinatura', label: 'Assinatura', permission: 'subscription.read' },
      { href: '/sistema/auditoria', label: 'Auditoria', permission: 'audit.read' },
    ],
    settings: [],
  },
  {
    // Telas do site antigo da Vara, agrupadas pelas seções do menu de lá (Etapa 1 da migração).
    id: 'antigo',
    name: 'Antigo',
    mark: 'A',
    color: 'var(--law-module-antigo)',
    base: '/legado',
    legacyOnly: true,
    items: [],
    settings: [],
  },
];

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

/** Módulos do menu que o plano contrata, pelos códigos do catálogo do Cloud. Expedições inclui o módulo de tarefas. */
const planCodes: Partial<Record<ModuleId, readonly string[]>> = {
  processos: ['processos'], pessoas: ['contatos'], expedicoes: ['expedicoes', 'tarefas'],
};

const joinPlans = (names: readonly string[]) => (names.length <= 2 ? names.join(' ou ') : `${names.slice(0, -1).join(', ')} ou ${names[names.length - 1]}`);

/**
 * Módulos que o plano da unidade não inclui, com o aviso de cada um. Sem dados do Cloud, ou com a assinatura fora de
 * situação normal, nada é bloqueado no menu: o acesso de verdade continua sendo decidido pelo servidor.
 */
export function lockedModules(availability: PlanAvailability): ReadonlyMap<ModuleId, string> {
  const locked = new Map<ModuleId, string>();
  if (!availability || !['active', 'grace'].includes(availability.status) || availability.modules.length === 0) return locked;
  for (const [id, codes] of Object.entries(planCodes) as Array<[ModuleId, readonly string[]]>) {
    const owned = availability.modules.filter((entry) => codes.includes(entry.code));
    if (owned.some((entry) => entry.status === 'active')) continue;
    if (owned.length > 0) {
      locked.set(id, `Este módulo está ${owned[0]?.status === 'expired' ? 'vencido' : 'suspenso'} na assinatura da unidade. Regularize pelo painel administrativo.`);
      continue;
    }
    const plans = [...new Set(codes.flatMap((code) => availability.offers[code] ?? []))];
    locked.set(id, plans.length > 0
      ? `Este módulo não faz parte do plano ${availability.planName ?? 'da unidade'}. Está disponível no plano ${joinPlans(plans)} ou por contratação pelo painel administrativo.`
      : `Este módulo não faz parte do plano ${availability.planName ?? 'da unidade'}. Está disponível em outros planos ou por contratação pelo painel administrativo.`);
  }
  // Expedições depende de Processos (REI-703): sem Processos no plano, Expedições também fica fechado.
  if (locked.has('processos') && planCodes.expedicoes && !locked.has('expedicoes')) {
    locked.set('expedicoes', 'Expedições depende do módulo Processos, que não está ativo na assinatura da unidade. Regularize pelo painel administrativo.');
  }
  return locked;
}

/** Os módulos que o perfil pode abrir, cada um só com os itens que lhe são permitidos. Os fora do plano seguem na lista, marcados como `locked`. */
export function visibleModules(permissions: readonly string[], legacy: LegacyOptions = NO_LEGACY, locks: ReadonlyMap<ModuleId, string> = new Map()): LawModule[] {
  return lawModules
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
