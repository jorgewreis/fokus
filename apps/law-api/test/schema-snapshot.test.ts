import { describe, expect, it } from 'vitest';
import { formatSchemaSnapshot, parseSnapshotArgs, snapshotDifference, type SchemaSnapshotInput } from '../scripts/schema-snapshot-lib.js';

const schema: SchemaSnapshotInput = {
  tables: [
    { name: 'law_b', engine: 'InnoDB', collation: 'utf8mb4_0900_ai_ci' },
    { name: 'law_a', engine: 'InnoDB', collation: 'utf8mb4_0900_ai_ci' },
  ],
  columns: [
    { table: 'law_a', name: 'updated_at', position: 2, type: 'timestamp(3)', nullable: false, defaultValue: 'CURRENT_TIMESTAMP(3)', extra: 'DEFAULT_GENERATED on update CURRENT_TIMESTAMP(3)', collation: null },
    { table: 'law_a', name: 'id', position: 1, type: 'varchar(64)', nullable: false, defaultValue: null, extra: '', collation: 'ascii_bin' },
    { table: 'law_b', name: 'a_id', position: 1, type: 'varchar(64)', nullable: true, defaultValue: null, extra: '', collation: 'ascii_bin' },
  ],
  indexes: [
    { table: 'law_b', index: 'law_b_a', unique: false, sequence: 1, column: 'a_id', expression: null, subPart: null },
    { table: 'law_a', index: 'PRIMARY', unique: true, sequence: 1, column: 'id', expression: null, subPart: null },
  ],
  foreignKeys: [
    { table: 'law_b', name: 'law_b_a_fk', sequence: 1, column: 'a_id', referencedTable: 'law_a', referencedColumn: 'id', onUpdate: 'RESTRICT', onDelete: 'CASCADE' },
  ],
  checks: [{ table: 'law_b', name: 'law_b_chk', clause: "(`a_id`  <>\n '')" }],
  triggers: [{ name: 'law_a_no_delete', table: 'law_a', timing: 'BEFORE', event: 'DELETE', statement: "SIGNAL SQLSTATE '45000'\n  SET MESSAGE_TEXT = 'x'" }],
};

describe('snapshot do schema (REI-844)', () => {
  it('formata em ordem estável, uma linha por objeto, sem contadores', () => {
    expect(formatSchemaSnapshot(schema)).toBe([
      '# Snapshot do schema do law-api (REI-844). Gerado por scripts/schema-snapshot.ts; não editar à mão.',
      '',
      'TABLE law_a ENGINE=InnoDB COLLATE=utf8mb4_0900_ai_ci',
      '  COLUMN id varchar(64) COLLATE ascii_bin NOT NULL',
      '  COLUMN updated_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) on update CURRENT_TIMESTAMP(3)',
      '  PRIMARY KEY (id)',
      '',
      'TABLE law_b ENGINE=InnoDB COLLATE=utf8mb4_0900_ai_ci',
      '  COLUMN a_id varchar(64) COLLATE ascii_bin NULL DEFAULT NULL',
      '  INDEX law_b_a (a_id)',
      '  FOREIGN KEY law_b_a_fk (a_id) REFERENCES law_a (id) ON UPDATE RESTRICT ON DELETE CASCADE',
      "  CHECK law_b_chk (`a_id` <> '')",
      '',
      "TRIGGER law_a_no_delete BEFORE DELETE ON law_a: SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'x'",
      '',
    ].join('\n'));
  });

  it('não depende da ordem em que o information_schema devolve as linhas', () => {
    const shuffled: SchemaSnapshotInput = { ...schema, tables: [...schema.tables].reverse(), columns: [...schema.columns].reverse(), indexes: [...schema.indexes].reverse() };
    expect(formatSchemaSnapshot(shuffled)).toBe(formatSchemaSnapshot(schema));
  });

  it('não emite DEFAULT vazio quando o MySQL devolve uma expressão em branco', () => {
    const input: SchemaSnapshotInput = {
      ...schema,
      columns: [...schema.columns, { table: 'law_a', name: 'empty_default', position: 3, type: 'varchar(64)', nullable: false, defaultValue: '  ', extra: '', collation: null }],
    };
    expect(formatSchemaSnapshot(input)).toContain('  COLUMN empty_default varchar(64) NOT NULL\n');
    expect(formatSchemaSnapshot(input)).not.toContain('DEFAULT \n');
  });

  it('aponta o que falta e o que sobra, ignorando comentários e CRLF', () => {
    const expected = formatSchemaSnapshot(schema).replace(/\n/g, '\r\n');
    const changed = formatSchemaSnapshot({ ...schema, indexes: schema.indexes.filter((part) => part.index !== 'law_b_a'), triggers: [] });
    expect(snapshotDifference(expected, changed)).toEqual({
      missing: ['  INDEX law_b_a (a_id)', "TRIGGER law_a_no_delete BEFORE DELETE ON law_a: SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'x'"],
      unexpected: [],
    });
    expect(snapshotDifference(expected, formatSchemaSnapshot(schema))).toEqual({ missing: [], unexpected: [] });
  });

  it('aceita --write e --output e recusa o resto', () => {
    expect(parseSnapshotArgs([])).toEqual({ mode: 'check', output: null });
    expect(parseSnapshotArgs(['--write', '--output', '/tmp/x.txt'])).toEqual({ mode: 'write', output: '/tmp/x.txt' });
    expect(() => parseSnapshotArgs(['--output'])).toThrow();
    expect(() => parseSnapshotArgs(['--force'])).toThrow();
  });
});
