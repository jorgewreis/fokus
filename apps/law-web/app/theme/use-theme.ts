'use client';

import { useSyncExternalStore } from 'react';
import { lawSend } from '../../lib/law-api';
import { DARK_QUERY, THEME_PATH, THEME_STORAGE_KEY, isThemeChoice, markDocument, resolveTheme, type ResolvedTheme, type ThemeChoice } from './theme';

type Snapshot = { choice: ThemeChoice; resolved: ResolvedTheme };

const listeners = new Set<() => void>();
const SERVER: Snapshot = { choice: 'light', resolved: 'light' };
let current: Snapshot | null = null;

function read(): Snapshot {
  let stored: unknown;
  try { stored = window.localStorage.getItem(THEME_STORAGE_KEY); } catch { stored = document.documentElement.dataset.themeSaved; }
  const choice: ThemeChoice = isThemeChoice(stored) ? stored : 'light';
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

/** Presente só com uma pessoa com perfil na sessão (`ThemeSync`): a escolha vai para a conta, e a falha é avisada por aqui. */
let onSaveFailure: (() => void) | null = null;
/** Em fila: dois cliques seguidos chegam à API na ordem em que foram feitos. */
let saving: Promise<unknown> = Promise.resolve();
let chosenHere = false;

export function connectAccount(onFailure: () => void) {
  onSaveFailure = onFailure;
  return () => { onSaveFailure = null; };
}

/** A escolha lida na conta. Não desfaz a que a pessoa acabou de fazer enquanto a leitura estava a caminho. */
export function applySavedTheme(choice: ThemeChoice | null) {
  if (!chosenHere) apply(choice ?? 'light');
}

export function setThemeChoice(choice: ThemeChoice) {
  chosenHere = true;
  apply(choice);
  if (onSaveFailure) saving = saving.then(() => lawSend('PUT', THEME_PATH, { choice })).catch(() => onSaveFailure?.());
}

function apply(choice: ThemeChoice) {
  document.documentElement.dataset.themeSaved = choice;
  try { window.localStorage.setItem(THEME_STORAGE_KEY, choice); } catch { /* fica em data-theme-saved */ }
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
