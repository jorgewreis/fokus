import { describe, expect, it } from 'vitest';
import { checksumOf, parseMigrateArgs, planMigrations, splitStatements } from '../scripts/migrate-lib.js';

describe('migrador: funções puras', () => {
  it('divide por ponto e vírgula, apara e descarta vazios', () => {
    expect(splitStatements('CREATE TABLE a (x INT);\n\nINSERT INTO a VALUES (1);\n')).toEqual(['CREATE TABLE a (x INT)', 'INSERT INTO a VALUES (1)']);
  });

  it('calcula o mesmo checksum para CRLF e LF', () => {
    expect(checksumOf('SELECT 1;\r\nSELECT 2;\r\n')).toBe(checksumOf('SELECT 1;\nSELECT 2;\n'));
    expect(checksumOf('SELECT 1;')).not.toBe(checksumOf('SELECT 2;'));
  });

  it('separa pendentes, alteradas e sem checksum, em ordem de nome', () => {
    const files = new Map([
      ['003_c.sql', 'c'],
      ['001_a.sql', 'a'],
      ['002_b.sql', 'b-novo'],
      ['004_d.sql', 'd'],
    ]);
    const plan = planMigrations(files, [
      { name: '001_a.sql', checksum: checksumOf('a') },
      { name: '002_b.sql', checksum: checksumOf('b') },
      { name: '003_c.sql', checksum: null },
    ]);
    expect(plan).toEqual({ pending: ['004_d.sql'], changed: ['002_b.sql'], unchecked: ['003_c.sql'] });
  });

  it('aceita só os argumentos conhecidos, um por vez', () => {
    expect(parseMigrateArgs([])).toEqual({ list: false, checkData: false, protectData: false });
    expect(parseMigrateArgs(['--list'])).toEqual({ list: true, checkData: false, protectData: false });
    expect(parseMigrateArgs(['--check-data'])).toMatchObject({ checkData: true });
    expect(parseMigrateArgs(['--protect-data'])).toMatchObject({ protectData: true });
    expect(() => parseMigrateArgs(['--list', '--protect-data'])).toThrow(/um argumento/);
    expect(() => parseMigrateArgs(['--force'])).toThrow(/--force/);
  });
});
