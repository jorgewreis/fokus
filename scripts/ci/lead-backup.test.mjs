import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';

const source = (name) => fileURLToPath(new URL(`../../deploy/lead/${name}`, import.meta.url));
const DUMP = 'CREATE TABLE `lead` (id int);\n-- Dump completed on 2026-12-25\n';

/** Roda copiar-banco.sh com um `docker` de mentira, que devolve `answer` como se fosse a saída do contêiner. */
function copy(context, answer, { found = 'abc 123', status = 0, errors = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-lead-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const backups = join(dir, 'copias');
  for (const path of [join(dir, 'bin'), backups]) mkdirSync(path);
  copyFileSync(source('copiar-banco.sh'), join(dir, 'copiar-banco.sh'));
  writeFileSync(join(dir, 'banco-em-conteiner.sh'), `die() { echo "ERRO: $*" >&2; exit 1; }\ncontainers_with_database() { printf '${found}'; }\n`);
  writeFileSync(join(dir, 'answer'), answer);
  writeFileSync(join(dir, 'errors'), errors);
  writeFileSync(join(dir, 'bin', 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
  writeFileSync(join(dir, 'bin', 'docker'), `#!/bin/sh\ncat '${dir}/answer'; cat '${dir}/errors' >&2; exit ${status}\n`, { mode: 0o755 });
  for (const [name, days] of [['fokuslead-20260101-000000.sql.gz', 7.1], ['fokuslead-20260102-000000.sql.gz', 6.1], ['outro-20260101-000000.sql.gz', 30]]) {
    writeFileSync(join(backups, name), 'x');
    utimesSync(join(backups, name), Date.now() / 1000 - days * 86400, Date.now() / 1000 - days * 86400);
  }
  const run = spawnSync('bash', [join(dir, 'copiar-banco.sh')], { encoding: 'utf8', input: '', env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, BACKUP_DIR: backups } });
  return { ...run, backups, files: readdirSync(backups).filter((name) => !name.startsWith('.')).sort() };
}

test('a good copy is kept private and only copies older than seven days go away', (context) => {
  const run = copy(context, DUMP);
  assert.equal(run.status, 0, run.stderr);
  const fresh = run.files.find((name) => /^fokuslead-20\d{6}-\d{6}\.sql\.gz$/.test(name) && !name.startsWith('fokuslead-202601'));
  assert.ok(fresh);
  assert.equal(gunzipSync(readFileSync(join(run.backups, fresh))).toString(), DUMP);
  assert.equal(statSync(join(run.backups, fresh)).mode & 0o777, 0o600);
  assert.equal(run.files.includes('fokuslead-20260101-000000.sql.gz'), false);
  assert.ok(run.files.includes('fokuslead-20260102-000000.sql.gz'));
  assert.ok(run.files.includes('outro-20260101-000000.sql.gz'));
  assert.ok(existsSync(join(run.backups, `${fresh}.sha256`)));
});

test('a bad copy is discarded and never costs an old one', (context) => {
  for (const [answer, options, message] of [
    ['CREATE TABLE `lead` (id int);\n', {}, /incompleta/],
    ['', {}, /incompleta/],
    ['-- Dump completed on x\n', {}, /nenhuma tabela/],
    [DUMP, { status: 2, errors: 'mariadb-dump: Got error: 1045: "Access denied using segredo"' }, /código 2, erro 1045/],
    ['', { status: 92 }, /recusou as contas/],
    [DUMP, { found: '' }, /nenhum contêiner/],
    [DUMP, { found: 'abc 1\\ndef 2' }, /mais de um contêiner/],
  ]) {
    const run = copy(context, answer, options);
    assert.equal(run.status, 1);
    assert.match(run.stderr, message);
    assert.doesNotMatch(run.stdout + run.stderr, /segredo/);
    assert.deepEqual(run.files, ['fokuslead-20260101-000000.sql.gz', 'fokuslead-20260102-000000.sql.gz', 'outro-20260101-000000.sql.gz']);
  }
});
