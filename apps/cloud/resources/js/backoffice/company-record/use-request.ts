import { useCallback, useEffect, useState } from 'react';
import type { PageContext } from '../page-context';

export const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;

/**
 * Consulta do servidor. Ao trocar de endereço, os dados anteriores ficam na tela até a resposta
 * chegar, e a resposta de um endereço abandonado é descartada.
 */
export function useRequest<T>(context: PageContext, path: string, fallback: string) {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, context.signal]);
        setLoading(true);
        setError(null);
        context.api.request<T>(path, { signal }).then(
            (response) => { if (!signal.aborted) { setData(response); setLoading(false); } },
            (reason: unknown) => { if (!signal.aborted) { setError(errorText(reason, fallback)); setLoading(false); } },
        );
        return () => controller.abort();
    }, [attempt, context, fallback, path]);

    return { data, error, loading, retry: useCallback(() => setAttempt((value) => value + 1), []) };
}
