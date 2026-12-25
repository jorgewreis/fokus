import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';

const script = (name) => fileURLToPath(new URL(`../../deploy/law-dev/${name}`, import.meta.url));

/** Roda restore-dev-database.sh com um `mysql` de mentira, que anota os argumentos e tudo o que seria executado. */
function restore(context, lines, target, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-law-restore-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const dump = join(dir, 'backup.sql.gz');
  const bytes = gzipSync(`${lines.join('\n')}\n`);
  writeFileSync(dump, bytes);
  writeFileSync(`${dump}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  backup.sql.gz\n`);
  writeFileSync(join(dir, 'admin.cnf'), '');
  const log = join(dir, 'mysql.log');
  writeFileSync(join(dir, 'mysql'), `#!/usr/bin/env bash
case "$*" in *--help*) exit 0 ;; *"SELECT 1 FROM"*) exit 0 ;; esac
printf 'ARGS %s\\n' "$*" >> '${log}'
case "$*" in *" -e "*) ;; *) cat >> '${log}' ;; esac
`, { mode: 0o755 });
  const run = spawnSync('bash', [script('restore-dev-database.sh'), dump, target], {
    encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, ADMIN_CNF: join(dir, 'admin.cnf'), ...env },
  });
  return { ...run, executed: existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

const dumpOf = (database, ...extra) => [
  `CREATE DATABASE /*!32312 IF NOT EXISTS*/ \`${database}\` /*!40100 DEFAULT CHARACTER SET utf8mb4 */;`, '',
  `USE \`${database}\`;`, 'DROP TABLE IF EXISTS `law_units`;', ...extra,
];

test('a restore rehearsal never selects the database the backup came from', (context) => {
  for (const database of ['fokus_dev', 'fokus_prod', 'fokus_vara2']) {
    const run = restore(context, dumpOf(database, 'INSERT INTO `t` VALUES (\'linha\\nUSE `fokus_prod`;\');'), `${database}_restore_ensaio`);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.executed, new RegExp(`${database}_restore_ensaio\\nDROP TABLE|${database}_restore_ensaio\\n\\nDROP TABLE`));
    assert.doesNotMatch(run.executed, /^(USE|CREATE DATABASE)/m);
    assert.doesNotMatch(run.stdout, /apagado/);
  }
});

test('a restore rehearsal refuses other databases before touching MySQL', (context) => {
  for (const extra of ['use fokus_prod;', '/*!40000 DROP DATABASE IF EXISTS `fokus_prod`*/;', 'USE `vara`;']) {
    const run = restore(context, dumpOf('fokus_prod', extra), 'fokus_prod_restore_ensaio');
    assert.equal(run.status, 1);
    assert.equal(run.executed, '');
  }
  for (const target of ['fokus_prod', 'fokus_dev', 'vara_restore_x', 'fokus_prod_restore_x;']) {
    const run = restore(context, dumpOf('fokus_prod'), target);
    assert.equal(run.status, 1);
    assert.equal(run.executed, '');
  }
});

test('a rehearsal with real data drops only its own copy at the end', (context) => {
  const run = restore(context, dumpOf('fokus_prod'), 'fokus_prod_restore_ensaio', { DROP_AFTER: '1' });
  assert.equal(run.status, 0, run.stderr);
  const drops = run.executed.match(/DROP DATABASE IF EXISTS `[^`]+`/g);
  assert.deepEqual([...new Set(drops)], ['DROP DATABASE IF EXISTS `fokus_prod_restore_ensaio`']);
  assert.match(run.stdout, /apagado/);
});

test('every environment-aware script refuses an invalid subscription name', () => {
  for (const name of ['create-dev-database.sh', 'prepare-server.sh', 'provision-member.sh', 'seed-work-space.sh', 'ops/install-ops.sh', 'ops/provision-backup-account.sh']) {
    for (const value of ['dev', 'Prod', 'p', 'prod_restore', 'a;b']) {
      const run = spawnSync('bash', [script(name)], { encoding: 'utf8', input: '', env: { PATH: process.env.PATH, LAW_ENV: value } });
      assert.equal(run.status, 1, `${name} ${value}`);
      // Alguns scripts conferem antes se é root; em nenhum caso passam daí com um nome inválido.
      assert.match(run.stderr, /LAW_ENV deve ter|rode como root/, `${name} ${value}`);
    }
  }
});

test('the production setup only runs in a known mode and never asks for or takes a password as argument', () => {
  for (const name of ['site-producao.sh', 'login-producao.sh']) {
    for (const args of [[], ['apagar'], ['criar;ls']]) {
      const run = spawnSync('bash', [script(name), ...args], { encoding: 'utf8', input: '' });
      assert.equal(run.status, 2);
      assert.match(run.stderr, /conferir\|criar/);
    }
  }
  // As senhas chegam a prepare-server.sh por pipe: npm, PM2 e sudo não podem consumir essa entrada.
  assert.match(readFileSync(script('prepare-server.sh'), 'utf8'), /^as_site\(\) \{ .*<\/dev\/null; \}$/m);
});

test('production uses the Cloud address that does not redirect', () => {
  // https://fokuscloud.com.br redireciona para www, e o Law recusa redirecionamento ao conferir o login.
  for (const name of ['site-producao.sh', 'login-producao.sh', 'prepare-server.sh', 'provision-member.sh', 'README.md']) {
    assert.doesNotMatch(readFileSync(script(name), 'utf8'), /CLOUD_ISSUER\W{1,5}https:\/\/fokuscloud/, name);
  }
});
