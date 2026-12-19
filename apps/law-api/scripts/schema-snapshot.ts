import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { createLawDatabase, readLawDatabaseConfig } from '../src/database.js';
import { formatSchemaSnapshot, parseSnapshotArgs, snapshotDifference, type SchemaSnapshotInput } from './schema-snapshot-lib.js';

// Snapshot do schema (REI-844). Sem argumento, compara o banco configurado com database/schema.snapshot.txt e sai com 1
// se divergirem; com --write, regrava o arquivo. --output grava também o texto gerado (a CI guarda como evidência).
// Só lê o information_schema: pode rodar com a conta de leitura.
const args = parseSnapshotArgs(process.argv.slice(2));
const pool = createLawDatabase(readLawDatabaseConfig());
const snapshotPath = join(process.cwd(), 'database', 'schema.snapshot.txt');

type Row = RowDataPacket & Record<string, unknown>;
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

async function readSchema(): Promise<SchemaSnapshotInput> {
  const query = async (sql: string) => (await pool.query<Row[]>(sql))[0];
  const tables = await query(`SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation
    FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`);
  const columns = await query(`SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, ORDINAL_POSITION AS position, COLUMN_TYPE AS type,
    IS_NULLABLE AS nullable, COLUMN_DEFAULT AS defaultValue, EXTRA AS extra, COLLATION_NAME AS collation, GENERATION_EXPRESSION AS generation
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`);
  const indexes = await query(`SELECT TABLE_NAME AS tableName, INDEX_NAME AS indexName, NON_UNIQUE AS nonUnique, SEQ_IN_INDEX AS sequence,
    COLUMN_NAME AS columnName, EXPRESSION AS expression, SUB_PART AS subPart
    FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()`);
  const foreignKeys = await query(`SELECT k.TABLE_NAME AS tableName, k.CONSTRAINT_NAME AS name, k.ORDINAL_POSITION AS sequence,
    k.COLUMN_NAME AS columnName, k.REFERENCED_TABLE_NAME AS referencedTable, k.REFERENCED_COLUMN_NAME AS referencedColumn,
    r.UPDATE_RULE AS onUpdate, r.DELETE_RULE AS onDelete
    FROM information_schema.KEY_COLUMN_USAGE k
    JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL`);
  const checks = await query(`SELECT t.TABLE_NAME AS tableName, c.CONSTRAINT_NAME AS name, c.CHECK_CLAUSE AS clause
    FROM information_schema.CHECK_CONSTRAINTS c
    JOIN information_schema.TABLE_CONSTRAINTS t ON t.CONSTRAINT_SCHEMA = c.CONSTRAINT_SCHEMA AND t.CONSTRAINT_NAME = c.CONSTRAINT_NAME
    WHERE c.CONSTRAINT_SCHEMA = DATABASE() AND t.CONSTRAINT_TYPE = 'CHECK'`);
  const triggers = await query(`SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tableName, ACTION_TIMING AS timing,
    EVENT_MANIPULATION AS event, ACTION_STATEMENT AS statement FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()`);

  return {
    tables: tables.map((row) => ({ name: String(row.name), engine: text(row.engine), collation: text(row.collation) })),
    columns: columns.map((row) => ({
      table: String(row.tableName), name: String(row.name), position: Number(row.position), type: String(row.type),
      nullable: row.nullable === 'YES', defaultValue: text(row.defaultValue),
      extra: [String(row.extra ?? ''), row.generation ? `AS (${String(row.generation)})` : ''].filter(Boolean).join(' '),
      collation: text(row.collation),
    })),
    indexes: indexes.map((row) => ({
      table: String(row.tableName), index: String(row.indexName), unique: Number(row.nonUnique) === 0, sequence: Number(row.sequence),
      column: text(row.columnName), expression: text(row.expression), subPart: row.subPart === null ? null : Number(row.subPart),
    })),
    foreignKeys: foreignKeys.map((row) => ({
      table: String(row.tableName), name: String(row.name), sequence: Number(row.sequence), column: String(row.columnName),
      referencedTable: String(row.referencedTable), referencedColumn: String(row.referencedColumn),
      onUpdate: String(row.onUpdate), onDelete: String(row.onDelete),
    })),
    checks: checks.map((row) => ({ table: String(row.tableName), name: String(row.name), clause: String(row.clause) })),
    triggers: triggers.map((row) => ({
      name: String(row.name), table: String(row.tableName), timing: String(row.timing), event: String(row.event), statement: String(row.statement),
    })),
  };
}

try {
  const generated = formatSchemaSnapshot(await readSchema());
  if (args.output) await writeFile(args.output, generated, 'utf8');
  if (args.mode === 'write') {
    await writeFile(snapshotPath, generated, 'utf8');
    process.stderr.write(`Snapshot regravado: ${snapshotPath}\n`);
  } else {
    const expected = await readFile(snapshotPath, 'utf8').catch(() => '');
    const { missing, unexpected } = snapshotDifference(expected, generated);
    if (missing.length > 0 || unexpected.length > 0) {
      for (const line of missing) process.stderr.write(`- ${line}\n`);
      for (const line of unexpected) process.stderr.write(`+ ${line}\n`);
      process.stderr.write('O schema migrado diverge de database/schema.snapshot.txt. Rode `npm run db:snapshot -- --write` '
        + 'num banco recém-migrado e commite o arquivo junto com a migração.\n');
      process.exitCode = 1;
    } else process.stderr.write('Schema migrado igual ao snapshot versionado.\n');
  }
} finally {
  await pool.end();
}
