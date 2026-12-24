import { describe, expect, it } from 'vitest';
import { railFromCookie } from './nav-rail';

describe('menu recolhido (REI-880)', () => {
  it('lê a escolha entre os outros cookies e só aceita o valor exato', () => {
    expect(railFromCookie('law-nav=rail')).toBe(true);
    expect(railFromCookie('a=1; law-nav=rail; b=2')).toBe(true);
    for (const header of [null, '', 'law-nav=full', 'law-nav=railway', 'x-law-nav=rail']) expect(railFromCookie(header)).toBe(false);
  });
});
