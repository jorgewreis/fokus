import { type MouseEvent, useEffect, useRef } from 'react';

export interface Page<T> {
    data: T[];
    meta: { total: number; current_page: number; last_page: number };
}

export function Pagination({ label, meta, loading, onPage }: { label: string; meta: Page<unknown>['meta']; loading: boolean; onPage: (page: number) => void }) {
    const navRef = useRef<HTMLElement>(null);
    const paging = useRef(false);

    // A paginação é redesenhada a cada resposta: o foco volta ao número da página atual.
    useEffect(() => {
        if (loading || !paging.current) return;
        paging.current = false;
        navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    }, [loading]);

    if (meta.last_page <= 1) return null;
    const changePage = (event: MouseEvent) => {
        const target = (event.target as Element).closest<HTMLElement>('[data-list-page]');
        if (!target || loading) return;
        paging.current = true;
        onPage(Number(target.dataset.listPage));
    };
    return <nav ref={navRef} aria-label={label} onClick={changePage} dangerouslySetInnerHTML={{ __html: window.BackofficePagination.compact({ attribute: 'data-list-page', current: meta.current_page, last: meta.last_page }) }} />;
}
