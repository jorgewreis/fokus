/** Contrato entre o roteador do backoffice (backoffice-router.js) e uma página em React. */
export interface PageContext {
    api: { request<T>(path: string, options?: { method?: string; signal?: AbortSignal }): Promise<T> };
    permissions: ReadonlySet<string>;
    router: { navigate(pageId: string, options?: { search?: string }): Promise<void> };
    signal: AbortSignal;
}
