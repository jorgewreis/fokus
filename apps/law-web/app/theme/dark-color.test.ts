import { describe, expect, it } from 'vitest';
import { contrastRatio, darkOklch, darkVariant, parseColor, toOklch, toRgba } from './dark-color';

const dark = (color: string) => toRgba(darkOklch(toOklch(parseColor(color)!)));

describe('parseColor', () => {
  it('reads hex, rgb in both syntaxes and white', () => {
    expect(parseColor('#fff')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseColor('#3b1f5c')?.r).toBeCloseTo(59 / 255, 5);
    expect(parseColor('#44a47822')?.a).toBeCloseTo(0x22 / 255, 5);
    expect(parseColor('rgb(59 31 92 / .16)')).toMatchObject({ a: 0.16 });
    expect(parseColor('rgba(30, 26, 38, .08)')?.g).toBeCloseTo(26 / 255, 5);
    expect(parseColor('white')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseColor('var(--x)')).toBeNull();
  });
});

describe('darkVariant', () => {
  it('turns the white card into a dark surface a little above the dark page', () => {
    const card = toOklch(dark('#fff'));
    const page = toOklch(dark('#f6f5f1'));
    expect(card.l).toBeGreaterThan(page.l);
    expect(card.l).toBeLessThan(0.3);
  });

  it('keeps text readable on cards and pages, and the brand button readable', () => {
    for (const [text, ground] of [['#1e1a26', '#fff'], ['#6b6676', '#fff'], ['#6b6676', '#f6f5f1'], ['#3b1f5c', '#fff'], ['#fff', '#3b1f5c']]) {
      expect(contrastRatio(dark(text), dark(ground))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps shadows dark and makes them stronger', () => {
    const shadow = darkVariant('rgb(59 31 92 / .08)', 'shadow')!;
    expect(shadow).toMatch(/^oklch\(0\.12 .* \/ 0\.176\)$/);
  });

  it('keeps the veil behind a dialog dark', () => {
    expect(darkVariant('#09132359', 'scrim')).toMatch(/^oklch\(0\.1 0\.02 .* \/ 0\.524\)$/);
  });

  it('keeps alpha and writes oklch', () => {
    expect(darkVariant('rgb(255 255 255 / .7)')).toMatch(/^oklch\(0\.245 0\.012 300 \/ 0\.7\)$/);
    expect(darkVariant('nope')).toBeNull();
  });
});
