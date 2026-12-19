/**
 * Snapshot versionado do schema do law-api (REI-844). O texto é gerado do `information_schema` de um banco recém-migrado e
 * guardado em `database/schema.snapshot.txt`. A CI migra um banco vazio, gera o texto de novo e falha se ele divergir do
 * arquivo: toda mudança de schema passa a aparecer no diff do PR, revisável linha a linha.
 *
 * O formato é próprio, e não um `mysqldump`, para ser estável entre versões do MySQL: sem contadores de AUTO_INCREMENT,
 * sem comentários de cabeçalho, sem ordem de criação. Cada objeto ocupa uma linha, em ordem alfabética.
 */

export type SnapshotTable = { name: string; engine: string | null; collation: string | null };
export type SnapshotColumn = {
  table: string; name: string; position: number; type: string; nullable: boolean;
  defaultValue: string | null; extra: string; collation: string | null;
};
export type SnapshotIndexPart = { table: string; index: string; unique: boolean; sequence: number; column: string | null; expression: string | null; subPart: number | null };
export type SnapshotForeignKey = {
  table: string; name: string; sequence: number; column: string; referencedTable: string; referencedColumn: string;
  onUpdate: string; onDelete: string;
};
export type SnapshotCheck = { table: string; name: string; clause: string };
export type SnapshotTrigger = { name: string; table: string; timing: string; event: string; statement: string };

export type SchemaSnapshotInput = {
  tables: SnapshotTable[];
  columns: SnapshotColumn[];
  indexes: SnapshotIndexPart[];
  foreignKeys: SnapshotForeignKey[];
  checks: SnapshotCheck[];
  triggers: SnapshotTrigger[];
};

const byName = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
/** Uma linha por objeto: quebras e espaços repetidos dentro de expressões viram um espaço. */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

function defaultOf(column: SnapshotColumn): string {
  if (column.defaultValue === null) return column.nullable ? ' DEFAULT NULL' : '';
  const value = oneLine(column.defaultValue);
  return value ? ` DEFAULT ${value}` : '';
}

/** O MySQL 8 descreve o padrão de colunas de expressão com `DEFAULT_GENERATED`; o resto de EXTRA é comportamento. */
function extraOf(column: SnapshotColumn): string {
  const extra = oneLine(column.extra.replace(/DEFAULT_GENERATED/gi, ''));
  return extra ? ` ${extra}` : '';
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

export function formatSchemaSnapshot(input: SchemaSnapshotInput): string {
  const lines = ['# Snapshot do schema do law-api (REI-844). Gerado por scripts/schema-snapshot.ts; não editar à mão.'];
  const columns = groupBy(input.columns, (column) => column.table);
  const indexes = groupBy(input.indexes, (part) => `${part.table}\u0000${part.index}`);
  const foreignKeys = groupBy(input.foreignKeys, (part) => `${part.table}\u0000${part.name}`);

  for (const table of [...input.tables].sort((left, right) => byName(left.name, right.name))) {
    lines.push('', `TABLE ${table.name} ENGINE=${table.engine ?? '?'} COLLATE=${table.collation ?? '?'}`);
    for (const column of [...(columns.get(table.name) ?? [])].sort((left, right) => left.position - right.position)) {
      const collation = column.collation ? ` COLLATE ${column.collation}` : '';
      lines.push(`  COLUMN ${column.name} ${column.type}${collation}${column.nullable ? ' NULL' : ' NOT NULL'}${defaultOf(column)}${extraOf(column)}`);
    }
    const tableIndexes = [...indexes].filter(([key]) => key.startsWith(`${table.name}\u0000`))
      .sort(([left], [right]) => byName(left, right));
    for (const [, parts] of tableIndexes) {
      const ordered = [...parts].sort((left, right) => left.sequence - right.sequence);
      const first = ordered[0];
      if (!first) continue;
      const keys = ordered.map((part) => (part.column ?? `(${oneLine(part.expression ?? '?')})`) + (part.subPart ? `(${part.subPart})` : ''));
      lines.push(`  ${first.index === 'PRIMARY' ? 'PRIMARY KEY' : first.unique ? `UNIQUE ${first.index}` : `INDEX ${first.index}`} (${keys.join(', ')})`);
    }
    const tableForeignKeys = [...foreignKeys].filter(([key]) => key.startsWith(`${table.name}\u0000`))
      .sort(([left], [right]) => byName(left, right));
    for (const [, parts] of tableForeignKeys) {
      const ordered = [...parts].sort((left, right) => left.sequence - right.sequence);
      const first = ordered[0];
      if (!first) continue;
      lines.push(`  FOREIGN KEY ${first.name} (${ordered.map((part) => part.column).join(', ')}) REFERENCES ${first.referencedTable} `
        + `(${ordered.map((part) => part.referencedColumn).join(', ')}) ON UPDATE ${first.onUpdate} ON DELETE ${first.onDelete}`);
    }
    for (const check of input.checks.filter((item) => item.table === table.name).sort((left, right) => byName(left.name, right.name))) {
      lines.push(`  CHECK ${check.name} ${oneLine(check.clause)}`);
    }
  }

  const triggers = [...input.triggers].sort((left, right) => byName(left.name, right.name));
  if (triggers.length > 0) lines.push('');
  for (const trigger of triggers) {
    lines.push(`TRIGGER ${trigger.name} ${trigger.timing} ${trigger.event} ON ${trigger.table}: ${oneLine(trigger.statement)}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Diferença linha a linha, só do que entrou e saiu: basta para a mensagem de falha da CI apontar o objeto. */
export function snapshotDifference(expected: string, actual: string): { missing: string[]; unexpected: string[] } {
  const normalize = (text: string) => text.replace(/\r\n/g, '\n').split('\n').filter((line) => line.trim() && !line.startsWith('#'));
  const expectedLines = normalize(expected);
  const actualLines = normalize(actual);
  const actualSet = new Set(actualLines);
  const expectedSet = new Set(expectedLines);
  return {
    missing: expectedLines.filter((line) => !actualSet.has(line)),
    unexpected: actualLines.filter((line) => !expectedSet.has(line)),
  };
}

export type SnapshotArgs = { mode: 'check' | 'write'; output: string | null };

export function parseSnapshotArgs(argv: readonly string[]): SnapshotArgs {
  const args: SnapshotArgs = { mode: 'check', output: null };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--write') args.mode = 'write';
    else if (value === '--output') {
      const output = argv[index + 1];
      if (!output) throw new Error('--output exige um caminho.');
      args.output = output;
      index += 1;
    } else throw new Error(`Argumento desconhecido: ${value}`);
  }
  return args;
}
