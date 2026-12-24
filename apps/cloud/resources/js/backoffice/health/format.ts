import { type Label, moment, money, readable } from '../shared/format';
import type { State, TrailEvent } from './types';

const day = (value: Date) => value.toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' });

/** "Hoje, 11:15" no próprio dia; nos demais, a data completa. */
export const recent = (value: string) => {
    const date = new Date(value);
    return day(date) === day(new Date()) ? `Hoje, ${date.toLocaleTimeString('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' })}` : moment(value);
};

/** Há quanto tempo o pedido mais antigo espera. */
export const waitingFor = (since: string) => {
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 60_000));
    if (minutes < 60) return `${minutes} min`;
    return minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} dias`;
};

export const STATES: Record<State, Label> = {
    normal: ['Normal', 'success'], atencao: ['Atenção', 'warning'], parado: ['Parado', 'danger'], inativo: ['Sem uso', 'secondary'], sem_registro: ['Sem registro', 'secondary'],
};

export const SERVICES: Record<string, [name: string, note: string]> = {
    law_resumo: ['Fokus Law: plano e módulos', 'Envio a cada 15 minutos'],
    law_lotacao: ['Fokus Law: lotações', 'Envio a cada mudança'],
    mercado_pago: ['Mercado Pago', 'Avisos de pagamento'],
    email: ['E-mail', 'Convites, códigos e avisos'],
    lead_uso: ['Fokus Lead: uso', 'Recebido uma vez por dia'],
};

const ACTORS: Record<string, string> = { customer: 'Pessoa da empresa', anonymous: 'Não identificado', gateway: 'Mercado Pago', system: 'Rotina do sistema' };
export const actorName = ({ actor, actor_type: type }: Pick<TrailEvent, 'actor' | 'actor_type'>) => actor ?? ACTORS[type] ?? 'Conta removida';

export const CHANNELS: Record<string, string> = { scheduler: 'Rotina agendada', webhook: 'Aviso do Mercado Pago', cli: 'Comando interno', http: 'Requisição ao servidor' };

const ENTITIES: Record<string, string> = {
    billing_checkout_attempt: 'Tentativa de cobrança', catalog_publication: 'Publicação do catálogo', company: 'Empresa', company_membership: 'Vínculo com a empresa', law_unit: 'Unidade', module: 'Módulo',
    payment: 'Pagamento', payment_reconciliation_alert: 'Divergência', plan: 'Plano', platform_admin: 'Administrador', platform_support_session: 'Acesso de suporte', product: 'Produto',
    product_interest: 'Interessado', refund_request: 'Reembolso', subscription: 'Assinatura', support_ticket: 'Chamado', usage_ingestion_credential: 'Credencial de uso', user: 'Usuário',
    voucher: 'Voucher', voucher_code_batch: 'Lote de códigos',
};
export const entityName = (code: string) => ENTITIES[code] ?? readable(code);

const FIELDS: Record<string, string> = {
    active: 'Ativo', amount: 'Valor', available_standalone: 'Vendido separado', base_amount: 'Valor de base', base_name: 'Nome base', benefit_duration: 'Duração do benefício', benefit_ends_at: 'Fim do benefício', capability_codes: 'Funções', capability_custom_names: 'Nomes das funções', category: 'Categoria', code: 'Código',
    commercial_content: 'Texto comercial', commercial_description: 'Descrição comercial', context_code: 'Contexto', deactivated_at: 'Desativação', dependency_ids: 'Módulos exigidos', description: 'Descrição', discount_amount: 'Desconto', discount_type: 'Tipo de desconto',
    discount_value: 'Valor do desconto', display_order: 'Ordem de exibição', email: 'E-mail', ends_at: 'Fim', featured: 'Destaque', fields: 'Campos alterados', grace_ends_at: 'Fim da tolerância', impact: 'Alcance', incompatibility_ids: 'Módulos incompatíveis',
    internal_status: 'Situação no Cloud', law_unit_id: 'Unidade', legal_name: 'Razão social', locked_until: 'Bloqueio até', manual_blocked_at: 'Bloqueio pela equipe', mercado_pago_status: 'Situação no Mercado Pago',
    module_code: 'Código do módulo', module_ids: 'Módulos', monthly_amount: 'Valor mensal', monthly_price: 'Preço mensal', name: 'Nome', notes: 'Observações', origin: 'Origem', personalizations: 'Personalizações', plan_id: 'Plano', price_is_estimate: 'Preço estimado', product_id: 'Produto', public_name: 'Nome público',
    published_version: 'Versão publicada', redemption_limit: 'Limite de resgates', redemption_limit_per_company: 'Limite por empresa', refund_amount: 'Valor do reembolso', role: 'Papel', role_id: 'Papel',
    segment: 'Segmento', segments: 'Segmentos', starts_at: 'Início', status: 'Situação', subscription_id: 'Assinatura', system: 'Sistema', technical_description: 'Descrição técnica', trade_name: 'Nome fantasia', type: 'Tipo',
};
export const fieldName = (code: string) => FIELDS[code] ?? readable(code);

const MONEY = new Set(['amount', 'base_amount', 'discount_amount', 'monthly_amount', 'monthly_price', 'refund_amount']);
const BOOLEANS: Record<string, string> = { true: 'Sim', false: 'Não' };
/** O servidor manda o texto gravado; dinheiro, data e sim ou não aparecem como no resto do sistema. */
export const fieldValue = (field: string, value: string | null) => {
    if (!value) return 'Vazio';
    if (MONEY.has(field) && Number.isFinite(Number(value))) return money(Number(value));
    if (/^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(value)) return moment(value);
    return BOOLEANS[value] ?? value;
};
