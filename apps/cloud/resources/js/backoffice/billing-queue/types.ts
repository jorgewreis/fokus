import type { Page } from '../shared/pagination';

export type Kind = 'atraso' | 'divergencia' | 'reembolso' | 'pendente';

/** Título e detalhe vêm prontos do servidor, para a tela e a planilha dizerem o mesmo. */
export interface QueueItem {
    id: string;
    kind: Kind;
    company_id: string;
    company_name: string;
    product_name: string | null;
    plan_name: string | null;
    title: string;
    note: string | null;
    amount: number | null;
    at: string | null;
    law: { effect: string; until: string | null; units: number } | null;
}

interface Total { amount: number; count: number }

export interface QueueResponse extends Page<QueueItem> {
    /** Total nulo é o de um assunto que o perfil não consulta. */
    summary: { overdue: Total | null; upcoming: Total | null; refunds: Total | null; divergences: number | null };
    counts: Partial<Record<Kind, number>>;
}
