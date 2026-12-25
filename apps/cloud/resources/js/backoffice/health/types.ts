import type { State } from '../shared/format';
import type { Page } from '../shared/pagination';

export interface Service {
    code: string;
    state: State;
    last_success_at: string | null;
    failures: number;
    /** Só nos envios ao Law: as unidades que pararam. */
    units?: { total: number; first: { id: string; name: string; company_id: string }[] };
}

export interface Routine {
    code: string;
    name: string;
    schedule: string;
    state: State;
    last_success_at: string | null;
    last_failure_at: string | null;
    failures: number;
}

export interface HealthResponse {
    checked_at: string;
    scheduler: { state: State; last_run_at: string | null };
    services: Service[];
    routines: Routine[];
    can_resend: boolean;
}

export interface LawUnit {
    id: string;
    name: string;
    company_id: string;
    company_name: string;
    waiting: number;
    failed: number;
    oldest_waiting_at: string | null;
}

export interface LawResponse {
    state: 'normal' | 'sem_unidade' | 'sem_configuracao' | 'sem_resposta' | 'recusado';
    worker_enabled: boolean | null;
    total: number;
    units: LawUnit[];
}

export interface ResendResponse { accepted: number; refused: number; remaining: number }

export interface TrailEvent {
    id: string;
    kind: 'acao' | 'acesso';
    title: string;
    actor: string | null;
    actor_type: string;
    company: { id: string; name: string } | null;
    entity_type: string | null;
    entity_id: string | null;
    reason: string | null;
    ticket: string | null;
    changes: { field: string; before: string | null; after: string | null }[];
    /** Resultado do acesso; nulo nas ações. */
    failed: boolean | null;
    email: string | null;
    ip_address: string | null;
    user_agent: string | null;
    created_at: string;
}

export interface TrailResponse extends Page<TrailEvent> { sees_access: boolean }

export interface SystemEvent {
    id: string;
    title: string;
    actor_type: string;
    entity_type: string | null;
    entity_id: string | null;
    company_id: string | null;
    company_name: string | null;
    reason: string | null;
    origin_channel: string | null;
    origin_context: string | null;
    correlation_id: string | null;
    created_at: string;
}

export interface LawNotice {
    id: string;
    kind: string;
    message: string;
    company: { id: string; name: string } | null;
    starts_at: string;
    ends_at: string;
    state: 'agendado' | 'no_ar' | 'encerrado';
    /** O Law ainda não confirmou a última mudança; o Cloud repete o envio a cada 5 minutos. */
    awaiting_law: boolean;
    created_by: string | null;
    ended_by: string | null;
}
export interface NoticeCompany { id: string; name: string; units: number }
