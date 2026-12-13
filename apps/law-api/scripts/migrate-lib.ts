import { createHash } from 'node:crypto';

/** Nome aceito: `NNN_descricao.sql`. O prefixo pode se repetir entre arquivos já aplicados (ver migration-names.test.ts). */
export const MIGRATION_FILE = /^\d+_[a-z0-9_]+\.sql$/;
/** Nome da trava do MySQL (`GET_LOCK`) que serializa execuções concorrentes do migrador. */
export const MIGRATION_LOCK = 'law_schema_migrations';

/**
 * O executor divide o arquivo por `;` sem reconhecer comentários nem literais: um ponto e vírgula dentro de um deles vira
 * comando quebrado (migration-names.test.ts proíbe `;` em comentário). Os gatilhos do projeto têm corpo de um comando só.
 */
export function splitStatements(source: string): string[] {
  return source.split(';').map((statement) => statement.trim()).filter(Boolean);
}

/** SHA-256 do conteúdo com fim de linha normalizado: o mesmo arquivo com CRLF (Windows) e LF (servidor) tem um só checksum. */
export function checksumOf(source: string): string {
  return createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex');
}

export type AppliedMigration = { name: string; checksum: string | null };

export type MigrationPlan = {
  /** Arquivos sem registro: serão aplicados em ordem. */
  pending: string[];
  /** Aplicados cujo conteúdo não bate com o checksum gravado: a execução deve parar. */
  changed: string[];
  /** Aplicados antes de o checksum existir (registro NULL): o conteúdo atual passa a ser a referência. */
  unchecked: string[];
};

export function planMigrations(files: ReadonlyMap<string, string>, applied: readonly AppliedMigration[]): MigrationPlan {
  const recorded = new Map(applied.map((row) => [row.name, row.checksum]));
  const plan: MigrationPlan = { pending: [], changed: [], unchecked: [] };
  for (const name of [...files.keys()].sort()) {
    if (!recorded.has(name)) { plan.pending.push(name); continue; }
    const checksum = recorded.get(name);
    if (checksum === null || checksum === undefined) plan.unchecked.push(name);
    else if (checksum !== checksumOf(files.get(name) ?? '')) plan.changed.push(name);
  }
  return plan;
}

export type MigrateArgs = { list: boolean };

/** `--list` só imprime as pendentes (uma por linha, no stdout) e não altera nada; sem argumentos, aplica. */
export function parseMigrateArgs(argv: readonly string[]): MigrateArgs {
  const unknown = argv.filter((argument) => argument !== '--list');
  if (unknown.length > 0) throw new Error(`Argumento desconhecido: ${unknown.join(' ')}. Use --list para só listar as migrações pendentes.`);
  return { list: argv.includes('--list') };
}
