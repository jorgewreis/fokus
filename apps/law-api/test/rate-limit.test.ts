import { describe, expect, it } from 'vitest';
import { FixedWindowLimiter, readRateLimit } from '../src/rate-limit.js';

describe('FixedWindowLimiter', () => {
  it('allows up to max hits per key inside the window and then refuses with a wait time', () => {
    let now = 1_000_000;
    const limiter = new FixedWindowLimiter({ max: 3, windowMs: 60_000 }, () => now);
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    now += 10_000;
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 50 });
  });

  it('counts each key on its own', () => {
    const limiter = new FixedWindowLimiter({ max: 1, windowMs: 60_000 });
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('b').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
  });

  it('opens a new window once the old one has ended', () => {
    let now = 0;
    const limiter = new FixedWindowLimiter({ max: 1, windowMs: 1_000 }, () => now);
    limiter.hit('a');
    expect(limiter.hit('a').allowed).toBe(false);
    now = 1_000;
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('never keeps more keys than the cap, so a flood of addresses cannot exhaust memory', () => {
    const limiter = new FixedWindowLimiter({ max: 1, windowMs: 60_000 }, () => 0, 5);
    for (let index = 0; index < 50; index += 1) limiter.hit(`ip-${index}`);
    expect(limiter.size).toBeLessThanOrEqual(5);
  });
});

describe('readRateLimit', () => {
  it('uses the default when the variable is missing', () => {
    expect(readRateLimit(undefined, { max: 30, windowMs: 60_000 })).toEqual({ max: 30, windowMs: 60_000 });
  });
  it('accepts a positive integer', () => {
    expect(readRateLimit('12', { max: 30, windowMs: 60_000 })).toEqual({ max: 12, windowMs: 60_000 });
  });
  it.each(['0', '-1', 'abc', '1.5', ''])('rejects %j instead of silently disabling the limit', (value) => {
    expect(() => readRateLimit(value, { max: 30, windowMs: 60_000 })).toThrow(/inteiro positivo/);
  });
});
