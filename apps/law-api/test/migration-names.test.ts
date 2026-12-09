import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const directory = fileURLToPath(new URL('../database/migrations/', import.meta.url));

/**
 * Prefixos que já foram aplicados duas vezes com nomes diferentes. O executor registra o nome completo do arquivo,
 * então renomear qualquer um deles faria o banco aplicar a migração de novo; por isso ficam como estão.
 * Nenhum prefixo novo pode repetir.
 */
const KNOWN_DUPLICATE_PREFIXES = new Set(['010', '014', '038']);

describe('migration file names', () => {
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();

  it('starts every file with a three digit prefix', () => {
    for (const name of files) expect(name).toMatch(/^\d{3}_[a-z0-9_]+\.sql$/);
  });

  it('does not repeat a prefix beyond the ones already applied', () => {
    const seen = new Map<string, string[]>();
    for (const name of files) seen.set(name.slice(0, 3), [...(seen.get(name.slice(0, 3)) ?? []), name]);
    const repeated = [...seen].filter(([, names]) => names.length > 1).map(([prefix]) => prefix);
    expect(repeated.filter((prefix) => !KNOWN_DUPLICATE_PREFIXES.has(prefix))).toEqual([]);
  });
});
