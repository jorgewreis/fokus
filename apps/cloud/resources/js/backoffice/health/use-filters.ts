import { useState } from 'react';

/** Filtros guardados no endereço: recarregar a página ou mandar o link mostra a mesma consulta. */
export function useFilters<K extends string>(names: readonly K[]) {
    const [state, setState] = useState(() => {
        const params = new URLSearchParams(location.search);
        return {
            filters: Object.fromEntries(names.map((name) => [name, params.get(name)?.trim() ?? ''])) as Record<K, string>,
            page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
        };
    });
    const apply = (filters: Record<K, string>, page = 1) => {
        const params = new URLSearchParams(names.filter((name) => filters[name]).map((name) => [name, filters[name]]));
        if (page > 1) params.set('page', String(page));
        history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
        setState({ filters, page });
    };
    return { ...state, filtered: names.some((name) => state.filters[name]), apply };
}

/** Só os parâmetros preenchidos, com os nomes que o servidor espera. */
export const query = (params: Record<string, string | number | false>) =>
    new URLSearchParams(Object.entries(params).filter(([, value]) => value).map(([name, value]) => [name, String(value)]));
