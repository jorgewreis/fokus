'use client';

import { useEffect, type RefObject } from 'react';
import { NAV_ENTRY_KEY } from './nav-entry-script';

const ENTRY = ['law-nav-enter', 'law-nav-item', 'law-nav-fade'];

/** `active`: o menu apareceu, já com a sessão e os módulos. Daqui em diante, nem recarregar nem navegar repetem a entrada. */
export function useNavEntry(panel: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    try { sessionStorage.setItem(NAV_ENTRY_KEY, '1'); } catch { /* sem armazenamento, o script do <head> também não marca */ }
    const entering = panel.current?.getAnimations({ subtree: true }).filter((animation) => ENTRY.includes((animation as CSSAnimation).animationName)) ?? [];
    let current = true;
    // Só depois da última: numa máquina lenta, um prazo fixo cortaria os itens que ainda não chegaram.
    void Promise.allSettled(entering.map((animation) => animation.finished)).then(() => { if (current) delete document.documentElement.dataset.navEnter; });
    return () => { current = false; };
  }, [panel, active]);
}
