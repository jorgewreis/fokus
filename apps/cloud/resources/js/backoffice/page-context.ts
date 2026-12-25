/** Contrato entre o roteador do backoffice (backoffice-router.js) e uma página em React. */
export interface PageContext {
    /** Quem está usando o backoffice. */
    admin: { id: string; role: string | null } | null;
    /** Abas da área em HTML, já com as páginas que o perfil pode abrir. */
    areaTabs: string;
    api: { request<T>(path: string, options?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> };
    /** Identificador da página no registro, para um módulo que desenha mais de uma. */
    page: string;
    permissions: ReadonlySet<string>;
    router: { navigate(pageId: string, options?: { search?: string }): Promise<void> };
    signal: AbortSignal;
}

interface Command { id: string; label: string; href: string }

/** O que os módulos do shell publicam em window: a paginação única, a confirmação e a paleta de comandos. */
declare global {
    interface Window {
        /** Ações da paleta de comandos, para uma página oferecer a ação de outra. */
        BackofficeCommands: { find(id: string): Command | null; run(command: Command): Promise<void> };
        BackofficeDialog: { confirm(options: { title: string; message?: string; confirmText?: string; variant?: 'danger' | 'warning' | 'primary' }): Promise<boolean> };
        BackofficePagination: { compact(config: { attribute: string; current: number; last: number }): string };
    }
}
