import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { createLawDatabase, readLawDatabaseConfig } from '../src/database.js';
import { checksumOf, MIGRATION_FILE, MIGRATION_LOCK, parseMigrateArgs, planMigrations, splitStatements, type AppliedMigration } from './migrate-lib.js';

// Migrador do law-api (REI-688). Regras: nunca renomear nem editar migração aplicada (o checksum gravado derruba a
// execução); uma só execução por vez (GET_LOCK, que cai sozinho se o processo morrer); `--list` para o deploy mostrar o que
// vai mudar antes de aplicar. DDL no MySQL não é transacional: uma migração que falha no meio fica pela metade e precisa
// de correção manual antes de rodar de novo.
const args = parseMigrateArgs(process.argv.slice(2));
const pool = createLawDatabase(readLawDatabaseConfig());
const directory = join(process.cwd(), 'database', 'migrations');

async function readApplied(connection: PoolConnection): Promise<AppliedMigration[]> {
  const [rows] = await connection.execute<Array<RowDataPacket & { migration_name: string; checksum: string | null }>>(
    'SELECT migration_name, checksum FROM law_schema_migrations ORDER BY migration_name',
  );
  return rows.map((row) => ({ name: row.migration_name, checksum: row.checksum }));
}

try {
  const names = (await readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
  const files = new Map<string, string>();
  for (const name of names) files.set(name, await readFile(join(directory, name), 'utf8'));

  // Uma só conexão para tudo: a trava do GET_LOCK pertence à conexão.
  const connection = await pool.getConnection();
  try {
    await connection.execute(`CREATE TABLE IF NOT EXISTS law_schema_migrations (
      migration_name VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    )`);
    const [columns] = await connection.execute<Array<RowDataPacket & { n: number | string }>>(
      'SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
      ['law_schema_migrations', 'checksum'],
    );
    if (Number(columns[0]?.n ?? 0) === 0) {
      await connection.query('ALTER TABLE law_schema_migrations ADD COLUMN checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL');
    }

    const plan = planMigrations(files, await readApplied(connection));
    if (plan.changed.length > 0) {
      throw new Error(`Migrações já aplicadas tiveram o conteúdo alterado: ${plan.changed.join(', ')}. Nunca edite nem renomeie uma migração aplicada; crie a próxima.`);
    }

    if (args.list) {
      for (const name of plan.pending) process.stdout.write(`${name}\n`);
      process.stderr.write(plan.pending.length === 0 ? 'Nenhuma migração pendente.\n' : `${plan.pending.length} migração(ões) pendente(s).\n`);
    } else {
      const [locks] = await connection.query<Array<RowDataPacket & { acquired: number | null }>>('SELECT GET_LOCK(?, 60) AS acquired', [MIGRATION_LOCK]);
      if (locks[0]?.acquired !== 1) throw new Error('Outra execução do migrador está em andamento: a trava não foi obtida em 60 s.');
      try {
        // Registros de antes do checksum existir: o conteúdo atual vira a referência, uma única vez.
        for (const name of plan.unchecked) {
          await connection.execute('UPDATE law_schema_migrations SET checksum = ? WHERE migration_name = ? AND checksum IS NULL', [checksumOf(files.get(name) ?? ''), name]);
        }
        // Com a trava na mão, reconfere: outra execução pode ter aplicado enquanto esperávamos.
        const fresh = planMigrations(files, await readApplied(connection));
        for (const name of fresh.pending) {
          const source = files.get(name) ?? '';
          for (const statement of splitStatements(source)) await connection.query(statement);
          await connection.execute('INSERT INTO law_schema_migrations (migration_name, checksum) VALUES (?, ?)', [name, checksumOf(source)]);
          process.stdout.write(`Applied ${name}\n`);
        }
        if (fresh.pending.length === 0) process.stdout.write('Nenhuma migração pendente.\n');
      } finally {
        await connection.query('SELECT RELEASE_LOCK(?)', [MIGRATION_LOCK]);
      }
    }
  } finally {
    connection.release();
  }
} finally {
  await pool.end();
}
