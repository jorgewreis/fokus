import { type Label, readable } from '../shared/format';
import type { Admin } from './types';

export const ROLES: Record<string, string> = { superadministrador: 'Superadministrador', administrador_comercial: 'Administrador comercial' };
export const roleName = (code: string | null) => (code ? ROLES[code] ?? readable(code) : 'Sem papel');

export const SITUATIONS: Record<string, Label> = {
    ativo: ['Ativo', 'success'],
    convite_enviado: ['Convite enviado', 'info'],
    convite_vencido: ['Convite vencido', 'warning'],
    suspenso: ['Suspenso', 'warning'],
    bloqueado: ['Bloqueado', 'warning'],
    bloqueio_temporario: ['Bloqueado por tentativas', 'warning'],
    desativado: ['Desativado', 'secondary'],
};

export const situation = ({ status, awaiting_activation: awaiting, invitation_expires_at: expires }: Admin) => {
    if (!awaiting) return status;
    return expires && new Date(expires) > new Date() ? 'convite_enviado' : 'convite_vencido';
};

const EVENTS: Record<string, string> = {
    'backoffice.admin_invited': 'Convite enviado', 'backoffice.admin_invitation_resent': 'Convite reenviado',
    'backoffice.admin_invitation_accepted': 'Conta ativada', 'backoffice.admin_profile_updated': 'Dados da conta alterados',
    'backoffice.admin_email_changed': 'E-mail alterado', 'backoffice.admin_role_changed': 'Papel alterado',
    'backoffice.admin_blocked': 'Conta bloqueada', 'backoffice.admin_unblocked': 'Conta desbloqueada',
    'backoffice.admin_deactivated': 'Conta desativada', 'backoffice.admin_session_ended': 'Sessão encerrada',
    'backoffice.account_temporarily_locked': 'Bloqueio temporário por tentativas', 'backoffice.account_manually_blocked': 'Conta bloqueada por tentativas',
    'backoffice.login_succeeded': 'Entrou no backoffice', 'backoffice.login_failed': 'Senha recusada', 'backoffice.login_origin_locked': 'Origem bloqueada por tentativas',
    'backoffice.mfa_requested': 'Senha aceita, aguardando o código', 'backoffice.mfa_failed': 'Código do autenticador recusado', 'backoffice.mfa_enrolled': 'Autenticador cadastrado',
    'backoffice.mfa_reset_requested': 'Redefinição do autenticador pedida', 'backoffice.mfa_self_reset': 'Autenticador redefinido',
    'backoffice.user_detail_viewed': 'Dados da conta consultados', 'backoffice.platform_admin_security_events_viewed': 'Eventos de segurança consultados',
};
export const eventName = (action: string) => EVENTS[action] ?? readable(action.replace(/^[a-z]+\./, ''));

/** Consultas à própria tela de administradores: só repetiriam que ela foi aberta. */
export const isView = (action: string) => action.endsWith('_viewed');

export const TICKET_STATUS: Record<string, Label> = { aberto: ['Aberto', 'info'], resolvido: ['Resolvido', 'success'] };

const TICKET_EVENTS: Record<string, string> = {
    'backoffice.support_ticket_opened': 'Chamado aberto', 'backoffice.support_ticket_resolved': 'Chamado resolvido',
    'backoffice.support_ticket_reopened': 'Chamado reaberto', 'backoffice.support_ticket_law_entry': 'Abriu a entrada no Law',
};
export const ticketEventName = (action: string) => TICKET_EVENTS[action] ?? eventName(action);

const BROWSERS: [RegExp, string][] = [[/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'Mac'], [/Linux/, 'Linux']];
const find = (list: [RegExp, string][], text: string) => list.find(([pattern]) => pattern.test(text))?.[1];

/** "Edge no Windows": o bastante para a pessoa reconhecer o aparelho. */
export const device = (userAgent: string | null) => {
    const [browser, system] = [find(BROWSERS, userAgent ?? ''), find(SYSTEMS, userAgent ?? '')];
    if (!browser && !system) return 'Aparelho não identificado';
    return [browser ?? 'Navegador não identificado', system && `no ${system}`].filter(Boolean).join(' ');
};

/** As permissões por assunto, com o texto da tela. Uma nova, ainda sem texto, aparece em "Outras" com o nome do servidor. */
export const PERMISSIONS: [group: string, items: Record<string, string>][] = [
    ['Geral', { 'platform.access': 'Entrar no backoffice', 'platform.dashboard.view': 'Consultar o painel' }],
    ['Clientes', {
        'platform.companies.view': 'Consultar empresas', 'platform.companies.manage': 'Gerir empresas', 'platform.users.view': 'Consultar usuários',
        'platform.product_interests.manage': 'Gerir interessados', 'platform.law_support': 'Entrar como suporte no Fokus Law',
    }],
    ['Cobrança', {
        'platform.subscriptions.manage': 'Gerir assinaturas', 'platform.payments.view': 'Consultar pagamentos', 'platform.vouchers.manage': 'Gerir vouchers',
        'platform.commercial.override': 'Conceder condição comercial fora da regra', 'platform.refunds.request': 'Pedir reembolso', 'platform.refunds.approve': 'Aprovar reembolso',
        'platform.refunds.execute': 'Executar reembolso', 'platform.reconciliation.view': 'Consultar a conciliação', 'platform.reconciliation.manage': 'Corrigir a conciliação',
    }],
    ['Catálogo', { 'platform.catalog.manage': 'Gerir o catálogo', 'platform.catalog.publish': 'Publicar o catálogo' }],
    ['Equipe e auditoria', {
        'platform.security.manage': 'Gerir a segurança e os administradores', 'platform.audit.view_commercial': 'Consultar a auditoria comercial', 'platform.audit.view_all': 'Consultar a auditoria completa',
    }],
];
