export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'secondary';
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
}
