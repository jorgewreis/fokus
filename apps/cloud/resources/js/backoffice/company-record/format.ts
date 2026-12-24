import type { Activity, AuditEvent, Delivery, Tone, UnitModule, UnitState } from './types';

const DEFAULT_ZONE = 'America/Bahia';

export const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const count = (value: number, one: string, many: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;
export const day = (value: string) => new Date(value).toLocaleDateString('pt-BR', { timeZone: DEFAULT_ZONE });
/** Dia civil AAAA-MM-DD, sem conta de fuso. */
export const civilDay = (value: string) => value.split('-').reverse().join('/');
export const moment = (value: string, timeZone = DEFAULT_ZONE) =>
    new Date(value).toLocaleString('pt-BR', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type Label = readonly [text: string, tone: Tone];

export const companyStatus: Record<string, Label> = {
    ativa: ['Ativa', 'success'], suspensa: ['Suspensa', 'warning'], pendente: ['Pendente', 'info'],
    encerrando: ['Em encerramento', 'warning'], encerrada: ['Encerrada', 'secondary'],
};
export const subscriptionStatus: Record<string, Label> = {
    ativa: ['Ativa', 'success'], aguardando_pagamento: ['Aguardando pagamento', 'info'], pendente: ['Pendente', 'info'],
    inadimplente: ['Inadimplente', 'danger'], suspensa: ['Suspensa', 'warning'],
    cancelamento_agendado: ['Cancelamento agendado', 'warning'], encerrada: ['Encerrada', 'secondary'],
};
export const paymentStatus: Record<string, Label> = {
    aguardando_pagamento: ['Aguardando pagamento', 'info'], aprovado: ['Pago', 'success'], recusado: ['Recusado', 'danger'],
    cancelado: ['Cancelado', 'secondary'], estornado: ['Estornado', 'secondary'], em_disputa: ['Em disputa', 'warning'],
};
export const changeStatus: Record<string, Label> = {
    aplicada: ['Aplicada', 'success'], agendada: ['Agendada', 'info'], falhou: ['Falhou', 'danger'],
    aguardando_pagamento: ['Aguardando pagamento', 'info'], aguardando_confirmacao: ['Aguardando confirmação', 'warning'], cancelada: ['Cancelada', 'secondary'],
};
export const personStatus: Record<string, Label> = {
    ativo: ['Ativo', 'success'], pendente: ['Convite pendente', 'info'], suspenso: ['Suspenso', 'warning'], removido: ['Removido', 'secondary'],
};
export const billingCycle: Record<string, string> = { monthly: 'Mensal', annual: 'Anual' };
export const unitState: Record<UnitState, Label> = {
    atualizada: ['Atualizada', 'success'], desatualizada: ['Desatualizada', 'danger'],
    sem_envio: ['Aguardando o primeiro envio', 'info'], sem_vinculo: ['Sem ligação', 'secondary'],
};
export const moduleState: Record<UnitModule['state'], Label> = {
    recebido: ['Recebido', 'success'], aguardando: ['Aguardando envio', 'warning'], a_retirar: ['Sai no próximo envio', 'warning'],
};
export const moduleContract: Record<string, string> = { active: 'Contratado', suspended: 'Suspenso', expired: 'Encerrado' };

const activityType: Record<string, string> = {
    cadastro: 'Empresa cadastrada', convite: 'Convite enviado',
    pagamento: 'Pagamento', upgrade: 'Mudança para plano maior', downgrade: 'Mudança para plano menor', suspensao: 'Suspensão',
    reativacao: 'Reativação', cancelamento: 'Cancelamento', cancelamento_imediato: 'Cancelamento imediato', renovacao: 'Renovação', override: 'Ajuste manual de valor',
};
/** Código sem texto próprio aparece legível, em vez de sumir. */
export const readable = (code: string) => {
    const text = code.replaceAll('_', ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
};
export const activityLabel = (type: string) => activityType[type] ?? readable(type);
const invitationStatus: Record<string, string> = { aceito: 'Aceito', pendente: 'Aguardando aceite', vencido: 'O prazo venceu sem aceite' };
export const activityDetail = ({ type, status, amount }: Activity) => {
    if (type === 'cadastro') return null;
    if (type === 'convite') return invitationStatus[status] ?? readable(status);
    const text = type === 'pagamento' ? paymentStatus[status]?.[0] ?? readable(status) : readable(status);
    return amount === null ? text : `${text}, ${money(amount)}`;
};

export const deliveryLabel = ({ kind, status, reason, http_status }: Delivery) => {
    const subject = kind === 'resumo' ? 'Plano e módulos' : 'Acesso de uma pessoa';
    if (status === 'aceito') return { subject, result: 'Aceito pelo Law' };
    return { subject, result: reason === 'sem_resposta' ? 'O Law não respondeu' : `O Law recusou o envio${http_status ? ` (${http_status})` : ''}` };
};

const auditAction: Record<string, string> = {
    'backoffice.company_created': 'Empresa cadastrada', 'backoffice.company_updated': 'Cadastro da empresa alterado',
    'backoffice.company_status_changed': 'Situação da empresa alterada', 'backoffice.company_viewed': 'Ficha da empresa aberta',
    'backoffice.company_people_viewed': 'Pessoas da empresa consultadas', 'backoffice.external_user_invited': 'Pessoa convidada',
    'backoffice.law_unit_resent': 'Dados da unidade reenviados ao Law', 'backoffice.payment_viewed': 'Pagamento consultado',
    'backoffice.refund_requested': 'Reembolso solicitado', 'backoffice.refund_viewed': 'Reembolso consultado',
    'backoffice.reconciliation_detail_viewed': 'Conciliação consultada', 'backoffice.subscription_viewed': 'Assinatura consultada',
    'backoffice.subscription_checkout_created': 'Cobrança assistida criada', 'backoffice.subscription_change_cancelled': 'Mudança de contrato cancelada',
    'backoffice.subscription_free_voucher_activated': 'Voucher gratuito ativado', 'backoffice.subscription_public_name_updated': 'Nome público da assinatura alterado',
    'backoffice.support_access_started': 'Acesso de suporte iniciado', 'backoffice.support_access_ended': 'Acesso de suporte encerrado',
    'billing.payment_status_updated': 'Situação do pagamento atualizada', 'billing.payment_refunded': 'Pagamento reembolsado',
    'billing.payment_reconciled': 'Pagamento conciliado', 'billing.reconciliation_alert_opened': 'Alerta de conciliação aberto',
    'billing.refund_approved': 'Reembolso aprovado', 'billing.refund_refused': 'Reembolso recusado', 'billing.refund_executed': 'Reembolso executado',
    'billing.subscription_status_updated': 'Situação da assinatura atualizada', 'billing.subscription_reconciled': 'Assinatura conciliada',
    'billing.subscription_suspended_for_delinquency': 'Assinatura suspensa por inadimplência', 'billing.subscription_trial_expired': 'Período de teste encerrado',
    subscription_change_applied: 'Mudança de contrato aplicada',
};
/** Ação sem texto próprio aparece como o código legível, para nenhum evento ficar de fora. */
export const auditLabel = (action: string) => auditAction[action] ?? readable(action.replace(/^[a-z]+\./, ''));
const auditActors: Record<string, string> = { gateway: 'Mercado Pago', system: 'Rotina do sistema', customer: 'Pessoa da empresa' };
export const auditActor = ({ actor_name, actor_type }: AuditEvent) => actor_name ?? auditActors[actor_type] ?? 'Não identificado';
