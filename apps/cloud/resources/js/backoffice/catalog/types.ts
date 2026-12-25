export type ItemType = 'product' | 'plan' | 'module';

export interface FieldChange {
    field: string;
    from?: string | number | boolean;
    to?: string | number | boolean;
    added?: string[];
    removed?: string[];
}

export interface CatalogChange {
    type: ItemType;
    id: string;
    code: string;
    name: string;
    kind: 'incluido' | 'alterado' | 'retirado';
    fields: FieldChange[];
}

export interface CatalogModule {
    id: string;
    code: string;
    module_code: string;
    name: string;
    situation: string;
    plan_ids: string[];
    requires: string[];
    /** Só existe nos produtos do Law. */
    law: { status: 'reconhecido' | 'sem_correspondencia' | 'portal'; name: string | null; requires: string[] } | null;
}

export type LawAlert =
    | { kind: 'sem_correspondencia'; module: string; code: string }
    | { kind: 'falta_dependencia'; plan: string; module: string; requires: string };

export interface Review {
    products: { code: string; name: string }[];
    product: {
        id: string;
        code: string;
        name: string;
        release_version: string | null;
        version: number | null;
        published_at: string | null;
        /** Se quem ainda não é cliente consegue contratar o produto agora. */
        sales: 'abertas' | 'bloqueadas' | 'sem_versao' | 'produto_inativo';
    };
    plans: { id: string; code: string; name: string; status: string; monthly_amount: number; subscriptions: number }[];
    modules: CatalogModule[];
    changes: CatalogChange[];
    blockers: { message: string; item: string | null }[];
    law_alerts: LawAlert[];
    impact: { companies: number; law_units: number; price_changes: number };
    fingerprint: string;
    publications: { version: number; release_version: string | null; reason: string | null; published_at: string; published_by: string | null }[];
    publications_total: number;
}
