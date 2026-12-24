/** Contrato entre o roteador do backoffice (backoffice-router.js) e uma página em React. */
export interface PageContext {
    api: { request<T>(path: string, options?: { method?: string; signal?: AbortSignal }): Promise<T> };
    permissions: ReadonlySet<string>;
    router: { navigate(pageId: string, options?: { search?: string }): Promise<void> };
    signal: AbortSignal;
}

/** Paginação única do backoffice, que o shell publica em window (backoffice-pagination.js). */
declare global {
    interface Window {
        BackofficePagination: { compact(config: { attribute: string; current: number; last: number }): string };
    }
}
