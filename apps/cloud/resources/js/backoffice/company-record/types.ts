export type UnitState = 'atualizada' | 'desatualizada' | 'sem_envio' | 'sem_vinculo';

export interface UnitModule {
    code: string;
    name: string;
    status: string;
    state: 'recebido' | 'aguardando' | 'a_retirar';
}

export interface Delivery {
    id: string;
    kind: 'resumo' | 'lotacao';
    status: 'aceito' | 'falhou';
    reason: 'sem_resposta' | 'recusado' | null;
    http_status: number | null;
    attempted_at: string;
}

export interface LawUnit {
    id: string;
    name: string;
    status: string;
    time_zone: string;
    state: UnitState;
    people: number;
    pending_people: number;
    last_accepted_at: string | null;
    modules: UnitModule[];
    deliveries: Delivery[];
}

/** Unidade ativa do Law que ainda não está ligada a nenhuma do Cloud. */
export interface LawUnitOption { id: string; name: string; organization: string; people: number }
export interface LawUnitOptions { state: 'normal' | 'sem_configuracao' | 'sem_resposta' | 'recusado'; linked: number; units: LawUnitOption[] }

/** Créditos do WhatsApp da unidade. O saldo é nulo quando o Law não pôde ser consultado. */
export interface MessageCredits {
    state: 'normal' | 'sem_configuracao' | 'sem_resposta' | 'recusado';
    balance: number | null;
    granted: number | null;
    max_courtesy: number;
    grants: { id: string; amount: number; reason: string; created_by: string | null; created_at: string; delivered: boolean }[];
    /** Nulo para quem não vê pagamentos. */
    sales: CreditSales | null;
}

export type CreditOrderStatus = 'aguardando_pagamento' | 'pago' | 'devolvendo' | 'devolvido' | 'estornado';
export interface CreditSales {
    /** Pacote mensal em vigor. Sem confirmação, o Mercado Pago ainda não recebeu o valor novo da fatura. */
    pack: { credits: number; amount: number; created_at: string; confirmed: boolean } | null;
    received: number;
    refunded: number;
    orders: {
        id: string; kind: 'top_up' | 'monthly'; credits: number; amount: number; status: CreditOrderStatus; created_at: string; paid_at: string | null; expires_at: string | null;
        refund_amount: number | null; revoked_credits: number | null; refund_refused: boolean; delivered: boolean;
    }[];
}

export interface Subscription {
    id: string;
    product_name: string;
    plan_name: string | null;
    status: string;
    billing_cycle: string | null;
    monthly_amount: number | null;
}

export interface Activity {
    id: string;
    type: string;
    status: string;
    amount: number | null;
    at: string;
}

export interface CompanyRecord {
    company: {
        id: string;
        legal_name: string;
        status: string;
        created_at: string | null;
        document_type: string;
        document_masked: string;
        admin: { name: string; email_masked: string } | null;
    };
    people: number;
    subscriptions: Subscription[];
    activity: Activity[];
    law: {
        enabled: boolean;
        contract: { plan_name: string | null; status: string; valid_until: string | null; modules: { code: string; name: string }[] } | null;
        units: LawUnit[];
    };
    can_resend: boolean;
    /** Chamados abertos; nulo para quem não atende empresas. */
    support: {
        open: number;
        tickets: { id: number; code: string; subject: string; unit: string | null; opened_at: string }[];
        /** Por unidade, o chamado aberto mais recente. */
        by_unit: Record<string, number>;
        /** Se quem consulta tem conta de suporte no Law; nulo para quem não pode entrar. */
        law_account: boolean | null;
    } | null;
}

export interface Contract extends Subscription {
    base_monthly_amount: number | null;
    current_period_starts_at: string | null;
    current_period_ends_at: string | null;
    cancel_at: string | null;
    items: { id: string; name: string; quantity: number; unit_price: number }[];
    history: { id: string; type: string; status: string; reason: string | null; created_at: string }[];
}

export interface Payment {
    id: string;
    status: string;
    amount: number;
    created_at: string;
    paid_at: string | null;
    billing_period_starts_at: string | null;
    billing_period_ends_at: string | null;
}

export interface Person {
    id: string;
    name: string;
    email: string | null;
    role: string;
    status: string;
    invitation_expires_at: string | null;
    units: { id: string; name: string; role: string; status: string; valid_until: string | null; delivery: 'aceito' | 'falhou' | null }[];
}

export interface AuditEvent {
    id: string;
    action: string;
    actor_type: string;
    actor_name: string | null;
    created_at: string;
}
