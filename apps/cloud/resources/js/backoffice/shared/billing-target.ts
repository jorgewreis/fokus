import type { PageContext } from '../page-context';

export interface Target { page: string; href: string; search?: string; text: string }

/** Onde um item da cobrança se resolve, já aberto no registro dele. */
export function billingTarget({ permissions }: PageContext, kind: string, id: string, company: { id: string; name: string }): Target {
    const search = `?id=${encodeURIComponent(id)}`;
    if (kind === 'reembolso') return { page: 'refunds', href: '/backoffice/reembolsos', search, text: 'Abrir reembolso' };
    if (kind === 'divergencia') return { page: 'reconciliation', href: '/backoffice/conciliacao', search, text: 'Analisar divergência' };
    return permissions.has('platform.companies.view')
        ? { page: 'company-record', href: '/backoffice/empresa', search: `?id=${encodeURIComponent(company.id)}&aba=contrato`, text: 'Abrir contrato' }
        : { page: 'subscriptions', href: '/backoffice/assinaturas', search: `?q=${encodeURIComponent(company.name)}`, text: 'Abrir contrato' };
}
