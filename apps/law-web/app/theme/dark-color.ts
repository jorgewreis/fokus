/**
 * Contraparte escura de uma cor do tema claro, em OKLCH (Etapa 4k).
 *
 * O tema escuro não é uma segunda paleta escrita à mão: cada cor do CSS declara o par
 * `light-dark(<claro>, <escuro>)`, e o escuro sai daqui, de forma determinística. A regra:
 * - superfícies quase brancas e neutras (L ≥ 0,955) viram superfícies escuras, mantendo a ordem
 *   (o branco do cartão fica um pouco acima do fundo, como elevação);
 * - tons claros com cor (fundos de selo, bordas) viram tons escuros um pouco acima das superfícies;
 * - o resto inverte a claridade pela tabela abaixo: tinta escura vira texto claro, o roxo da marca
 *   vira lavanda. Matiz e croma ficam (o croma só cai o necessário para caber no sRGB);
 * - sombras continuam escuras e ganham opacidade, porque sobre fundo escuro somem;
 * - películas atrás de diálogos (scrim) continuam escuras: escurecem a página, nos dois temas.
 * Assim a relação entre cores (texto sobre fundo, botão sobre página) se mantém nos dois temas.
 */

export type Rgba = { r: number; g: number; b: number; a: number };
export type Oklch = { l: number; c: number; h: number; a: number };
export type ColorRole = 'paint' | 'shadow' | 'scrim';

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000' };
/** Matiz da marca, usado quando a cor clara é neutra: as superfícies escuras puxam levemente para o roxo. */
const BRAND_HUE = 300;

export function parseColor(input: string): Rgba | null {
  const text = (NAMED[input.trim().toLowerCase()] ?? input).trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
  if (hex) {
    const raw = hex[1].length <= 4 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    const at = (index: number) => parseInt(raw.slice(index, index + 2), 16) / 255;
    return { r: at(0), g: at(2), b: at(4), a: raw.length === 8 ? at(6) : 1 };
  }
  const fn = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (!fn) return null;
  const parts = fn[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (value: string) => (value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value) / 255);
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  const values = [channel(parts[0]), channel(parts[1]), channel(parts[2]), alpha];
  if (values.some((value) => Number.isNaN(value))) return null;
  return { r: values[0], g: values[1], b: values[2], a: values[3] };
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function toOklch({ r, g, b, a }: Rgba): Oklch {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h, a };
}

function linearRgb({ l: L, c, h }: Oklch): [number, number, number] {
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (color: Oklch) => linearRgb(color).every((channel) => channel >= -1e-6 && channel <= 1 + 1e-6);

/** Reduz o croma até a cor caber no sRGB, sem mexer na claridade nem no matiz. */
export function fitGamut(color: Oklch): Oklch {
  if (inGamut(color)) return color;
  let low = 0;
  let high = color.c;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (inGamut({ ...color, c: mid })) low = mid; else high = mid;
  }
  return { ...color, c: low };
}

export function toRgba(color: Oklch): Rgba {
  const [r, g, b] = linearRgb(fitGamut(color)).map((channel) => Math.min(1, Math.max(0, fromLinear(channel))));
  return { r, g, b, a: color.a };
}

/** Claridade escura por claridade clara, para tinta e cores de meio: interpolação linear entre os pontos. */
const INVERSION: ReadonlyArray<readonly [number, number]> = [
  [0, 0.97], [0.2, 0.93], [0.3, 0.87], [0.45, 0.78], [0.55, 0.71], [0.65, 0.62], [0.75, 0.52], [0.86, 0.44],
];

function invert(lightness: number): number {
  for (let index = 1; index < INVERSION.length; index += 1) {
    const [x1, y1] = INVERSION[index];
    if (lightness <= x1) {
      const [x0, y0] = INVERSION[index - 1];
      return y0 + ((lightness - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return INVERSION[INVERSION.length - 1][1];
}

export function darkOklch(color: Oklch, role: ColorRole = 'paint'): Oklch {
  const neutral = color.c < 0.02;
  const hue = color.c < 0.005 ? BRAND_HUE : color.h;
  if (role === 'scrim') return { l: Math.min(color.l, 0.1), c: Math.min(color.c, 0.02), h: hue, a: Math.min(0.72, color.a * 1.5) };
  if (role === 'shadow') return { l: Math.min(color.l, 0.12), c: Math.min(color.c, 0.03), h: hue, a: Math.min(0.6, color.a * 2.2) };
  if (color.l >= 0.955 && neutral) {
    // Superfícies: 0,955 → 0,195 (fundo) até 1 → 0,245 (cartão). Croma baixo, puxado para a marca.
    return { l: 0.195 + ((color.l - 0.955) / 0.045) * 0.05, c: color.c < 0.005 ? 0.012 : Math.min(color.c, 0.018), h: hue, a: color.a };
  }
  if (color.l >= 0.86) {
    // Tons claros (bordas, fundos de selo e de destaque): logo acima das superfícies, com o croma contido.
    return { l: 0.3 + Math.max(0, 0.955 - color.l) * 0.6, c: Math.min(color.c * 0.9, 0.06), h: hue, a: color.a };
  }
  return { l: invert(color.l), c: color.c, h: hue, a: color.a };
}

const round = (value: number, digits: number) => Number(value.toFixed(digits)).toString();

export function formatOklch(color: Oklch): string {
  const fitted = fitGamut(color);
  const alpha = color.a < 1 ? ` / ${round(color.a, 3)}` : '';
  return `oklch(${round(fitted.l, 3)} ${round(fitted.c, 3)} ${round(fitted.h, 1)}${alpha})`;
}

/** A cor escura que acompanha `input` no tema escuro, ou null quando `input` não é uma cor que este módulo lê. */
export function darkVariant(input: string, role: ColorRole = 'paint'): string | null {
  const parsed = parseColor(input);
  return parsed ? formatOklch(darkOklch(toOklch(parsed), role)) : null;
}

const luminance = ({ r, g, b }: Rgba) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** Razão de contraste WCAG entre duas cores opacas. */
export function contrastRatio(first: Rgba, second: Rgba): number {
  const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
