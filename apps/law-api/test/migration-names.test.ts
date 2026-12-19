import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const directory = fileURLToPath(new URL('../database/migrations/', import.meta.url));

/**
 * Prefixos que já foram aplicados duas vezes com nomes diferentes. O executor registra o nome completo do arquivo,
 * então renomear qualquer um deles faria o banco aplicar a migração de novo; por isso ficam como estão.
 * Nenhum prefixo novo pode repetir.
 */
const KNOWN_DUPLICATE_PREFIXES = new Set(['010', '014', '038']);
/** Última migração anterior à regra de expansão (REI-844); as anteriores ficam como foram aplicadas. */
const LAST_MIGRATION_BEFORE_EXPAND_RULE = 77;

describe('migration file names', () => {
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();

  it('starts every file with a three digit prefix', () => {
    for (const name of files) expect(name).toMatch(/^\d{3}_[a-z0-9_]+\.sql$/);
  });

  // O executor (scripts/migrate.ts) divide o arquivo em `;` sem reconhecer comentários: um ponto e vírgula dentro
  // de um comentário vira um comando quebrado e derruba a migração no deploy.
  it('keeps semicolons out of comment lines', () => {
    const offenders = files.flatMap((name) => readFileSync(join(directory, name), 'utf8').split('\n')
      .filter((line) => /^\s*--/.test(line) && line.includes(';'))
      .map((line) => `${name}: ${line.trim()}`));
    expect(offenders).toEqual([]);
  });

  // Reversão por `rollback_to` só troca o código: o banco fica como está. Por isso toda migração nova é de expansão
  // (REI-844). Remover ou renomear exige uma migração de contração explícita, com a linha `-- contrato: <motivo>`,
  // aplicada só depois que nenhuma release em uso dependa do que sai (deploy/law-dev/README.md, seção 12).
  it('keeps new migrations expand-only unless marked as a contract step', () => {
    const destructive = /\b(DROP\s+(TABLE|COLUMN|INDEX|KEY|FOREIGN\s+KEY|TRIGGER)|RENAME\s+(TABLE|COLUMN|TO)|CHANGE\s+COLUMN|MODIFY\s+COLUMN|TRUNCATE)\b/i;
    const offenders = files.filter((name) => Number(name.slice(0, 3)) > LAST_MIGRATION_BEFORE_EXPAND_RULE)
      .filter((name) => {
        const source = readFileSync(join(directory, name), 'utf8');
        const code = source.split('\n').filter((line) => !/^\s*--/.test(line)).join('\n');
        return destructive.test(code) && !/^\s*--\s*contrato:\s*\S/m.test(source);
      });
    expect(offenders).toEqual([]);
  });

  it('does not repeat a prefix beyond the ones already applied', () => {
    const seen = new Map<string, string[]>();
    for (const name of files) seen.set(name.slice(0, 3), [...(seen.get(name.slice(0, 3)) ?? []), name]);
    const repeated = [...seen].filter(([, names]) => names.length > 1).map(([prefix]) => prefix);
    expect(repeated.filter((prefix) => !KNOWN_DUPLICATE_PREFIXES.has(prefix))).toEqual([]);
  });
});
