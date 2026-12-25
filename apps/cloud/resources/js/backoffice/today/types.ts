import type { State } from '../shared/format';

export type Area = 'cobranca' | 'law' | 'acessos';

export interface Decision {
    id: string;
    area: Area;
    kind: 'atraso' | 'divergencia' | 'reembolso' | 'unidade' | 'recuperacao' | 'chamado';
    title: string;
    note: string | null;
    amount: number | null;
    company: { id: string; name: string };
    since: string | null;
    due_at: string | null;
    overdue: boolean;
}

/** null na parte que o perfil não pode consultar; em counts, a área nem aparece. */
export interface TodayResponse {
    metrics: {
        mrr: number;
        mrr_new: number;
        active_subscriptions: number;
        new_subscriptions: number;
        overdue: { amount: number; count: number } | null;
        units: { linked: number; total: number; stopped: number } | null;
    };
    decisions: { counts: Partial<Record<Area, number>>; overdue: number; items: Decision[] };
    upcoming: Record<'renewals' | 'vouchers' | 'company_invitations' | 'admin_invitations', number | null>;
    services: { code: string; state: State }[] | null;
}
