const COOKIE = 'law-nav';

/** Se este navegador deixou o menu recolhido. Lido no servidor, do cabeçalho Cookie, para a página já nascer assim. */
export const railFromCookie = (header: string | null | undefined): boolean => new RegExp(`(?:^|;\\s*)${COOKIE}=rail(?:;|$)`).test(header ?? '');

/** Guarda a escolha neste navegador por um ano. Sem cookies (navegador que os bloqueia), ela vale só nesta página. */
export function saveRail(rail: boolean): void {
  const secure = window.location.protocol === 'https:' ? '; secure' : '';
  document.cookie = `${COOKIE}=${rail ? 'rail' : 'full'}; path=/; max-age=31536000; samesite=lax${secure}`;
}
