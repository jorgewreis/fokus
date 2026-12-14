import { describe, expect, it } from 'vitest';
import { isSameOriginPost } from './same-origin';

const redirectUri = 'https://law.example.test/auth/callback';

describe('isSameOriginPost', () => {
  it('accepts the form posted from the public Law origin', () => {
    expect(isSameOriginPost(new Headers({ origin: 'https://law.example.test' }), redirectUri)).toBe(true);
    expect(isSameOriginPost(new Headers({ 'sec-fetch-site': 'same-origin' }), redirectUri)).toBe(true);
  });
  it('refuses a post from another site, even when Sec-Fetch-Site claims otherwise', () => {
    expect(isSameOriginPost(new Headers({ origin: 'https://attacker.example' }), redirectUri)).toBe(false);
    expect(isSameOriginPost(new Headers({ origin: 'https://attacker.example', 'sec-fetch-site': 'same-origin' }), redirectUri)).toBe(false);
    expect(isSameOriginPost(new Headers({ origin: 'null' }), redirectUri)).toBe(false);
    expect(isSameOriginPost(new Headers({ 'sec-fetch-site': 'cross-site' }), redirectUri)).toBe(false);
  });
  it('refuses when there is no origin information or no configured callback', () => {
    expect(isSameOriginPost(new Headers(), redirectUri)).toBe(false);
    expect(isSameOriginPost(new Headers({ origin: 'https://law.example.test' }), undefined)).toBe(false);
    expect(isSameOriginPost(new Headers({ origin: 'https://law.example.test' }), 'nao e url')).toBe(false);
  });
});
