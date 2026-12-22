'use client';

import { useEffect } from 'react';
import { NAV_ENTRY_KEY } from './nav-entry-script';

/** Tempo com folga para o painel e o último item terminarem de entrar. */
const ENTRY_MS = 1500;

/** `active`: o menu apareceu, já com a sessão e os módulos. daqui em diante, nem recarregar nem navegar repetem a entrada. */
export function useNavEntry(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    try { sessionStorage.setItem(NAV_ENTRY_KEY, '1'); } catch { /* sem armazenamento, o script do <head> também não marca */ }
    const timer = setTimeout(() => { delete document.documentElement.dataset.navEnter; }, ENTRY_MS);
    return () => clearTimeout(timer);
  }, [active]);
}
