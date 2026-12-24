import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDataSafe, unsafeStatements } from '../scripts/migration-safety.js';

const reasons = (source: string) => unsafeStatements('100_x.sql', source).map((finding) => finding.reason);
const directory = fileURLToPath(new URL('../database/migrations/', import.meta.url));
/** Última migração anterior à trava (REI-926). */
const LAST_BEFORE_SAFETY = 87;

describe('trava de dados das migrações (REI-926)', () => {
  it.each([
    'DELETE FROM law_people',
    'delete p from law_people p',
    'TRUNCATE law_people',
    'DROP TABLE law_people',
    'DROP DATABASE fokus',
    'DROP TRIGGER law_audit_events_no_update',
    'ALTER TABLE law_people DROP COLUMN full_name',
    'ALTER TABLE law_people DROP full_name',
    'ALTER TABLE law_people ADD COLUMN a INT, DROP COLUMN full_name',
    'ALTER TABLE law_people ADD COLUMN a DECIMAL(5, 2), DROP COLUMN full_name',
    'ALTER TABLE law_people CHANGE COLUMN a b INT',
    'ALTER TABLE law_people MODIFY COLUMN a INT',
    'ALTER TABLE law_people TRUNCATE PARTITION p1',
    'ALTER TABLE law_people RENAME TO outra',
    'RENAME TABLE law_people TO outra',
    'REPLACE INTO law_people VALUES (1)',
    'INSERT INTO a (b) VALUES (1) ON DUPLICATE KEY UPDATE b = 2',
    "UPDATE law_people SET full_name = ''",
    "UPDATE law_people SET full_name = '' WHERE full_name IS NULL OR 1 = 1",
    'UPDATE law_people SET a = 1, b = 2 WHERE a IS NULL',
    "UPDATE law_people SET a = '' WHERE a IS NULL XOR TRUE",
    "UPDATE law_people SET a = '' WHERE a IS NULL IS FALSE",
    "UPDATE law_people SET a = '' WHERE a IS NULL = 0",
    "UPDATE law_people SET a = '' WHERE NOT a IS NULL",
    "UPDATE law_people SET a = '' WHERE (id = 1 AND a IS NULL) = 0",
    "UPDATE law_people SET a = '' WHERE id BETWEEN 0 AND a IS NULL",
    "UPDATE law_people SET a = '' WHERE CASE WHEN 1 AND a IS NULL AND 1 THEN 0 ELSE 1 END",
    "UPDATE law_people SET a = '' WHERE 1 ORDER BY 1 AND a IS NULL",
    "UPDATE law_people SET a = '' WHERE id = 1 LIMIT 1 AND a IS NULL",
    "ALTER TABLE a MODIFY COLUMN b VARCHAR(20) GENERATED ALWAYS AS ('') STORED",
    "CREATE TRIGGER t BEFORE UPDATE ON law_people FOR EACH ROW SET NEW.full_name = ''",
    "CREATE TRIGGER t BEFORE UPDATE ON law_people FOR EACH ROW BEGIN SET NEW.a = 1",
    'UPDATE a JOIN b ON a.id = b.id SET a.c = 1',
    'CREATE TRIGGER t AFTER INSERT ON a FOR EACH ROW DELETE FROM b',
    'CALL apagar_tudo()',
    '/*!50000 DROP TABLE law_people */',
    "SET SESSION sql_mode = ''",
  ])('recusa: %s', (statement) => {
    expect(reasons(`${statement};`)).toHaveLength(1);
  });

  it.each([
    'CREATE TABLE law_x (id INT PRIMARY KEY, FOREIGN KEY (id) REFERENCES law_y (id) ON DELETE CASCADE)',
    'CREATE INDEX law_x_i ON law_x (id)',
    'ALTER TABLE law_x ADD COLUMN a INT NULL, ADD KEY law_x_a (a), DROP INDEX law_x_i, ALGORITHM=INPLACE',
    "ALTER TABLE law_x MODIFY COLUMN kind ENUM('a', 'b') NOT NULL",
    'INSERT IGNORE INTO law_x (id) SELECT id FROM law_y',
    'UPDATE law_x SET a = 1 WHERE a IS NULL',
    "UPDATE law_x SET a = 1, b = 2 WHERE kind = 'x' AND a IS NULL AND b IS NULL",
    "UPDATE law_x SET a = 1 WHERE a IS NULL AND kind IN ('x', 'y') AND code REGEXP '^[0-9]$' AND id > 3",
    "ALTER TABLE law_x MODIFY COLUMN b VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'x' AFTER a",
    'ALTER TABLE law_x ADD COLUMN novo INT NOT NULL DEFAULT 0; UPDATE law_x SET novo = id WHERE id > 3',
    "CREATE TRIGGER t BEFORE DELETE ON law_x FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DELETE proibido'",
  ])('permite: %s', (source) => {
    expect(reasons(`${source};`)).toEqual([]);
  });

  it('não se deixa enganar por comentário, texto, maiúsculas nem quebra de linha', () => {
    expect(reasons('-- DELETE FROM law_people\nCREATE TABLE a (b INT);')).toEqual([]);
    expect(reasons("INSERT INTO a (b) VALUES ('DROP TABLE x -- ');")).toEqual([]);
    expect(reasons("ALTER TABLE a ADD COLUMN b VARCHAR(9) DEFAULT '-- ', DROP COLUMN c;")).toHaveLength(1);
    expect(reasons('ALTER TABLE a ADD COLUMN b INT /* , */ ,\n  drop\n  column c;')).toHaveLength(1);
    expect(reasons('ALTER TABLE `a` DROP COLUMN `c`;')).toHaveLength(1);
  });

  it('coluna criada depois não autoriza sobrescrever a que já existe', () => {
    expect(reasons("UPDATE law_people SET full_name = ''; ALTER TABLE law_people ADD COLUMN full_name VARCHAR(255);")).toHaveLength(1);
  });

  it('a linha de contrato não abre exceção em banco protegido', () => {
    const files = new Map([['100_x.sql', '-- contrato: coluna sem uso\nALTER TABLE a DROP COLUMN b;']]);
    expect(() => assertDataSafe(files, ['100_x.sql'], { fresh: false, strict: true })).toThrow(/Nada foi alterado[\s\S]*100_x\.sql: .*DROP COLUMN b/);
    expect(() => assertDataSafe(files, ['100_x.sql'], { fresh: true, strict: true })).not.toThrow();
    expect(() => assertDataSafe(files, [], { fresh: false, strict: true })).not.toThrow();
  });

  it('exige o modo estrito do MySQL quando há dados', () => {
    const files = new Map([['100_x.sql', "ALTER TABLE a MODIFY COLUMN b ENUM('x');"]]);
    expect(() => assertDataSafe(files, ['100_x.sql'], { fresh: false, strict: false })).toThrow(/modo estrito/);
    expect(() => assertDataSafe(files, ['100_x.sql'], { fresh: false, strict: true })).not.toThrow();
  });

  it('toda migração nova passa pela trava, ou se declara de contrato e não sai do DEV sozinha', () => {
    const offenders = readdirSync(directory).filter((name) => name.endsWith('.sql') && Number(name.slice(0, 3)) > LAST_BEFORE_SAFETY)
      .filter((name) => {
        const source = readFileSync(`${directory}/${name}`, 'utf8');
        return unsafeStatements(name, source).length > 0 && !/^\s*--\s*contrato:\s*\S/m.test(source);
      });
    expect(offenders).toEqual([]);
  });
});
