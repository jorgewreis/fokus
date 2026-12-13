import { describe, expect, it } from 'vitest';
import { arcDash, circumference } from './arc-geometry';

describe('arc geometry', () => {
  it('draws a share of the real circumference', () => {
    const whole = circumference(9);
    const dash = arcDash(9, 0, 25);
    const [drawn, gap] = dash.strokeDasharray.split(' ').map(Number);
    expect(drawn).toBeCloseTo(whole / 4, 2);
    expect(drawn + gap).toBeCloseTo(whole, 2);
    expect(dash.strokeDashoffset).toBe(0);
  });

  it('starts the arc after the previous ones', () => {
    expect(arcDash(54, 40, 10).strokeDashoffset).toBeCloseTo(-circumference(54) * 0.4, 2);
  });

  it('keeps the values of a radius whose circumference is 100', () => {
    expect(arcDash(15.9155, 30, 45)).toEqual({ strokeDasharray: '45 55', strokeDashoffset: -30 });
  });

  it('clamps out-of-range percentages', () => {
    expect(arcDash(10, -5, 140).strokeDasharray).toBe(`${Math.round(circumference(10) * 1000) / 1000} 0`);
    expect(arcDash(10, -5, 140).strokeDashoffset).toBe(0);
  });
});
