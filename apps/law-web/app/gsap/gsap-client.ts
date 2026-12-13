import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { Flip } from 'gsap/Flip';
import { SplitText } from 'gsap/SplitText';
import { readMotionTokens } from './gsap-tokens';

// Carregado só por load.ts, com import(): o GSAP fica fora do primeiro pacote das páginas.
gsap.registerPlugin(CustomEase, DrawSVGPlugin, Flip, SplitText);

export { gsap, Flip, SplitText };

let easeOut: { points: string; ease: string } | null = null;

/** Durações e curva dos tokens --law-motion-*, lidas na hora (o token pode mudar com o tema). */
export function motion() {
  const style = getComputedStyle(document.documentElement);
  const tokens = readMotionTokens((name) => style.getPropertyValue(name));
  if (tokens.easeOut && easeOut?.points !== tokens.easeOut) {
    CustomEase.create('law-out', tokens.easeOut);
    easeOut = { points: tokens.easeOut, ease: 'law-out' };
  }
  return { ...tokens, ease: tokens.easeOut ? 'law-out' : 'power2.out' };
}
