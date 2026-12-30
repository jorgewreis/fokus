'use client';

import { useEffect, useRef, useState } from 'react';

const REPEATED = 'fokus-law:busca-repetida';

/** A busca geral leva à tela em que a pessoa já está, com o mesmo texto: o endereço não muda, então a tela é avisada. */
export function announceRepeatedSearch(href: string) {
  if (`${window.location.pathname}${window.location.search}` === href) window.dispatchEvent(new Event(REPEATED));
}

const HANDED = 'fokus-law:busca-entregue';
let handed: string | null = null;

/** Texto que não pode ir ao endereço, como um CPF: passa pela memória da página até a lista que o recebe. */
export function handSearch(text: string) {
  handed = text;
  window.dispatchEvent(new Event(HANDED));
}

function takeHanded(): string | null {
  const text = handed;
  handed = null;
  return text;
}

/** A lista recebe o texto entregue ao abrir ou com a tela já aberta. */
export function useHandedSearch(receive: (text: string) => void) {
  const latest = useRef(receive);
  useEffect(() => { latest.current = receive; });
  useEffect(() => {
    const read = () => { const text = takeHanded(); if (text) latest.current(text); };
    read();
    window.addEventListener(HANDED, read);
    return () => window.removeEventListener(HANDED, read);
  }, []);
}

/**
 * Campo de busca de uma lista, preenchido pelo `q` do endereço que a busca geral escreve (REI-891). Vale também com a
 * tela já aberta; sem `q` (voltar da busca), a lista volta inteira. O que a pessoa digita no campo não vai ao endereço,
 * salvo no Acervo ao trocar de página ou abrir um processo, para voltar à mesma lista (REI-924).
 */
export function useSoughtText(sought: string | null, initial: string = sought ?? '') {
  const [query, setQuery] = useState(initial);
  const [seen, setSeen] = useState(sought);
  if (sought !== seen) {
    setSeen(sought);
    setQuery(sought ?? '');
  }
  useEffect(() => {
    const repeat = () => setQuery(sought ?? '');
    window.addEventListener(REPEATED, repeat);
    return () => window.removeEventListener(REPEATED, repeat);
  }, [sought]);
  return [query, setQuery] as const;
}
