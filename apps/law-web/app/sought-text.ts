'use client';

import { useEffect, useState } from 'react';

const REPEATED = 'fokus-law:busca-repetida';

/** A busca geral leva à tela em que a pessoa já está, com o mesmo texto: o endereço não muda, então a tela é avisada. */
export function announceRepeatedSearch(href: string) {
  if (`${window.location.pathname}${window.location.search}` === href) window.dispatchEvent(new Event(REPEATED));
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
