/**
 * Traço de um arco num círculo SVG, em unidades reais (sem o atributo pathLength). O DrawSVG do GSAP mede o
 * comprimento real do caminho; com pathLength o navegador reescala o tracejado e o desenho sairia errado.
 */
export const circumference = (radius: number) => 2 * Math.PI * radius;

// "+ 0" troca o -0 por 0: o atributo sairia "-0" no arco que começa no topo.
const round = (value: number) => Math.round(value * 1000) / 1000 + 0;
const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

/** O arco que começa em `start`% do círculo e ocupa `length`%, como stroke-dasharray e stroke-dashoffset. */
export function arcDash(radius: number, start: number, length: number) {
  const whole = circumference(radius);
  const drawn = (clampPercent(length) / 100) * whole;
  return {
    strokeDasharray: `${round(drawn)} ${round(whole - drawn)}`,
    strokeDashoffset: round(-(clampPercent(start) / 100) * whole),
  };
}
