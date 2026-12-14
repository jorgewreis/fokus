import { describe, expect, it } from 'vitest';
import { bezierPoints, readMotionTokens, seconds } from './gsap-tokens';

describe('motion tokens for GSAP', () => {
  it('reads durations in ms or s', () => {
    expect(seconds('420ms', 1)).toBe(0.42);
    expect(seconds(' 0.6s ', 1)).toBe(0.6);
    expect(seconds('.2s', 1)).toBe(0.2);
    expect(seconds('', 1)).toBe(1);
    expect(seconds('fast', 1)).toBe(1);
    expect(seconds('-200ms', 1)).toBe(1);
  });

  it('reads a cubic-bezier as the four points of a CustomEase', () => {
    expect(bezierPoints('cubic-bezier(.2, .7, .2, 1)')).toBe('0.2,0.7,0.2,1');
    expect(bezierPoints('cubic-bezier(0.4,0,1,1)')).toBe('0.4,0,1,1');
    expect(bezierPoints('ease-out')).toBeNull();
    expect(bezierPoints('cubic-bezier(.2, .7, 1)')).toBeNull();
    expect(bezierPoints('cubic-bezier(1.2, 0, .2, 1)')).toBeNull();
  });

  it('falls back to the values of typography.css when a token is missing', () => {
    const tokens = readMotionTokens((name) => ({ '--law-motion-duration-base': '500ms', '--law-motion-ease-out': 'cubic-bezier(.2, .7, .2, 1)' })[name] ?? '');
    expect(tokens).toEqual({ fast: 0.22, base: 0.5, slow: 0.6, stagger: 0.06, easeOut: '0.2,0.7,0.2,1' });
  });
});
