import { describe, expect, it } from 'vitest';
import { allowsPublicKeyRetrieval } from '../src/database.js';

describe('allowsPublicKeyRetrieval', () => {
  it('aceita somente hosts de loopback', () => {
    expect(allowsPublicKeyRetrieval('127.0.0.1')).toBe(true);
    expect(allowsPublicKeyRetrieval(' LOCALHOST ')).toBe(true);
    expect(allowsPublicKeyRetrieval('::1')).toBe(true);
    expect(allowsPublicKeyRetrieval('db.exemplo.com.br')).toBe(false);
    expect(allowsPublicKeyRetrieval('10.0.0.5')).toBe(false);
  });
});
