'use client';

import { useSyncExternalStore } from 'react';

/**
 * Tecla "/" para abrir a busca (REI-891). Um atalho de uma tecla só precisa poder ser desligado (WCAG 2.1.4): quem
 * dita texto por voz ou esbarra no teclado desliga na ajuda. A escolha fica neste aparelho.
 */
const KEY = 'fokus-law.slash-search';
const listeners = new Set<() => void>();
let on: boolean | null = null;

export function slashEnabled(): boolean {
  if (on === null) {
    try { on = window.localStorage.getItem(KEY) !== 'off'; } catch { on = true; }
  }
  return on;
}

export function setSlashEnabled(next: boolean) {
  on = next;
  try { window.localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* vale só nesta página */ }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useSlashEnabled = (): boolean => useSyncExternalStore(subscribe, slashEnabled, () => true);

/** A tecla é da busca só fora de campos de texto e sem outra janela aberta. */
export function opensSearch(event: KeyboardEvent): boolean {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !slashEnabled()) return false;
  const target = event.target as HTMLElement | null;
  return !target?.isContentEditable && !target?.closest?.('input, textarea, select, [role="textbox"], [role="combobox"]') && !document.querySelector('dialog[open]');
}
