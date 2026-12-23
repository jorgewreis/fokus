import { splitStatements } from './migrate-lib.js';

/**
 * Trava de dados das migrações (REI-926). Condição do Jorge para a publicação automática em produção (23/12/2026): nenhuma
 * publicação pode apagar dado real do banco.
 *
 * É uma lista do que se permite, não do que se proíbe: comando que esta leitura não reconhece também é recusado. A linha
 * `-- contrato: <motivo>`, aceita no desenvolvimento, não abre exceção aqui.
 */
export type SafetyFinding = { migration: string; statement: string; reason: string };

/** Tira comentários e esvazia textos literais, para que nem um nem outro esconda ou imite um comando. */
export function bareSql(source: string): string {
  let out = '';
  for (let index = 0; index < source.length;) {
    const char = source[index]!;
    const two = source.slice(index, index + 2);
    if (char === "'" || char === '"' || char === '`') {
      let end = index + 1;
      while (end < source.length) {
        if (source[end] === '\\' && char !== '`') { end += 2; continue; }
        if (source[end] === char) {
          if (source[end + 1] === char) { end += 2; continue; }
          break;
        }
        end += 1;
      }
      out += char === '`' ? source.slice(index + 1, end) : "''";
      index = end + 1;
    } else if (char === '#' || (two === '--' && /^--(\s|$)/.test(source.slice(index, index + 3)))) {
      const end = source.indexOf('\n', index);
      index = end < 0 ? source.length : end;
    } else if (two === '/*' && source[index + 2] !== '!') {
      const end = source.indexOf('*/', index + 2);
      out += ' ';
      index = end < 0 ? source.length : end + 2;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

const compact = (sql: string) => sql.replace(/\s+/g, ' ').trim();

/** Divide pelas vírgulas de fora dos parênteses. */
function clauses(sql: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < sql.length; index += 1) {
    if (sql[index] === '(') depth += 1;
    else if (sql[index] === ')') depth -= 1;
    else if (sql[index] === ',' && depth === 0) { parts.push(sql.slice(start, index)); start = index + 1; }
  }
  parts.push(sql.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * No modo estrito, o MySQL recusa ENUM ou VARCHAR em que algum valor não caiba, em vez de cortar o dado; e converte ENUM
 * pelo texto do valor, não pela posição, então reordenar a lista não troca nada. O fim da cláusula também é conferido:
 * GENERATED ALWAYS AS transformaria a coluna em calculada e apagaria o que está gravado.
 */
const MODIFY = new RegExp(`^MODIFY (COLUMN )?\\w+ (ENUM|VARCHAR) ?\\([^()]*\\)(${[
  'CHARACTER SET \\w+', 'COLLATE \\w+', 'NOT NULL', 'NULL', "DEFAULT (NULL|'')", "COMMENT ''", 'FIRST', 'AFTER \\w+',
].map((option) => ` ${option}`).join('|')})*$`, 'i');

function alterReason(body: string): string | null {
  for (const clause of clauses(body)) {
    if (/^ADD\b/i.test(clause)) continue;
    if (/^(ALTER|RENAME) (INDEX|KEY)\b/i.test(clause)) continue;
    if (/^DROP (INDEX|KEY|FOREIGN KEY|CHECK|CONSTRAINT)\b/i.test(clause)) continue;
    if (/^(ALGORITHM|LOCK) ?=/i.test(clause)) continue;
    if (MODIFY.test(clause)) continue;
    return `alteração de tabela que pode perder dados: ${clause.slice(0, 80)}`;
  }
  return null;
}

/** Colunas que este comando cria. Preenchê-las depois, no mesmo arquivo, não sobrescreve nada. */
function addedColumns(statement: string): string[] {
  const [, table, body] = /^ALTER TABLE (\w+) (.*)$/i.exec(statement) ?? [];
  if (!table || !body) return [];
  return clauses(body).flatMap((clause) => {
    const column = /^ADD (?:COLUMN )?(\w+) /i.exec(clause)?.[1];
    return column && !/^(INDEX|KEY|UNIQUE|PRIMARY|FOREIGN|CONSTRAINT|CHECK|FULLTEXT|SPATIAL|PARTITION)$/i.test(column)
      ? [`${table}.${column}`.toLowerCase()] : [];
  });
}

/**
 * Colunas que a condição garante estarem nulas: termos exatamente `coluna IS NULL`, ligados aos demais só por AND. Com
 * qualquer construção que mude o sentido de um termo (OR, XOR, BETWEEN x AND y, CASE), nenhuma é garantida.
 */
function columnsKnownNull(where: string): Set<string> {
  if (/\b(OR|XOR|BETWEEN|CASE)\b|\|\|/i.test(where)) return new Set();
  const terms: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < where.length; index += 1) {
    if (where[index] === '(') depth += 1;
    else if (where[index] === ')') depth -= 1;
    else if (depth === 0 && /^ AND /i.test(where.slice(index, index + 5))) { terms.push(where.slice(start, index)); start = index + 5; index += 3; }
  }
  terms.push(where.slice(start));
  return new Set(terms.flatMap((term) => /^(\w+) IS NULL$/i.exec(term.trim())?.[1]?.toLowerCase() ?? []));
}

/** UPDATE só passa quando preenche coluna criada no mesmo arquivo ou valor que ainda é nulo. */
function updateReason(statement: string, added: ReadonlySet<string>): string | null {
  const reason = 'atualização que pode sobrescrever dados';
  const [, table, rest] = /^UPDATE (\w+) SET (.*)$/i.exec(statement) ?? [];
  if (!table || !rest) return reason;
  const [assignments = '', ...conditions] = rest.split(/ WHERE /i);
  if (conditions.length > 1) return reason;
  const known = columnsKnownNull(conditions[0] ?? '');
  const safe = clauses(assignments).every((assignment) => {
    const column = /^(\w+) ?=/.exec(assignment)?.[1];
    if (!column) return false;
    return added.has(`${table}.${column}`.toLowerCase()) || known.has(column.toLowerCase());
  });
  return safe ? null : reason;
}

function reasonFor(statement: string, added: ReadonlySet<string>): string | null {
  if (statement.includes('/*!')) return 'comentário executável do MySQL';
  if (/^CREATE TABLE\b/i.test(statement)) return null;
  if (/^CREATE (UNIQUE |FULLTEXT )?INDEX\b/i.test(statement)) return null;
  if (/^DROP INDEX\b/i.test(statement)) return null;
  if (/^CREATE TRIGGER\b/i.test(statement)) {
    // Só o gatilho que recusa a operação (SIGNAL). Qualquer outro poderia mudar ou apagar dados depois, em silêncio.
    return /^CREATE TRIGGER \w+ (BEFORE|AFTER) (INSERT|UPDATE|DELETE) ON \w+ FOR EACH ROW SIGNAL SQLSTATE '' SET MESSAGE_TEXT = ''$/i.test(statement)
      ? null : 'gatilho que pode alterar ou apagar registros';
  }
  if (/^INSERT\b/i.test(statement)) return /\bON DUPLICATE KEY UPDATE\b/i.test(statement) ? 'inserção que sobrescreve registros existentes' : null;
  const alter = /^ALTER TABLE \w+ (.*)$/i.exec(statement);
  if (alter) return alterReason(alter[1]!);
  if (/^UPDATE\b/i.test(statement)) return updateReason(statement, added);
  if (/^(DELETE|TRUNCATE|REPLACE)\b/i.test(statement)) return 'comando que apaga registros';
  if (/^DROP\b/i.test(statement)) return 'remoção de estrutura do banco';
  if (/^RENAME\b/i.test(statement)) return 'renomeação que a versão anterior não reconhece';
  return 'comando não reconhecido pela trava de dados';
}

export function unsafeStatements(migration: string, source: string): SafetyFinding[] {
  // A mesma divisão do executor: o que é conferido é exatamente o que seria executado.
  const statements = splitStatements(source).map((statement) => compact(bareSql(statement))).filter(Boolean);
  // Na ordem de execução: só conta como nova a coluna criada antes do comando que a preenche.
  const added = new Set<string>();
  return statements.flatMap((statement) => {
    const reason = reasonFor(statement, added);
    for (const column of addedColumns(statement)) added.add(column);
    return reason ? [{ migration, statement: statement.slice(0, 120), reason }] : [];
  });
}

/** Decide se as pendentes podem ser aplicadas a um banco protegido. Banco novo, sem tabela alguma, não tem o que perder. */
export function assertDataSafe(files: ReadonlyMap<string, string>, pending: readonly string[], state: { fresh: boolean; strict: boolean }): void {
  if (state.fresh || pending.length === 0) return;
  if (!state.strict) throw new Error('Trava de dados: o MySQL não está no modo estrito, e uma alteração de coluna poderia cortar valores sem avisar. Nada foi alterado.');
  const findings = pending.flatMap((name) => unsafeStatements(name, files.get(name) ?? ''));
  if (findings.length === 0) return;
  throw new Error([
    'Trava de dados: esta publicação poderia apagar ou sobrescrever dados. Nada foi alterado.',
    ...findings.map(({ migration, reason, statement }) => `- ${migration}: ${reason} [${statement}]`),
  ].join('\n'));
}
