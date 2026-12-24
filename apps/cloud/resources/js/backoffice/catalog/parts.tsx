import { type ReactNode, useState } from 'react';
import type { PageContext } from '../page-context';
import { count, type Label, money, readable } from '../shared/format';
import { Status } from '../shared/parts';
import { useRequest } from '../shared/use-request';
import type { CatalogChange, FieldChange, ItemType, Review } from './types';

const KINDS: Record<string, Label> = { incluido: ['Novo', 'info'], alterado: ['Alterado', 'warning'], retirado: ['Sai do catálogo', 'danger'] };
export const SITUATIONS: Record<string, Label> = { ...KINDS, publicado: ['Publicado', 'success'], fora: ['Fora do catálogo', 'secondary'] };

const TYPES: Record<ItemType, string> = { product: 'Produto', plan: 'Plano', module: 'Módulo' };
const FIELDS: Record<string, string> = {
    name: 'Nome', monthly_amount: 'Preço mensal', module_code: 'Código no Law', segment: 'Segmento', segments: 'Segmentos',
    modules: 'Módulos', requires: 'Depende de', incompatible: 'Incompatível com', capabilities: 'Recursos',
};
const PHRASES: Record<string, string> = { description: 'Descrição alterada', personalizations: 'Personalizações alteradas' };
const SWITCHES: Record<string, readonly [on: string, off: string]> = {
    featured: ['Passa a ser destaque', 'Deixa de ser destaque'],
    available_standalone: ['Passa a ser vendido avulso', 'Deixa de ser vendido avulso'],
};

export const KEEPS = 'Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano.';

/** O produto escolhido fica no endereço, e as duas páginas pedem a mesma revisão ao servidor. */
export function useReview(context: PageContext) {
    const [product, setProduct] = useState(() => new URLSearchParams(location.search).get('produto'));
    const request = useRequest<Review>(context, `/backoffice/catalog/review${product ? `?product=${encodeURIComponent(product)}` : ''}`, 'Não foi possível carregar o catálogo.');
    const choose = (code: string) => {
        replaceSearch({ produto: code });
        setProduct(code);
    };
    return { ...request, choose };
}

export const replaceSearch = (params: Record<string, string>) => history.replaceState(history.state, '', `${location.pathname}?${new URLSearchParams(params)}`);

export function Header({ context, title, description, review, onProduct, children }: { context: PageContext; title: string; description: string; review: Review | null; onProduct: (code: string) => void; children?: ReactNode }) {
    return (
        <>
            <header className="fs-page-layout backoffice-list-header">
                <div className="fs-page-header-display">
                    <span>Catálogo</span>
                    <h1>{title}</h1>
                    <p>{description}</p>
                </div>
                <div className="catalog-actions">
                    {review && review.products.length > 1 && (
                        <label className="catalog-field" htmlFor="catalog-product">
                            <span>Produto</span>
                            <select className="fs-form-select" id="catalog-product" value={review.product.code} onChange={(event) => onProduct(event.target.value)}>
                                {review.products.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                            </select>
                        </label>
                    )}
                    {children}
                </div>
            </header>
            <div className="catalog-tabs" dangerouslySetInnerHTML={{ __html: context.areaTabs }} />
        </>
    );
}

export function ChangesTable({ changes, labelledBy }: { changes: CatalogChange[]; labelledBy: string }) {
    return (
        <div className="fs-table-responsive backoffice-data-table">
            <table className="fs-table fs-table-records fs-table-hover" aria-labelledby={labelledBy}>
                <thead>
                    <tr>
                        <th className="backoffice-col--primary" scope="col">Item</th>
                        <th scope="col">O que muda</th>
                        <th className="backoffice-col--status" scope="col">Situação</th>
                    </tr>
                </thead>
                <tbody>
                    {changes.map((change) => (
                        <tr key={`${change.type}:${change.id}`}>
                            <th className="backoffice-col--primary" scope="row" data-label="Item"><strong>{change.name}</strong><small>{TYPES[change.type]}</small></th>
                            <td data-label="O que muda"><WhatChanged change={change} /></td>
                            <td className="backoffice-col--status" data-label="Situação"><Status value={change.kind} labels={KINDS} /></td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function WhatChanged({ change }: { change: CatalogChange }) {
    if (change.kind === 'incluido') return 'Entra no catálogo';
    if (change.kind === 'retirado') return 'Deixa de ser oferecido';
    return <ul className="catalog-changes">{change.fields.map((field) => <li key={field.field}>{describe(field)}</li>)}</ul>;
}

function describe({ field, from, to, added = [], removed = [] }: FieldChange) {
    if (PHRASES[field]) return PHRASES[field];
    if (SWITCHES[field]) return SWITCHES[field][to ? 0 : 1];
    const label = FIELDS[field] ?? readable(field);
    if (from === undefined) {
        const coded = field === 'capabilities' || field === 'segments';
        const list = (items: string[]) => (coded ? items.map(readable) : items).join(', ');
        return `${label}: ${[added.length && `entra ${list(added)}`, removed.length && `sai ${list(removed)}`].filter(Boolean).join('; ')}`;
    }
    const text = (value: FieldChange['to']) => (field === 'monthly_amount' ? money(Number(value)) : field === 'segment' ? readable(String(value)) : `“${value}”`);
    return `${label}: de ${text(from)} para ${text(to)}`;
}

export const reach = ({ companies, law_units: units }: Review['impact']) => {
    if (!companies) return 'Nenhuma empresa tem contrato com o que muda.';
    const linked = units ? `, e ${count(units, 'unidade do Law está ligada', 'unidades do Law estão ligadas')} a ${companies === 1 ? 'ela' : 'elas'}` : '';
    return `${count(companies, 'empresa tem', 'empresas têm')} contrato com o que muda${linked}.`;
};
