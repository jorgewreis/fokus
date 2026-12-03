import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { createLawDatabase, readLawDatabaseConfig } from '../src/database.js';

const pool = createLawDatabase(readLawDatabaseConfig());

try {
  await pool.execute(`CREATE TABLE IF NOT EXISTS law_schema_migrations (
    migration_name VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  )`);

  const directory = join(process.cwd(), 'database', 'migrations');
  const files = (await readdir(directory)).filter((file) => /^\d+_[a-z0-9_]+\.sql$/.test(file)).sort();
  for (const file of files) {
    const [applied] = await pool.execute<Array<RowDataPacket & { migration_name: string }>>(
      'SELECT migration_name FROM law_schema_migrations WHERE migration_name = ? LIMIT 1', [file],
    );
    if (applied.length > 0) continue;

    const source = await readFile(join(directory, file), 'utf8');
    const statements = source.split(';').map((statement) => statement.trim()).filter(Boolean);
    for (const statement of statements) await pool.query(statement);
    await pool.execute('INSERT INTO law_schema_migrations (migration_name) VALUES (?)', [file]);
    process.stdout.write(`Applied ${file}\n`);
  }
} finally {
  await pool.end();
}
