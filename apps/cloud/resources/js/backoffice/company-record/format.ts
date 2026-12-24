import type { Delivery, Tone, UnitModule, UnitState } from './types';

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
export const unitState: Record<UnitState, Label> = {
    atualizada: ['Atualizada', 'success'], desatualizada: ['Desatualizada', 'danger'],
    sem_envio: ['Aguardando o primeiro envio', 'info'], sem_vinculo: ['Sem ligação', 'secondary'],
};
export const moduleState: Record<UnitModule['state'], Label> = {
    recebido: ['Recebido', 'success'], aguardando: ['Aguardando envio', 'warning'], a_retirar: ['Sai no próximo envio', 'warning'],
};
export const moduleContract: Record<string, string> = { active: 'Contratado', suspended: 'Suspenso', expired: 'Encerrado' };

const activityType: Record<string, string> = {
    pagamento: 'Pagamento', upgrade: 'Mudança para plano maior', downgrade: 'Mudança para plano menor', suspensao: 'Suspensão',
    reativacao: 'Reativação', cancelamento: 'Cancelamento', cancelamento_imediato: 'Cancelamento imediato', renovacao: 'Renovação',
};
/** Código sem texto próprio aparece legível, em vez de sumir. */
export const readable = (code: string) => {
    const text = code.replaceAll('_', ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
};
export const activityLabel = (type: string) => activityType[type] ?? readable(type);

export const deliveryLabel = ({ kind, status, reason, http_status }: Delivery) => {
    const subject = kind === 'resumo' ? 'Plano e módulos' : 'Acesso de uma pessoa';
    if (status === 'aceito') return { subject, result: 'Aceito pelo Law' };
    return { subject, result: reason === 'sem_resposta' ? 'O Law não respondeu' : `O Law recusou o envio${http_status ? ` (${http_status})` : ''}` };
};
