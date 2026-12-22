import { describe, expect, it } from 'vitest';
import { ambientAt, distanceToRect, FAR_PX, farness, lerpAngle, lightAt, MAX_TILT_X, MAX_TILT_Y, NEAR_PX, REST, springStep, tiltAt, type Spring } from './nav-light';

const rect = { left: 20, top: 20, width: 300, height: 800 };

describe('menu light and tilt', () => {
  it('measures the distance to the panel from inside, the side and the corner', () => {
    expect(distanceToRect({ x: 100, y: 100 }, rect)).toBe(0);
    expect(distanceToRect({ x: 320, y: 820 }, rect)).toBe(0);
    expect(distanceToRect({ x: 420, y: 100 }, rect)).toBe(100);
    expect(distanceToRect({ x: 323, y: 824 }, rect)).toBe(5);
  });

  it('is flat up to the near distance and grows without steps to the far one', () => {
    expect(farness(0)).toBe(0);
    expect(farness(NEAR_PX)).toBe(0);
    expect(farness(FAR_PX)).toBe(1);
    expect(farness(null)).toBe(1);
    const steps = Array.from({ length: 50 }, (_, i) => farness(NEAR_PX + ((FAR_PX - NEAR_PX) * i) / 49));
    steps.slice(1).forEach((value, i) => expect(value).toBeGreaterThan(steps[i]!));
  });

  it('tilts to the maximum far away or outside the window, and not at all over the panel', () => {
    expect(tiltAt(null, rect)).toEqual({ x: -MAX_TILT_X, y: MAX_TILT_Y });
    expect(tiltAt({ x: 1400, y: 20 }, rect)).toEqual({ x: MAX_TILT_X, y: MAX_TILT_Y });
    const near = tiltAt({ x: 320 + NEAR_PX, y: 400 }, rect);
    expect(Math.abs(near.x) + Math.abs(near.y)).toBe(0);
  });

  it('turns angles by the shortest way', () => {
    expect(lerpAngle(350, 10, 0.5)).toBe(0);
    expect(lerpAngle(10, 350, 0.5)).toBe(0);
    expect(lerpAngle(90, 180, 0.5)).toBe(135);
  });

  it('keeps the ambient light over the panel, starting from the resting border', () => {
    expect(ambientAt(0).angle).toBe(REST.angle);
    for (let ms = 0; ms < 20_000; ms += 250) {
      const { x, y } = ambientAt(ms);
      expect(Math.min(x, y)).toBeGreaterThan(0.1);
      expect(Math.max(x, y)).toBeLessThan(0.9);
    }
  });

  it('puts the light under a near pointer and only leans to a far one', () => {
    expect(lightAt(REST, null, rect)).toBe(REST);
    const over = lightAt(REST, { x: 170, y: 620 }, rect);
    expect(over.x).toBeCloseTo(0.5);
    expect(over.y).toBeCloseTo(0.75);
    expect(lightAt(REST, { x: 1400, y: 20 }, rect).x).toBeCloseTo(REST.x + 0.35 * 0.7);
  });

  it('settles the spring on the target, even after a stalled page', () => {
    let spring: Spring = { value: 0, speed: 0 };
    let top = 0;
    for (let i = 0; i < 120; i += 1) { spring = springStep(spring, 16, i === 3 ? 4 : 1 / 60, 10.5, 0.85); top = Math.max(top, spring.value); }
    expect(spring.value).toBeCloseTo(16, 1);
    expect(top).toBeLessThan(17);
  });

  it('takes the same time to settle with few frames per second', () => {
    let spring: Spring = { value: 0, speed: 0 };
    for (let i = 0; i < 8; i += 1) spring = springStep(spring, 16, 1 / 8, 10.5, 0.85);
    expect(spring.value).toBeCloseTo(16, 1);
  });
});
