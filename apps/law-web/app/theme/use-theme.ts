'use client';

import { useSyncExternalStore } from 'react';
import { DARK_QUERY, THEME_STORAGE_KEY, isThemeChoice, markDocument, resolveTheme, type ResolvedTheme, type ThemeChoice } from './theme';

type Snapshot = { choice: ThemeChoice; resolved: ResolvedTheme };

const listeners = new Set<() => void>();
const SERVER: Snapshot = { choice: 'light', resolved: 'light' };
let current: Snapshot | null = null;

function read(): Snapshot {
  let choice: ThemeChoice = 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeChoice(stored)) choice = stored;
  } catch { /* armazenamento bloqueado: vale o claro, o padrão */ }
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
  return { choice, resolved: resolveTheme(choice, systemDark) };
}

function refresh() {
  const next = read();
  if (current && next.choice === current.choice && next.resolved === current.resolved) return;
  current = next;
  markDocument(document.documentElement, next.choice, next.resolved);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.matchMedia?.(DARK_QUERY).addEventListener('change', refresh);
    // Outra aba trocou o tema: esta acompanha.
    window.addEventListener('storage', refresh);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.matchMedia?.(DARK_QUERY).removeEventListener('change', refresh);
      window.removeEventListener('storage', refresh);
    }
  };
}

// Lido a cada render: enquanto nenhum componente escuta, o script do <head> é quem acompanha o sistema,
// e a leitura de agora pega o que ele aplicou. O mesmo objeto volta enquanto nada mudou.
function snapshot(): Snapshot {
  const next = read();
  if (!current || next.choice !== current.choice || next.resolved !== current.resolved) current = next;
  return current;
}

export function setThemeChoice(choice: ThemeChoice) {
  try { window.localStorage.setItem(THEME_STORAGE_KEY, choice); } catch { /* vale só nesta visita */ }
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
  current = { choice, resolved: resolveTheme(choice, systemDark) };
  markDocument(document.documentElement, current.choice, current.resolved);
  listeners.forEach((listener) => listener());
}

/** Tema escolhido e tema em uso; muda junto com o sistema quando a escolha é "system". */
export function useTheme(): Snapshot & { setChoice: (choice: ThemeChoice) => void } {
  const state = useSyncExternalStore(subscribe, snapshot, () => SERVER);
  return { ...state, setChoice: setThemeChoice };
}
