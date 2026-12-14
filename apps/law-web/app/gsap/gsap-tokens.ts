/**
 * Os tokens de movimento (--law-motion-*) em CSS, convertidos para o que o GSAP aceita: segundos e os quatro
 * pontos de uma cubic-bezier, que viram uma CustomEase. Assim as animações do GSAP seguem a mesma duração e a
 * mesma curva das animações em CSS, e mudar o token muda as duas.
 */
export type MotionTokens = {
  fast: number;
  base: number;
  slow: number;
  stagger: number;
  /** Pontos da curva de saída (".2,.7,.2,1"), ou null se o token não for uma cubic-bezier. */
  easeOut: string | null;
};

/** "420ms" ou "0.42s" em segundos; qualquer outra coisa devolve o padrão. */
export function seconds(value: string, fallback: number): number {
  const match = /^(\d*\.?\d+)(ms|s)$/.exec(value.trim());
  if (!match) return fallback;
  const amount = Number(match[1]);
  return match[2] === 'ms' ? amount / 1000 : amount;
}

/** "cubic-bezier(.2, .7, .2, 1)" em ".2,.7,.2,1"; null se não for uma cubic-bezier válida. */
export function bezierPoints(value: string): string | null {
  const match = /^cubic-bezier\(([^)]*)\)$/.exec(value.trim());
  if (!match) return null;
  const parts = match[1].split(',').map((part) => part.trim());
  if (parts.length !== 4 || parts.some((part) => part === '' || !Number.isFinite(Number(part)))) return null;
  const [x1, , x2] = parts.map(Number);
  // Na cubic-bezier, x1 e x2 ficam entre 0 e 1; fora disso o navegador recusa o valor, e aqui também.
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return null;
  return parts.map(Number).join(',');
}

export function readMotionTokens(read: (name: string) => string): MotionTokens {
  return {
    fast: seconds(read('--law-motion-duration-fast'), 0.22),
    base: seconds(read('--law-motion-duration-base'), 0.42),
    slow: seconds(read('--law-motion-duration-slow'), 0.6),
    stagger: seconds(read('--law-motion-stagger'), 0.06),
    easeOut: bezierPoints(read('--law-motion-ease-out')),
  };
}
