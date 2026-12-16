/**
 * Textos em português da auditoria do Sistema (REI-722). Função pura: recebe o código do evento, os dados gravados e os
 * nomes já resolvidos, e devolve a frase, o assunto e, quando há, o antes e o depois. O motivo e a observação de um
 * afastamento nunca entram aqui: a auditoria só guarda quem se afasta e o período, e este módulo só lê esses campos.
 */
export const AUDIT_TOPICS = ['access', 'profiles', 'substitutes', 'agenda', 'absences', 'policies'] as const;
export type AuditTopic = (typeof AUDIT_TOPICS)[number];

export const AUDIT_TOPIC_LABELS: Record<AuditTopic, string> = {
  access: 'Acessos', profiles: 'Perfis', substitutes: 'Substituições', agenda: 'Agenda', absences: 'Afastamentos', policies: 'Políticas da unidade',
};

/** Padrões LIKE dos códigos de evento de cada assunto; a lista é fechada para a tela nunca expor outros eventos. */
export const AUDIT_TOPIC_PATTERNS: Record<AuditTopic, readonly string[]> = {
  access: ['authorization.member.%', 'authorization.active_profile.%', 'authorization.unit.projected'],
  profiles: ['authorization.profile.%'],
  substitutes: ['authorization.substitute.%'],
  agenda: ['agenda.event.%'],
  absences: ['agenda.absence.%'],
  policies: ['unit.policy.%'],
};

export type AuditChange = { label: string; before: string; after: string };
export type AuditText = { topic: AuditTopic; text: string; changes: AuditChange[] };
export type AuditNames = { actor: string; affected: string | null };

const builtInProfiles: Record<string, string> = { administrator: 'Administrador', judge: 'Magistrada', lead: 'Chefia', server: 'Servidor' };
const eventKinds: Record<string, string> = {
  national_holiday: 'feriado nacional', state_holiday: 'feriado estadual', municipal_holiday: 'feriado municipal',
  optional_point: 'ponto facultativo', recess: 'recesso', no_office_day: 'dia sem expediente',
};

const profileName = (code: unknown): string => (typeof code === 'string' && builtInProfiles[code] ? builtInProfiles[code] : 'perfil personalizado');
const day = (value: unknown): string => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : 'data não informada');
const period = (from: unknown, to: unknown): string => (from === to ? day(from) : `${day(from)} a ${day(to)}`);
const count = (value: unknown): string => { const n = Number(value ?? 0); return `${n} ${n === 1 ? 'permissão' : 'permissões'}`; };
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

export function describeAudit(action: string, resourceId: string, data: Record<string, unknown>, names: AuditNames): AuditText | null {
  const who = names.actor;
  const target = names.affected ?? resourceId;
  switch (action) {
    case 'authorization.unit.projected':
      return { topic: 'access', text: `${who} entrou na unidade com o perfil ${profileName(data.role)}, pelo aceite do convite no portal.`, changes: [] };
    case 'authorization.member.invited':
      return { topic: 'access', text: `${who} convidou ${data.emailMasked ?? 'uma pessoa'} para a unidade com o perfil ${profileName(data.role)}.`, changes: [] };
    case 'authorization.member.registered':
      return { topic: 'access', text: `${who} cadastrou ${data.emailMasked ?? 'uma pessoa'} na unidade com o perfil ${profileName(data.role)}.`, changes: [] };
    case 'authorization.member.invite.failed':
    case 'authorization.member.register.failed':
      return { topic: 'access', text: `${who} tentou ${action.endsWith('invite.failed') ? 'convidar' : 'cadastrar'} ${data.emailMasked ?? 'uma pessoa'}, mas o pedido não foi concluído.`, changes: [] };
    case 'authorization.member.identity.linked':
      return { topic: 'access', text: `${who} vinculou o CPF de ${target}.`, changes: [] };
    case 'authorization.member.profile.changed': {
      const codes = Array.isArray(data.profileCodes) ? data.profileCodes : [];
      return { topic: 'access', text: `${who} definiu os perfis de ${target}: ${codes.map(profileName).join(', ') || 'nenhum'}.`, changes: [] };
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
      return { topic: 'profiles', text: `${who} criou um perfil com base em ${profileName(data.baseRole)} e ${count(data.permissionCount)}.`, changes: [] };
    case 'authorization.profile.permissions.updated':
      return { topic: 'profiles', text: `${who} alterou as permissões de ${profileName(resourceId)}, que passou a ter ${count(data.permissionCount)}.`, changes: [] };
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
    default:
      return null;
  }
}
