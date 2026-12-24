/** Contas da luz e da inclinação do menu (REI-878), sem DOM, para os testes. O laço que as usa está em use-nav-light.ts. */

/** Até esta distância do painel ele fica plano, para ler e clicar com precisão. */
export const NEAR_PX = 72;
/** A partir desta distância a inclinação é máxima. */
export const FAR_PX = 560;
export const MAX_TILT_Y = 16;
export const MAX_TILT_X = 3;
/** Luz parada: a do CSS antes do primeiro quadro, a do tema claro e a de quem pede menos movimento. */
export const REST = { x: 0.3, y: 0.2, angle: 115 } as const;

/** Luz (0 a 1, da esquerda para a direita) e inclinação (0 a 1) de agora, que use-nav-light.ts grava e a cena ao redor do menu lê (nav-scene.tsx). */
export const navScene = { x: REST.x as number, lean: 0 };

export type Rect = { left: number; top: number; width: number; height: number };
export type Point = { x: number; y: number };
export type Light = { x: number; y: number; angle: number };

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

/** Distância do ponto ao retângulo; 0 dentro dele. */
export function distanceToRect(point: Point, rect: Rect): number {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.left - rect.width);
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.top - rect.height);
  return Math.hypot(dx, dy);
}

/** 0 perto (painel plano), 1 longe ou com o ponteiro fora da janela (inclinação máxima). */
export function farness(distance: number | null): number {
  if (distance === null) return 1;
  const t = clamp01((distance - NEAR_PX) / (FAR_PX - NEAR_PX));
  return t * t * (3 - 2 * t);
}

/** Percurso da luz sem ninguém mexer: um oito a cada 14 s sobre o painel e uma volta da borda a cada 20 s. */
export function ambientAt(ms: number): Light {
  const turn = (2 * Math.PI * ms) / 14_000;
  return { x: 0.5 + 0.32 * Math.sin(turn), y: 0.45 + 0.3 * Math.sin(2 * turn + Math.PI / 3), angle: (REST.angle + ms * 0.018) % 360 };
}

/** Interpola ângulos, em graus, pelo caminho mais curto. */
export function lerpAngle(from: number, to: number, amount: number): number {
  const delta = ((((to - from) % 360) + 540) % 360) - 180;
  return (from + delta * amount + 360) % 360;
}

/** Onde a luz deve estar: o ponteiro a puxa mais quanto mais perto, e longe domina a luz de base. */
export function lightAt(base: Light, pointer: Point | null, rect: Rect): Light {
  if (!pointer) return base;
  const pull = 0.35 + 0.65 * (1 - farness(distanceToRect(pointer, rect)));
  const [cx, cy] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
  // O degradê da borda começa (no tom mais claro) do lado do ponteiro.
  const facing = (Math.atan2(pointer.y - cy, pointer.x - cx) * 180) / Math.PI + 270;
  return {
    x: mix(base.x, clamp01((pointer.x - rect.left) / rect.width), pull),
    y: mix(base.y, clamp01((pointer.y - rect.top) / rect.height), pull),
    angle: lerpAngle(base.angle, facing, pull * 0.8),
  };
}

/** Inclinação em graus: a borda esquerda fica à frente e a direita recua. */
export function tiltAt(pointer: Point | null, rect: Rect): { x: number; y: number } {
  const far = farness(pointer && distanceToRect(pointer, rect));
  const height = pointer ? clamp01((pointer.y - rect.top) / rect.height) * 2 - 1 : 1;
  return { x: -MAX_TILT_X * far * height, y: MAX_TILT_Y * far };
}

export type Spring = { value: number; speed: number };

/** Um passo de mola. `rate` é a frequência (quanto maior, mais rápida) e `ratio`, o amortecimento (1 não passa do alvo). */
export function springStep(spring: Spring, target: number, seconds: number, rate: number, ratio: number): Spring {
  // Com a página travada por um instante, a mola continua de onde estava, em vez de saltar. Com poucos quadros por segundo, o tempo
  // decorrido é percorrido em passos curtos: ela leva o mesmo tempo que numa máquina rápida.
  const elapsed = Math.min(seconds, 0.15);
  const steps = Math.max(1, Math.ceil(elapsed * 60));
  const dt = elapsed / steps;
  let { value, speed } = spring;
  for (let step = 0; step < steps; step += 1) {
    speed += ((target - value) * rate * rate - 2 * ratio * rate * speed) * dt;
    value += speed * dt;
  }
  return { value, speed };
}
