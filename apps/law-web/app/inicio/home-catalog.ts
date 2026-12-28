import { LAW_CORE_MODULE, LAW_MODULE_MANIFEST, type LawHomeCardId } from '@fokus/contracts';

/** Rótulo curto do módulo no cartão: o `shortName` do manifesto (REI-837). */
export type HomeModuleTag = 'Expedições' | 'Processos' | 'Pessoas' | 'Sistema';

export type HomeCardInfo = {
  title: string;
  sub: string;
  module: HomeModuleTag;
  /** Permissão que o perfil precisa ter; sem ela o cartão some do painel e do catálogo. */
  permission: 'work.read' | 'process.read' | 'person.read' | 'profiles.read' | 'audit.read';
  /** Indicador numérico: título pequeno e número grande. */
  kpi?: boolean;
  /** Indicador do modelo visual (REI-892): cor própria, minigráfico e o cartão inteiro como link. */
  indicator?: HomeIndicator;
  /** Bloco do modelo visual (REI-893): moldura sem a aba do módulo e conteúdo próprio. */
  block?: HomeBlockKind;
};
export type HomeBlockKind = 'movements' | 'situations' | 'deadlines' | 'agenda';
export type HomeIndicator = 'active' | 'dueSoon' | 'hearings' | 'signatures';

/** Os cartões que o Painel geral oferece: os mesmos números dos painéis de cada módulo. */
export const HOME_CARDS: Readonly<Record<LawHomeCardId, HomeCardInfo>> = {
  'proc.active': { title: 'Processos ativos', sub: 'Sem os arquivados', module: 'Processos', permission: 'process.read', kpi: true, indicator: 'active' },
  'exp.dueSoon': { title: 'Prazos em 5 dias', sub: 'Tarefas abertas que vencem até lá', module: 'Expedições', permission: 'work.read', kpi: true, indicator: 'dueSoon' },
  'proc.hearings': { title: 'Audiências na semana', sub: 'Ainda sem cadastro no Law', module: 'Processos', permission: 'process.read', kpi: true, indicator: 'hearings' },
  'exp.signatures': { title: 'Atos pendentes de assinatura', sub: 'Os seus; para a chefia, os da unidade', module: 'Expedições', permission: 'work.read', kpi: true, indicator: 'signatures' },
  'proc.movements': { title: 'Movimentação processual', sub: 'Andamentos por dia', module: 'Processos', permission: 'process.read', block: 'movements' },
  'exp.nextDeadlines': { title: 'Prazos mais próximos', sub: 'As próximas tarefas a vencer', module: 'Expedições', permission: 'work.read', block: 'deadlines' },
  'proc.agenda': { title: 'Agenda de hoje', sub: 'Audiências do dia', module: 'Processos', permission: 'process.read', block: 'agenda' },
  'exp.mine': { title: 'Minhas tarefas', sub: 'Atribuídas a você', module: 'Expedições', permission: 'work.read', kpi: true },
  'exp.overdue': { title: 'Vencidas', sub: 'Prazo antes de hoje', module: 'Expedições', permission: 'work.read', kpi: true },
  'exp.dueToday': { title: 'Vencem hoje', sub: 'Prazo no dia de hoje', module: 'Expedições', permission: 'work.read', kpi: true },
  'exp.pendingConfirmation': { title: 'Responsável a confirmar', sub: 'Atribuições a aceitar', module: 'Expedições', permission: 'work.read', kpi: true },
  'exp.deadlines': { title: 'Prazos dos últimos 15 dias', sub: 'Prazo de cada dia e como está agora', module: 'Expedições', permission: 'work.read' },
  'exp.pendencies': { title: 'Pendências', sub: 'O que precisa de atenção agora', module: 'Expedições', permission: 'work.read' },
  'exp.expeditions': { title: 'Expedição mais urgente', sub: 'A expedição que pede atenção primeiro', module: 'Expedições', permission: 'work.read' },
  'proc.total': { title: 'Processos cadastrados', sub: 'Na unidade', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.withNews': { title: 'Processos com novidade', sub: 'Não vistos nas consultas externas', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.noSituation': { title: 'Processos sem situação', sub: 'A consultar', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.restricted': { title: 'Processos restritos', sub: 'Sem consulta externa', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.prescription': { title: 'Risco de prescrição', sub: 'Prazo vencido ou risco alto', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.idle': { title: 'Processos parados', sub: 'Acima do primeiro alerta', module: 'Processos', permission: 'process.read', kpi: true },
  'proc.situations': { title: 'Processos por situação', sub: 'Distribuição atual', module: 'Processos', permission: 'process.read', block: 'situations' },
  'pes.total': { title: 'Pessoas cadastradas', sub: 'Na unidade', module: 'Pessoas', permission: 'person.read', kpi: true },
  'pes.natural': { title: 'Pessoas físicas', sub: 'Contatos', module: 'Pessoas', permission: 'person.read', kpi: true },
  'pes.legal': { title: 'Pessoas jurídicas', sub: 'Empresas e órgãos', module: 'Pessoas', permission: 'person.read', kpi: true },
  'pes.recent': { title: 'Novas no mês', sub: 'Últimos 30 dias', module: 'Pessoas', permission: 'person.read', kpi: true },
  'sis.members': { title: 'Usuários ativos', sub: 'Com acesso à unidade', module: 'Sistema', permission: 'profiles.read', kpi: true },
  'sis.suspended': { title: 'Usuários suspensos', sub: 'Sem acesso no momento', module: 'Sistema', permission: 'profiles.read', kpi: true },
  'sis.withoutCpf': { title: 'Usuários sem CPF vinculado', sub: 'Ativos sem identidade confirmada', module: 'Sistema', permission: 'profiles.read', kpi: true },
  'sis.profiles': { title: 'Perfis de acesso', sub: 'Padrão e criados pela unidade', module: 'Sistema', permission: 'profiles.read', kpi: true },
  'sis.accessChanges': { title: 'Alterações de acesso', sub: 'Perfis e usuários, últimos 7 dias', module: 'Sistema', permission: 'audit.read', kpi: true },
};

/** Ordem dos grupos no catálogo: a do manifesto, com Gestão do Sistema por último. */
export const HOME_MODULE_ORDER: readonly HomeModuleTag[] = [
  ...LAW_MODULE_MANIFEST.filter((entry) => !entry.addon).map((entry) => entry.shortName),
  LAW_CORE_MODULE.shortName,
].filter((tag): tag is HomeModuleTag => Object.values(HOME_CARDS).some((card) => card.module === tag));
