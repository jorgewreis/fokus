/**
 * O GSAP sob demanda. A casca do app pede o carregamento logo ao montar (preloadGsap), em paralelo com os dados,
 * e quem anima pergunta gsapForNow(): a animação só acontece se o GSAP já está pronto naquele instante. Se ainda
 * não está, o elemento aparece pronto, sem animar depois: nada some e reaparece na tela.
 */
type GsapKit = typeof import('./gsap-client');

let kit: GsapKit | null = null;
let pending: Promise<GsapKit | null> | null = null;

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function preloadGsap(): Promise<GsapKit | null> {
  if (reducedMotion()) return Promise.resolve(null);
  pending ??= import('./gsap-client')
    .then((loaded) => {
      kit = loaded;
      document.documentElement.dataset.gsap = 'ready';
      return loaded;
    })
    // Animação é enfeite: se o pedaço não chegar (rede, versão nova publicada), a tela segue sem ela e tenta de novo depois.
    .catch(() => { pending = null; return null; });
  return pending;
}

/** O GSAP, se o movimento é permitido e ele já carregou; senão null, e o carregamento começa para a próxima vez. */
export function gsapForNow(): GsapKit | null {
  if (reducedMotion()) return null;
  if (!kit) void preloadGsap();
  return kit;
}
