/**
 * Textos em português da auditoria do Sistema (REI-722). Função pura: recebe o código do evento, os dados gravados e os
 * nomes já resolvidos, e devolve a frase, o assunto e, quando há, o antes e o depois. O motivo e a observação de um
 * afastamento nunca entram aqui: a auditoria só guarda quem se afasta e o período, e este módulo só lê esses campos.
 */
import { LAW_COMPETENCES, LAW_CONFIDENTIALITY_LABELS, LAW_JUDICIAL_ACT_LABELS } from '@fokus/contracts';
export const AUDIT_TOPICS = ['access', 'profiles', 'substitutes', 'agenda', 'absences', 'policies', 'processes', 'people', 'expeditions', 'work',
  'messages', 'reports', 'initial_load'] as const;
export type AuditTopic = (typeof AUDIT_TOPICS)[number];

export const AUDIT_TOPIC_LABELS: Record<AuditTopic, string> = {
  access: 'Acessos', profiles: 'Perfis', substitutes: 'Substituições', agenda: 'Agenda', absences: 'Afastamentos', policies: 'Políticas da unidade',
  processes: 'Processos', people: 'Pessoas', expeditions: 'Expedições e assinaturas', work: 'Tarefas e configuração', messages: 'Mensagens',
  reports: 'Relatórios', initial_load: 'Carga inicial',
};

/**
 * Padrões LIKE dos códigos de evento de cada assunto. A lista é fechada (a tela nunca expõe um código que não conhece), mas
 * cobre todos os eventos gravados: `test/audit-topics.test.ts` falha se um código novo não cair em exatamente um assunto.
 */
export const AUDIT_TOPIC_PATTERNS: Record<AuditTopic, readonly string[]> = {
  access: ['authorization.member.%', 'authorization.active_profile.%', 'authorization.unit.projected'],
  profiles: ['authorization.profile.%'],
  substitutes: ['authorization.substitute.%'],
  agenda: ['agenda.event.%'],
  absences: ['agenda.absence.%'],
  policies: ['unit.policy.%', 'unit.profile.%', 'unit.message_credits.%'],
  processes: ['process.%'],
  people: ['person.%'],
  expeditions: ['work.expedition%', 'work.signature.%', 'work.control_list%', 'work.control_report.%'],
  work: ['work.task%', 'work.allocation%', 'work.assignment.%', 'work.configuration.%', 'work.hierarchy_rule.%', 'work.movement.%', 'work.document_%',
    'work.ordering_weights.%', 'work.production_policy.%', 'work.sector%', 'work.space.%', 'work.type.%'],
  messages: ['message.%'],
  reports: ['analytics.%'],
  initial_load: ['unit.initial_load.%'],
};

