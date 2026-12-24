import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { createLawDatabase, readLawDatabaseConfig } from '../src/database.js';
import { assertDataSafe } from './migration-safety.js';
import { checksumOf, MIGRATION_FILE, MIGRATION_LOCK, parseMigrateArgs, planMigrations, splitStatements, type AppliedMigration } from './migrate-lib.js';

// Migrador do law-api (REI-688). Regras: nunca renomear nem editar migração aplicada (o checksum gravado derruba a
// execução); uma só execução por vez (GET_LOCK, que cai sozinho se o processo morrer); `--list` para o deploy mostrar o que
// vai mudar antes de aplicar. DDL no MySQL não é transacional: uma migração que falha no meio fica pela metade e precisa
// de correção manual antes de rodar de novo.
const args = parseMigrateArgs(process.argv.slice(2));
const pool = createLawDatabase(readLawDatabaseConfig());
const directory = join(process.cwd(), 'database', 'migrations');

async function readRegistryColumns(connection: PoolConnection): Promise<string[]> {
  const [columns] = await connection.execute<Array<RowDataPacket & { name: string }>>(
    'SELECT COLUMN_NAME AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?',
    ['law_schema_migrations'],
  );
  return columns.map(({ name }) => name);
}

async function readApplied(connection: PoolConnection, columns: string[]): Promise<AppliedMigration[]> {
  if (columns.length === 0) return [];
  const [rows] = await connection.execute<Array<RowDataPacket & { migration_name: string; checksum: string | null }>>(
    columns.includes('checksum')
      ? 'SELECT migration_name, checksum FROM law_schema_migrations ORDER BY migration_name'
      : 'SELECT migration_name, NULL AS checksum FROM law_schema_migrations ORDER BY migration_name',
  );
  return rows.map((row) => ({ name: row.migration_name, checksum: row.checksum }));
}

/** Banco novo: nenhuma tabela além do registro, e o registro vazio. Uma instalação interrompida no meio já não conta como nova. */
async function readDataState(connection: PoolConnection, applied: readonly AppliedMigration[]): Promise<{ fresh: boolean; strict: boolean }> {
  const [rows] = await connection.execute<Array<RowDataPacket & { tables: number | string; mode: string }>>(
    `SELECT COUNT(*) AS tables, @@SESSION.sql_mode AS mode FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name <> ?`, ['law_schema_migrations']);
  return { fresh: applied.length === 0 && Number(rows[0]?.tables) === 0, strict: /STRICT_(TRANS|ALL)_TABLES/.test(rows[0]?.mode ?? '') };
}

function validatePlan(plan: ReturnType<typeof planMigrations>) {
  if (plan.changed.length > 0) {
    throw new Error(`Migrações já aplicadas tiveram o conteúdo alterado: ${plan.changed.join(', ')}. Nunca edite nem renomeie uma migração aplicada; crie a próxima.`);
  }
}

try {
  const names = (await readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
  const files = new Map<string, string>();
  for (const name of names) files.set(name, await readFile(join(directory, name), 'utf8'));

  // Uma só conexão para tudo: a trava do GET_LOCK pertence à conexão.
  const connection = await pool.getConnection();
  try {
    if (args.checkData) {
      const applied = await readApplied(connection, await readRegistryColumns(connection));
      const plan = planMigrations(files, applied);
      validatePlan(plan);
      const state = await readDataState(connection, applied);
      assertDataSafe(files, plan.pending, state);
      process.stdout.write(state.fresh ? 'novo\n' : 'com-dados\n');
    } else if (args.list) {
      // Banco vazio e registro antigo também são consultáveis com a conta de leitura.
      const plan = planMigrations(files, await readApplied(connection, await readRegistryColumns(connection)));
      validatePlan(plan);
      for (const name of plan.pending) process.stdout.write(`${name}\n`);
      process.stderr.write(plan.pending.length === 0 ? 'Nenhuma migração pendente.\n' : `${plan.pending.length} migração(ões) pendente(s).\n`);
    } else {
      const [locks] = await connection.query<Array<RowDataPacket & { acquired: number | null }>>('SELECT GET_LOCK(?, 60) AS acquired', [MIGRATION_LOCK]);
      if (locks[0]?.acquired !== 1) throw new Error('Outra execução do migrador está em andamento: a trava não foi obtida em 60 s.');
      try {
        const columns = await readRegistryColumns(connection);
        const applied = await readApplied(connection, columns);
        const plan = planMigrations(files, applied);
        validatePlan(plan);
        if (args.protectData) assertDataSafe(files, plan.pending, await readDataState(connection, applied));

        if (columns.length === 0) {
          await connection.execute(`CREATE TABLE law_schema_migrations (
            migration_name VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
            applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL
          )`);
        } else if (!columns.includes('checksum')) {
          await connection.query('ALTER TABLE law_schema_migrations ADD COLUMN checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL');
        }

        // Registros de antes do checksum existir: o conteúdo atual vira a referência, uma única vez.
        for (const name of plan.unchecked) {
          await connection.execute('UPDATE law_schema_migrations SET checksum = ? WHERE migration_name = ? AND checksum IS NULL', [checksumOf(files.get(name) ?? ''), name]);
        }
        for (const name of plan.pending) {
          const source = files.get(name) ?? '';
          for (const statement of splitStatements(source)) await connection.query(statement);
          await connection.execute('INSERT INTO law_schema_migrations (migration_name, checksum) VALUES (?, ?)', [name, checksumOf(source)]);
          process.stdout.write(`Applied ${name}\n`);
        }
        if (plan.pending.length === 0) process.stdout.write('Nenhuma migração pendente.\n');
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