const likeToRegex = (pattern: string) => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('%', '.*').replaceAll('_', '.')}$`);
const TOPIC_MATCHERS = AUDIT_TOPICS.map((topic) => ({ topic, patterns: AUDIT_TOPIC_PATTERNS[topic].map(likeToRegex) }));

/** Assuntos cujos padrões casam com o código: o esperado é exatamente um. */
export function topicsOf(action: string): AuditTopic[] {
  return TOPIC_MATCHERS.filter((matcher) => matcher.patterns.some((pattern) => pattern.test(action))).map((matcher) => matcher.topic);
}

export type AuditChange = { label: string; before: string; after: string };
export type AuditText = { topic: AuditTopic; text: string; changes: AuditChange[] };
/** `profiles` traz o nome dos perfis criados na unidade, pelo código. */
export type AuditNames = { actor: string; affected: string | null; profiles?: ReadonlyMap<string, string> };

const builtInProfiles: Record<string, string> = { administrator: 'Administrador', judge: 'Magistrada', lead: 'Chefia', server: 'Servidor' };
const eventKinds: Record<string, string> = {
  national_holiday: 'feriado nacional', state_holiday: 'feriado estadual', municipal_holiday: 'feriado municipal',
  optional_point: 'ponto facultativo', recess: 'recesso', no_office_day: 'dia sem expediente',
};

const profileName = (code: unknown, custom?: ReadonlyMap<string, string>): string => (typeof code === 'string' ? builtInProfiles[code] ?? custom?.get(code) : undefined) ?? 'perfil personalizado';
const day = (value: unknown): string => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : 'data não informada');
const period = (from: unknown, to: unknown): string => (from === to ? day(from) : `${day(from)} a ${day(to)}`);
const count = (value: unknown): string => { const n = Number(value ?? 0); return `${n} ${n === 1 ? 'permissão' : 'permissões'}`; };
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

const VERBS: Record<string, string> = {
  created: 'criou', created_standalone: 'criou', updated: 'alterou', changed: 'alterou', deleted: 'excluiu', archived: 'arquivou',
  accessed: 'consultou o conteúdo de', cancelled: 'cancelou', completed: 'concluiu', linked: 'vinculou', unlinked: 'desvinculou',
  added: 'incluiu', granted: 'concedeu acesso a', revoked: 'revogou o acesso a', autogranted: 'recebeu acesso automático a',
  published: 'publicou', requested: 'pediu', withdrawn: 'retirou', moved: 'moveu de setor', export: 'exportou', sent: 'enviou',
  replaced: 'substituiu', initialized: 'iniciou', migrated: 'migrou', migrated_template: 'migrou', started: 'iniciou', applied: 'aplicou',
  renamed: 'renomeou', reused: 'reaproveitou', recorded: 'registrou', compliance_recorded: 'registrou o cumprimento de',
  compliance_closed: 'encerrou o cumprimento de', closed: 'encerrou', restored: 'reativou', record_included: 'incluiu', record_updated: 'alterou', record_closed: 'encerrou', record_renewed: 'prorrogou',
  prepared: 'preparou', opened: 'abriu', approved: 'aprovou', returned: 'devolveu', send_requested: 'mandou enviar', send_failed: 'não conseguiu enviar', send_unconfirmed: 'não confirmou o envio de', expired: 'apagou, ao fim da guarda, o arquivo de',
  priority_applied: 'atualizou, pela situação dos réus, as prioridades de', priority_removed: 'atualizou, pela situação dos réus, as prioridades de', stage_changed: 'mudou a etapa de', model_stage_changed: 'mudou a etapa de',
  stage_added: 'incluiu uma etapa em', stage_renamed: 'renomeou uma etapa de', transitions_replaced: 'redefiniu as transições de',
  custom_field_created: 'criou um campo em', custom_field_archived: 'arquivou um campo de', item_type_created: 'criou um tipo em',
  item_type_updated: 'alterou um tipo de', item_type_archived: 'arquivou um tipo de', recipient_added: 'incluiu um destinatário em',
  task_added: 'incluiu uma tarefa em', settings_changed: 'alterou a configuração de', movement: 'registrou um andamento em',
};
const RESOURCES: Record<string, string> = {
  process: 'um processo', person: 'uma pessoa', work_item: 'uma tarefa', sector: 'um setor', sector_entry: 'o setor inicial dos processos', task_model: 'um modelo de tarefa',
  work_space: 'um espaço de trabalho', work_item_type: 'um tipo de tarefa', allocation_rule: 'uma regra de distribuição',
  hierarchy_rule: 'uma regra de hierarquia', production_policy: 'uma política de produção', unit: 'a unidade', message_delivery: 'uma mensagem',
  analytics_report: 'um relatório', sector_move_acts: 'os atos de movimentação de setor', unit_invitation: 'um convite',
  control_list: 'uma lista de controle', control_list_record: 'um registro de lista de controle', control_report: 'uma relação de lista de controle',
  law_user_unit_role: 'um acesso', law_user_identity_link: 'uma identidade', unit_policy: 'uma política da unidade', message_credits: 'os créditos do WhatsApp',
};
const FIELDS: Record<string, string> = {
  enabled: 'Ligado', dailyLimit: 'Mensagens por pessoa em 24 horas', audience: 'Quem recebe', members: 'Pessoas escolhidas', credits: 'Créditos', refundResult: 'Resultado',
  publicName: 'Nome público', court: 'Tribunal', comarca: 'Comarca', division: 'Vara ou serventia', cnjOrganCode: 'Código do órgão no CNJ', address: 'Endereço', city: 'Cidade',
  contact: 'Contato institucional', email: 'E-mail institucional',
  dueAt: 'Prazo', title: 'Título', name: 'Nome', status: 'Situação', situation: 'Situação', description: 'Descrição', assigneeSubject: 'Responsável',
  confidentialityLevel: 'Grau de sigilo', className: 'Classe', competence: 'Competência', deadlinesRunInRecess: 'Prazos no recesso por decisão do juiz', indictedOn: 'Indiciamento', priority: 'Prioridade', stage: 'Etapa', sector: 'Setor', sectorId: 'Setor', active: 'Ativo',
  origin: 'Origem', actedOn: 'Data do ato', kind: 'Tipo do ato',
  idle_attention: 'Primeiro alerta (dias)', idle_near: 'Perto do limite (dias)', idle_over: 'Limite da unidade (dias)', idle_official: 'Prazo do CNJ (dias)',
  prescription_last: 'Último aviso de prescrição (dias)', prescription_high: 'Prescrição em risco alto (dias)', prescription_medium: 'Prescrição em risco médio (dias)',
};

const ORIGIN_LABELS: Record<string, string> = {
  datajud: 'Sugestão do DataJud',
  manual: 'Manual',
};

function readable(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return `${day(value)} ${value.slice(11, 16)} UTC`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return day(value);
    return value.length > 120 ? `${value.slice(0, 117)}...` : value;
  }
  if (Array.isArray(value)) return value.map(readable).join(', ') || '—';
  const text = JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

const REFUND_RESULTS: Record<string, string> = { refunded: 'Valor devolvido', in_progress: 'Em andamento', nothing_left: 'Nada a devolver', unconfirmed: 'Sem confirmação' };

function fieldValue(field: string, value: unknown): string {
  if (field === 'confidentialityLevel') {
    const level = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
    if (Number.isInteger(level) && level >= 0 && level < LAW_CONFIDENTIALITY_LABELS.length) {
      return LAW_CONFIDENTIALITY_LABELS[level]!;
    }
  }
  if (field === 'origin' && typeof value === 'string' && ORIGIN_LABELS[value]) return ORIGIN_LABELS[value]!;
  if (field === 'kind' && typeof value === 'string' && value in LAW_JUDICIAL_ACT_LABELS) return LAW_JUDICIAL_ACT_LABELS[value as keyof typeof LAW_JUDICIAL_ACT_LABELS];
  if (field === 'competence') return LAW_COMPETENCES.find((entry) => entry.code === value)?.label ?? readable(value);
  if (field === 'audience') return value === 'chosen' ? 'Só as pessoas escolhidas' : 'Toda a equipe';
  if (field === 'refundResult') return REFUND_RESULTS[String(value)] ?? readable(value);
  return readable(value);
}

/** Antes e depois gravados por recordAudit (`changes`), já redigidos na gravação. */
export function changesOf(data: Record<string, unknown>): AuditChange[] {
  return Object.entries(record(data.changes)).map(([field, change]) => {
    const pair = record(change);
    return { label: FIELDS[field] ?? field.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase()),
      before: fieldValue(field, pair.from), after: fieldValue(field, pair.to) };
  });
}

const SOURCE_NAMES: Record<string, string> = { datajud: 'DataJud', djen: 'DJEN' };

/**
 * O que a pessoa fez, para os códigos em que o verbo e o tipo de recurso, montados sozinhos, diriam outra coisa: a consulta
 * ao tribunal que termina não conclui o processo, e a expedição e a assinatura são gravadas como tarefa.
 */
const PHRASES: Record<string, string> = {
  'process.consultation.requested': 'pediu a consulta de um processo ao tribunal',
  'process.defendant.added': 'incluiu um réu em um processo',
  'process.person.linked': 'vinculou uma pessoa a um processo',
  'process.person.unlinked': 'desvinculou uma pessoa de um processo',
  'process.person.role_changed': 'mudou a participação de uma pessoa em um processo',
  'process.person.indictment_changed': 'alterou o indiciamento de uma pessoa em um processo',
  'process.reused': 'usou um processo já cadastrado',
  'process.link.imported': 'trouxe dados de um processo ligado',
  'process.link.severed': 'desmembrou um processo',
  'process.link.removed': 'desfez a ligação entre dois processos',
  'process.charge.created': 'registrou uma imputação em um processo',
  'process.charge.updated': 'alterou uma imputação de um processo',
  'process.charge.reviewed': 'conferiu a prescrição de uma imputação',
  'process.charge_suspension.created': 'registrou a suspensão do prazo de prescrição de um réu',
  'process.charge_suspension.updated': 'alterou a suspensão do prazo de prescrição de um réu',
  'process.charge_suspension.deleted': 'apagou a suspensão do prazo de prescrição de um réu',
  'process.custody_signal.reviewed': 'conferiu um andamento de prisão ou soltura sem nada a registrar',
  'process.judicial_act.changed': 'alterou o último ato do juiz registrado em um processo',
  'process.idle_report.exported': 'gerou o relatório de processos parados em PDF',
  'unit.policy.penal_change_decided': 'decidiu sobre uma mudança em lei penal',
  'unit.policy.penal_watch_requested': 'pediu a leitura das leis penais no Planalto',
  'unit.policy.alert_limits_changed': 'alterou os prazos dos alertas de processos',
  'unit.message_credits.order_started': 'abriu o pagamento de uma recarga de créditos do WhatsApp',
  'unit.message_credits.pack_changed': 'alterou o pacote mensal de créditos do WhatsApp',
  'unit.message_credits.refund_requested': 'pediu a devolução de uma compra de créditos do WhatsApp',
  'unit.policy.whatsapp_changed': 'alterou o envio de avisos pelo WhatsApp na unidade',
  'unit.policy.competence_imported': 'importou uma competência para a unidade',
  'unit.policy.competence_removed': 'removeu uma competência da unidade',
  'process.sector.moved': 'mudou o setor de um processo',
  'person.document.revealed': 'viu o documento completo de uma pessoa',
  'person.merged': 'unificou dois cadastros de uma pessoa',
  'person.duplicate.dismissed': 'marcou dois contatos parecidos como pessoas diferentes',
  'person.duplicate.restored': 'devolveu dois contatos parecidos à revisão de duplicados',
  'person.merge.undone': 'desfez a unificação de dois cadastros de uma pessoa',
  'work.expedition.created': 'criou uma expedição',
  'work.expedition.started': 'iniciou uma expedição',
  'work.expedition.completed': 'concluiu uma expedição',
  'work.expedition.cancelled': 'cancelou uma expedição',
  'work.expedition.updated': 'alterou uma expedição',
  'work.expedition.answers_changed': 'alterou as respostas de uma expedição',
  'work.expedition.task_added': 'incluiu uma tarefa em uma expedição',
  'work.expedition.recipient_added': 'incluiu um destinatário em uma expedição',
  'work.expedition.migrated_template': 'atualizou uma expedição para a versão nova do modelo',
  'work.expedition.compliance_recorded': 'registrou o cumprimento de uma expedição',
  'work.expedition.compliance_closed': 'encerrou o cumprimento de uma expedição',
  'work.expedition_catalog.initialized': 'preparou o cadastro de expedições',
  'work.expedition_template.published': 'publicou um modelo de expedição',
  'work.expedition_template.archived': 'arquivou um modelo de expedição',
  'work.expedition_template.deleted': 'excluiu um modelo de expedição',
  'work.expedition_template.draft_discarded': 'descartou o rascunho de um modelo de expedição',
  'work.signature.requested': 'pediu uma assinatura',
  'work.signature.completed': 'deu baixa em uma assinatura',
  'work.signature.withdrawn': 'retirou um pedido de assinatura',
  'work.signature.settings_changed': 'alterou a configuração das assinaturas',
  'work.control_list.entry_skipped': 'concluiu uma tarefa sem incluir ninguém na lista de controle',
  'work.control_list.review_opened': 'abriu a revisão de um registro de lista de controle',
  'message.contact.verified': 'confirmou o e-mail em que recebe os avisos',
  'message.contact.account': 'voltou a receber os avisos no e-mail do cadastro',
  'message.contact.removed': 'deixou de receber os avisos por e-mail',
  'message.whatsapp.connected': 'conectou o WhatsApp em que recebe os avisos',
  'message.whatsapp.disconnected': 'deixou de receber os avisos pelo WhatsApp',
  'work.assignment.changed': 'trocou o responsável por uma tarefa',
  'work.assignment.confirmed': 'confirmou o responsável por uma tarefa',
  'work.allocation.manual': 'definiu o responsável por uma tarefa',
  'work.movement.linked': 'vinculou uma tarefa a um andamento do tribunal',
  'work.movement.unlinked': 'desvinculou uma tarefa de um andamento do tribunal',
  'work.configuration.item_type_created': 'criou um tipo de tarefa',
  'work.configuration.item_type_updated': 'alterou um tipo de tarefa',
  'work.configuration.item_type_archived': 'arquivou um tipo de tarefa',
  'work.configuration.stage_added': 'incluiu uma etapa no fluxo de trabalho',
  'work.configuration.stage_renamed': 'renomeou uma etapa do fluxo de trabalho',
  'work.configuration.transitions_replaced': 'redefiniu as passagens entre as etapas do fluxo de trabalho',
  'work.ordering_weights.changed': 'alterou os pesos que ordenam as tarefas',
  'work.production_policy.activated': 'ativou uma política de produção',
  'work.production_policy.previewed': 'simulou a distribuição de tarefas',
  'work.production_policy.eligibility_changed': 'definiu quem participa da distribuição de tarefas',
  'work.task_catalog.initialized': 'preparou o cadastro de tarefas',
  'work.task_type.default_assignee.changed': 'alterou o responsável padrão de um tipo de tarefa',
  'work.type.movements.updated': 'definiu os andamentos ligados a um tipo de tarefa',
  'unit.initial_load.applied': 'aplicou a carga inicial da unidade',
};

/** Texto para qualquer evento sem frase própria: o verbo vem do fim do código, o objeto do tipo de recurso. */
function genericAudit(action: string, resourceType: string, data: Record<string, unknown>, who: string): AuditText | null {
  const [topic] = topicsOf(action);
  if (!topic) return null;
  // Imputação e suspensão: quem lê a auditoria pode não alcançar o processo, então crime, datas e pena ficam só no registro.
  if (PHRASES[action]) return { topic, text: `${who} ${PHRASES[action]}.`, changes: action.startsWith('process.charge') ? [] : changesOf(data) };
  const last = action.split('.').at(-1) ?? '';
  const verb = VERBS[last] ?? 'registrou uma ação em';
  const object = action === 'process.content.accessed' ? 'um processo sigiloso' : RESOURCES[resourceType] ?? 'um registro';
  return { topic, text: `${who} ${verb} ${object}.`, changes: changesOf(data) };
}

const contactCount = (count: unknown) => (Number(count) === 1 ? '1 contato' : `${(Number(count) || 0).toLocaleString('pt-BR')} contatos`);

export function describeAudit(action: string, resourceId: string, data: Record<string, unknown>, names: AuditNames, resourceType = ''): AuditText | null {
  const who = names.actor;
  const target = names.affected ?? resourceId;
  switch (action) {
    case 'authorization.unit.projected':
      return { topic: 'access', text: `${who} entrou na unidade com o perfil ${profileName(data.role)}, pelo aceite do convite no portal.`, changes: [] };
    case 'authorization.member.invited':
      return { topic: 'access', text: `${who} convidou ${data.emailMasked ?? 'uma pessoa'} para a unidade com o perfil ${profileName(data.role)}.`, changes: [] };
    case 'person.imported':
      return { topic: 'people', text: `${who} importou ${contactCount(data.created)} de uma planilha.`, changes: [] };
    case 'person.exported':
      return { topic: 'people', text: `${who} exportou ${contactCount(data.exported)} para uma planilha${data.documents === true ? ', com CPF e CNPJ' : ''}.`, changes: [] };
    case 'process.custody.created':
      return { topic: 'processes', text: `${who} registrou a prisão de um réu em um processo.`, changes: [] };
    case 'process.custody.updated':
      return { topic: 'processes', text: `${who} alterou os dados da prisão de um réu.`, changes: [] };
    case 'process.custody.decision_added':
      return { topic: 'processes', text: `${who} registrou uma decisão na prisão de um réu.`, changes: [] };
    case 'process.custody.decision_removed':
      return { topic: 'processes', text: `${who} excluiu uma decisão do histórico da prisão de um réu.`, changes: [] };
    case 'process.custody.ended':
      return { topic: 'processes', text: `${who} registrou o fim da prisão de um réu.`, changes: [] };
    case 'authorization.member.registered':
      return { topic: 'access', text: `${who} cadastrou ${data.emailMasked ?? 'uma pessoa'} na unidade com o perfil ${profileName(data.role)}.`, changes: [] };
    case 'authorization.member.invite.failed':
    case 'authorization.member.register.failed':
      return { topic: 'access', text: `${who} tentou ${action.endsWith('invite.failed') ? 'convidar' : 'cadastrar'} ${data.emailMasked ?? 'uma pessoa'}, mas o pedido não foi concluído.`, changes: [] };
    case 'authorization.member.identity.linked':
      return { topic: 'access', text: `${who} vinculou o CPF de ${target}.`, changes: [] };
    case 'authorization.member.profile.changed': {
      const codes = Array.isArray(data.profileCodes) ? data.profileCodes : [];
      return { topic: 'access', text: `${who} definiu os perfis de ${target}: ${codes.map((code) => profileName(code, names.profiles)).join(', ') || 'nenhum'}.`, changes: [] };
    }
    case 'authorization.member.sector_permissions.changed': {
      const overrides = Array.isArray(data.overrides) ? data.overrides.length : 0;
      return { topic: 'access', text: overrides
        ? `${who} definiu ${overrides === 1 ? '1 ajuste' : `${overrides} ajustes`} de permissão de ${target} em um setor.`
        : `${who} removeu os ajustes de permissão de ${target} em um setor.`, changes: [] };
    }
    case 'authorization.member.activated':
      return { topic: 'access', text: `${who} reativou o acesso de ${target}.`, changes: [{ label: 'Acesso', before: 'Suspenso', after: 'Ativo' }] };
    case 'authorization.member.suspended':
      return { topic: 'access', text: `${who} suspendeu o acesso de ${target}.`, changes: [{ label: 'Acesso', before: 'Ativo', after: 'Suspenso' }] };
    case 'authorization.active_profile.changed':
      return { topic: 'access', text: `${who} trocou o perfil em uso.`, changes: [{ label: 'Perfil em uso', before: data.from ? profileName(data.from) : 'todos os perfis', after: data.to ? profileName(data.to) : 'todos os perfis' }] };
    case 'authorization.profile.created':
      return { topic: 'profiles', text: `${who} criou ${names.profiles?.has(resourceId) ? `o perfil ${names.profiles.get(resourceId)}` : 'um perfil'} com base em ${profileName(data.baseRole)} e ${count(data.permissionCount)}.`, changes: [] };
    case 'authorization.profile.permissions.updated':
      return { topic: 'profiles', text: `${who} alterou as permissões de ${profileName(resourceId, names.profiles)}, que passou a ter ${count(data.permissionCount)}.`, changes: [] };
    case 'authorization.substitute.assigned':
      return { topic: 'substitutes', text: `${who} designou um substituto para ${target}, de ${period(data.validFrom, data.validUntil ?? data.validFrom)}.`, changes: [] };
    case 'authorization.substitute.revoked':
      return { topic: 'substitutes', text: `${who} encerrou a substituição de ${target}.`, changes: [] };
    case 'agenda.event.created':
    case 'agenda.event.deleted': {
      const created = action.endsWith('created');
      const kind = eventKinds[String(data.kind)] ?? 'evento';
      return { topic: 'agenda', text: `${who} ${created ? 'incluiu' : 'excluiu'} o ${kind} “${String(data.description ?? '')}” em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    }
    case 'agenda.event.updated': {
      const before = record(data.previous);
      const changes: AuditChange[] = [];
      if (before.description !== data.description) changes.push({ label: 'Descrição', before: String(before.description ?? ''), after: String(data.description ?? '') });
      if (before.startsOn !== data.startsOn || before.endsOn !== data.endsOn) changes.push({ label: 'Período', before: period(before.startsOn, before.endsOn), after: period(data.startsOn, data.endsOn) });
      if (before.kind !== data.kind) changes.push({ label: 'Tipo', before: eventKinds[String(before.kind)] ?? '', after: eventKinds[String(data.kind)] ?? '' });
      return { topic: 'agenda', text: `${who} alterou o evento “${String(data.description ?? '')}”.`, changes };
    }
    case 'agenda.absence.created':
      return { topic: 'absences', text: `${who} registrou o afastamento de ${target} em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.requested':
      return { topic: 'absences', text: `${who} pediu afastamento em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.request_approved':
      return { topic: 'absences', text: `${who} aprovou o pedido de afastamento de ${target} em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.request_rejected':
      return { topic: 'absences', text: `${who} recusou o pedido de afastamento de ${target} em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.request_cancelled':
      return { topic: 'absences', text: `${who} desistiu do pedido de afastamento em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.deleted':
      return { topic: 'absences', text: `${who} excluiu o afastamento de ${target} em ${period(data.startsOn, data.endsOn)}.`, changes: [] };
    case 'agenda.absence.updated': {
      const before = record(data.previous);
      return {
        topic: 'absences', text: `${who} alterou o afastamento de ${target}.`,
        changes: before.startsOn !== data.startsOn || before.endsOn !== data.endsOn
          ? [{ label: 'Período', before: period(before.startsOn, before.endsOn), after: period(data.startsOn, data.endsOn) }] : [],
      };
    }
    case 'unit.policy.changed': {
      const enabled = data.enabled === true;
      return {
        topic: 'policies', text: `${who} ${enabled ? 'ligou' : 'desligou'} a política “${String(data.name ?? resourceId)}”.`,
        changes: [{ label: String(data.name ?? resourceId), before: data.previous ? 'Ligada' : 'Desligada', after: enabled ? 'Ligada' : 'Desligada' }],
      };
    }
    case 'unit.profile.updated':
      return { topic: 'policies', text: `${who} alterou os dados da unidade.`, changes: changesOf(data) };
    case 'process.updated':
      if (data.source === 'datajud') return { topic: 'processes', text: 'O DataJud preencheu classe ou assuntos que faltavam no processo.', changes: changesOf(data) };
      return { topic: 'processes', text: `${who} alterou o cadastro do processo.`, changes: changesOf(data) };
    case 'process.situation.changed':
      return { topic: 'processes', text: `${who} alterou a situação do processo.`, changes: changesOf(data) };
    case 'process.inclusion.granted':
      return { topic: 'processes', text: `${who} concedeu inclusão a ${names.affected ?? String(data.includedSubject ?? 'uma pessoa')}.`, changes: [] };
    case 'process.inclusion.revoked':
      return { topic: 'processes', text: `${who} revogou a inclusão de ${names.affected ?? String(data.includedSubject ?? 'uma pessoa')}.`, changes: [] };
    case 'process.inclusion.autogranted':
      return { topic: 'processes', text: `${who} recebeu inclusão automática neste processo.`, changes: [] };
    case 'work.document_number.issued':
      return { topic: 'work', text: `${who} concluiu uma tarefa e gerou o número ${String(data.type ?? 'do documento')} ${String(data.number ?? '')}/${String(data.year ?? '')}, setor ${String(data.sector ?? 'não informado')}.`, changes: [] };
    case 'work.document_number.start_set':
      return { topic: 'work', text: `${who} informou ${String(data.lastNumber ?? '')} como o último número de ${String(data.type ?? 'documento')} já usado em ${String(data.year ?? '')}, setor ${String(data.sector ?? 'não informado')}.`, changes: [] };
    case 'work.signature.returned':
      return { topic: 'expeditions', text: `${who} devolveu uma assinatura para a tarefa anterior${data.reason ? `: ${String(data.reason)}` : ''}.`, changes: [] };
    case 'work.document_type.created':
      return { topic: 'work', text: `${who} criou o tipo de documento “${String(data.name ?? '')}”.`, changes: [] };
    // A consulta termina sozinha: quem a pediu, ou pediu a última, não fez nada neste momento.
    case 'process.consultation.completed':
      return { topic: 'processes', text: `A consulta de um processo ao ${SOURCE_NAMES[String(data.source)] ?? 'tribunal'} terminou.`, changes: [] };
    case 'process.consultation.movement': {
      const source = SOURCE_NAMES[String(data.source)] ?? 'tribunal';
      return { topic: 'processes', text: data.outcome === 'applied' ? `Um andamento do ${source} mudou o setor de um processo.`
        : data.outcome === 'failed' ? `Um andamento do ${source} deveria mudar o setor de um processo, mas a mudança falhou.`
          : `Um andamento do ${source} foi analisado e não mudou o setor do processo.`, changes: [] };
    }
    default:
      return genericAudit(action, resourceType, data, who);
  }
}
