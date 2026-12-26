import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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

test('the first unit is only created in a published Law, once, and after a "sim"', (context) => {
  const create = ({ tables = 4, found = 0, answer = 'sim', env = {} }) => {
    const dir = mkdtempSync(join(tmpdir(), 'fokus-unidade-'));
    context.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
    // Depois do SQL gravado, a contagem passa a ver as quatro partes.
    writeFileSync(join(dir, 'mysql'), `#!/usr/bin/env bash
case "$*" in
  *information_schema*) echo ${tables} ;;
  *" -e "*) [ -f '${dir}/sql' ] && echo 4 || echo ${found} ;;
  *) cat > '${dir}/sql' ;;
esac
`, { mode: 0o755 });
    const run = spawnSync('bash', [script('unidade-producao.sh')], { encoding: 'utf8', input: `${answer}\n`, env: { PATH: `${dir}:${process.env.PATH}`, FOKUS_ROOT: dir, ...env } });
    return { ...run, sql: existsSync(join(dir, 'sql')) ? readFileSync(join(dir, 'sql'), 'utf8') : '' };
  };
  const created = create({});
  assert.equal(created.status, 0, created.stdout);
  assert.match(created.stdout, /unidade criada, ainda sem pessoas/);
  assert.equal(created.sql.match(/WHERE NOT EXISTS/g).length, 4);
  assert.doesNotMatch(created.sql, /UPDATE|DELETE|REPLACE|law_user/);
  for (const options of [{ tables: 0 }, { found: 4 }, { answer: 'não' }, { env: { UNIT: "a'b" } }, { env: { UNIT_NAME: "Vara d'Oeste" } }]) assert.equal(create(options).sql, '');
});

test('production uses the Cloud address that does not redirect', () => {
  // https://fokuscloud.com.br redireciona para www, e o Law recusa redirecionamento ao conferir o login.
  for (const name of ['site-producao.sh', 'login-producao.sh', 'prepare-server.sh', 'provision-member.sh', 'README.md']) {
    assert.doesNotMatch(readFileSync(script(name), 'utf8'), /CLOUD_ISSUER\W{1,5}https:\/\/fokuscloud/, name);
  }
});

/** Roda conferir-copias.sh sobre um servidor de mentira. `copies`: banco -> cópias, da mais nova à mais antiga (uma por dia). */
function checkCopies(context, copies, { running = true, shared = {}, live = [], site = 'site', other = null, otherDays = 0, container = null, lead = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-copias-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = (...parts) => { const path = join(dir, ...parts); mkdirSync(path, { recursive: true }); return path; };
  writeFileSync(join(at('cron'), 'clp'), '15 3 * * * clp clpctl db:backup --databases=all --retentionPeriod=7\n');
  at('var');
  if (lead !== null) writeFileSync(join(at('var', 'fokus-lead'), 'fokuslead-20261225-025000.sql.gz'), gzipSync(lead));
  writeFileSync(join(at('bin'), 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
  if (running) {
    // O nome do processo pode variar: a procura é pelo programa em execução.
    writeFileSync(join(at('proc', '321'), 'comm'), 'main\n');
    symlinkSync('/usr/sbin/mysqld', join(dir, 'proc', '321', 'exe'));
    symlinkSync(at('dados'), join(dir, 'proc', '321', 'cwd'));
    at('dados', 'mysql');
    for (const process of ['self', '321']) symlinkSync('pid:[1]', join(at('proc', process, 'ns'), 'pid'));
    if (container) {
      // Número menor que o do MySQL principal: a ordem não pode decidir qual deles é conferido.
      writeFileSync(join(at('proc', '200', 'cwd', container), 't.ibd'), '');
      at('proc', '200', 'cwd', 'mysql');
      symlinkSync('/usr/sbin/mysqld', join(dir, 'proc', '200', 'exe'));
      symlinkSync('pid:[2]', join(at('proc', '200', 'ns'), 'pid'));
      writeFileSync(join(dir, 'proc', '200', 'status'), 'VmRSS:\t  409600 kB\n');
    }
  }
  for (const [database, contents] of Object.entries(copies)) {
    if (running) writeFileSync(join(at('dados', database), 't.ibd'), '');
    contents.forEach((content, days) => {
      const file = join(at('home', site, 'backups', 'databases', database, `dia-${days}`), 'copia.sql.gz');
      if (site === 'dois') {
        const second = join(at('home', 'outro', 'backups', 'databases', database, 'dia-0'), 'copia.sql.gz');
        writeFileSync(second, gzipSync(other ?? content));
        utimesSync(second, Date.now() / 1000 - otherDays * 86400 - 60, Date.now() / 1000 - otherDays * 86400 - 60);
      }
      writeFileSync(file, gzipSync(content));
      const stamp = Date.now() / 1000 - days * 86400 - 60;
      utimesSync(file, stamp, stamp);
    });
  }
  for (const name of live) writeFileSync(join(at('dados', name), 't.ibd'), '');
  for (const [name, contents] of Object.entries(shared)) {
    contents.forEach((content, days) => {
      const day = `2026-12-2${5 - days}`;
      const file = join(at('home', 'site', 'backups', 'databases', 'common', day), `${name}_${day}_03-15.sql.gz`);
      writeFileSync(file, gzipSync(content));
      const stamp = Date.now() / 1000 - days * 86400 - 60;
      utimesSync(file, stamp, stamp);
    });
  }
  return spawnSync('bash', [script('conferir-copias.sh')], { encoding: 'utf8', input: '', env: {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOMES: join(dir, 'home'), CRON_DIR: join(dir, 'cron'),
    VAR_BACKUPS: join(dir, 'var'), ROOT_MAIL: join(dir, 'mail'), PROC_DIR: join(dir, 'proc'),
    MYSQL_FALLBACK: join(dir, 'nao-existe'),
  } }).stdout;
}

const COMPLETE = '-- dados\n-- Dump completed on 2026-12-25  3:15:00\n';

test('the backup check finds the databases where MySQL really keeps them', (context) => {
  const output = checkCopies(context, { alfa: [COMPLETE], beta: [COMPLETE] });
  assert.match(output, /Bancos no servidor: +2/);
  assert.doesNotMatch(output, /não existe mais/);
  assert.match(output, /todas as cópias em dia e inteiras/);
});

test('an empty backup is a warning and the last good one is shown', (context) => {
  const output = checkCopies(context, { alfa: ['', '', COMPLETE], beta: ['', ''] });
  assert.match(output, /alfa\n.*\n {3}INCOMPLETA, 3 guardadas\n {3}última inteira: \d/);
  assert.match(output, /beta\n.*\n {3}INCOMPLETA, 2 guardadas\n {3}última inteira: NENHUMA/);
  assert.match(output, /a última cópia de alfa está incompleta/);
  assert.match(output, /a última cópia de beta está incompleta/);
});

test('without the list of databases every bad backup still counts, and none is called removed', (context) => {
  const output = checkCopies(context, { alfa: [''] }, { running: false });
  assert.match(output, /não consegui listar os bancos/);
  assert.match(output, /a última cópia de alfa está incompleta/);
  assert.doesNotMatch(output, /não existe mais/);
});

/** Roda copiar-agora.sh com um agendamento e um `runuser` de mentira. */
function copyNow(context, schedule, panel, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-copiar-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'home', 'site', 'backups', 'databases', 'alfa', 'hoje');
  for (const path of ['bin', 'cron', 'var', 'dados/alfa', 'proc']) mkdirSync(join(dir, path), { recursive: true });
  mkdirSync(target, { recursive: true });
  writeFileSync(join(dir, 'cron', 'clp'), schedule);
  writeFileSync(join(dir, 'dados', 'alfa', 't.ibd'), '');
  writeFileSync(join(dir, 'bin', 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
  writeFileSync(join(dir, 'bin', 'runuser'), `#!/bin/sh\nshift 3\n[ "$1" = /bin/sh ] && echo "$3" > '${dir}/comando'\n${panel(join(target, 'alfa.sql.gz'))}\n`, { mode: 0o755 });
  const run = spawnSync('bash', [script('copiar-agora.sh')], { encoding: 'utf8', input: '', env: {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOMES: join(dir, 'home'), CRON_DIR: join(dir, 'cron'),
    VAR_BACKUPS: join(dir, 'var'), ROOT_MAIL: join(dir, 'mail'), PROC_DIR: join(dir, 'proc'), MYSQL_DIR: join(dir, 'dados'), ...env,
  } });
  const command = join(dir, 'comando');
  return { ...run, dir, command: existsSync(command) ? readFileSync(command, 'utf8').trim() : null };
}

const SCHEDULE = "15 3 * * * clp /usr/bin/bash -c \"/usr/bin/clpctl db:backup --ignoreDatabases='x' --databases=all --retentionPeriod=7\" &> /dev/null\n";

test('copying now runs the scheduled command, waits for it and keeps the old backups', (context) => {
  const run = copyNow(context, SCHEDULE, (file) => `printf '%s\\n' '-- Dump completed on x' | gzip > '${file}'`);
  assert.equal(run.command, "/usr/bin/bash -c \"/usr/bin/clpctl db:backup --ignoreDatabases='x' --databases=all --retentionPeriod=3650\"");
  assert.match(run.stdout, /Cópias novas: 1/);
  assert.match(run.stdout, /todas as cópias em dia e inteiras/);
});

test('copying now reports the MySQL error number and never the panel answer', (context) => {
  const run = copyNow(context, SCHEDULE, (file) => `printf '' | gzip > '${file}'; echo "mysqldump -psegredo: Got error: 1045: Access denied"`);
  assert.match(run.stdout, /Erro do MySQL: 1045/);
  assert.doesNotMatch(run.stdout + run.stderr, /segredo/);
  assert.match(run.stdout, /RESULTADO: ATENÇÃO/);
});

test('copying now does nothing when it cannot protect the old backups', (context) => {
  for (const schedule of ['', '#' + SCHEDULE, SCHEDULE.replace(' --retentionPeriod=7', '')]) {
    const run = copyNow(context, schedule, () => 'true');
    assert.equal(run.status, 1);
    assert.equal(run.command, null);
  }
  const empty = copyNow(context, SCHEDULE, () => 'exit 1');
  assert.equal(empty.status, 1);
  assert.match(empty.stdout, /Nenhuma cópia nova[^]*alfa\n {3}SEM NENHUMA CÓPIA[^]*a cópia de agora falhou/);
});

test('a copy that runs too long is stopped with everything it started', (context) => {
  const run = copyNow(context, SCHEDULE, (file) => `sh -c 'sleep 4; echo tarde > "${file}.tarde"' &\nwait`, { COPY_LIMIT: '1' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /passou do prazo e foi interrompida[^]*a cópia de agora falhou/);
  spawnSync('sleep', ['4.5']);
  assert.equal(existsSync(join(run.dir, 'home/site/backups/databases/alfa/hoje/alfa.sql.gz.tarde')), false);
});

test('databases that share a backup folder are checked one by one', (context) => {
  const output = checkCopies(context, { alfa: [COMPLETE] }, { shared: { beta: [COMPLETE, COMPLETE], gama_2: ['', COMPLETE] } });
  assert.match(output, /common\/beta \(banco não existe mais\)\n.*\n {3}inteira, 2 guardadas/);
  assert.match(output, /common\/gama_2 \(banco não existe mais\)\n.*\n {3}INCOMPLETA, 2 guardadas\n {3}última inteira: \d/);
});

test('the first backup of several live databases in one folder still belongs to each of them', (context) => {
  const live = ['um', 'dois', 'tres', 'quatro'];
  const output = checkCopies(context, {}, { live, shared: Object.fromEntries(live.map((name) => [name, [COMPLETE]])) });
  for (const name of live) assert.match(output, new RegExp(`^${name}\\n.*\\n {3}inteira, 1 guardada$`, 'm'));
  assert.doesNotMatch(output, /SEM NENHUMA CÓPIA|common/);
  assert.match(output, /todas as cópias em dia e inteiras/);
});

test('a database keeps its name with a date in it, and when two sites hold its backups', (context) => {
  const dated = checkCopies(context, {}, { live: ['cliente_20240101'], shared: { cliente_20240101: [COMPLETE, COMPLETE] } });
  assert.match(dated, /^cliente_20240101\n.*\n {3}inteira, 2 guardadas$/m);
  const twice = checkCopies(context, { alfa: [COMPLETE] }, { site: 'dois' });
  assert.match(twice, /^alfa \(dois\)\n.*\n {3}inteira, 1 guardada\nalfa \(outro\)\n.*\n {3}inteira, 1 guardada$/m);
  const oneBad = checkCopies(context, { alfa: [COMPLETE] }, { site: 'dois', other: '' });
  const oldAndBad = checkCopies(context, { alfa: [COMPLETE] }, { site: 'dois', other: '', otherDays: 3 });
  assert.match(oldAndBad, /antiga: o banco tem cópia mais nova/);
  assert.doesNotMatch(oldAndBad, /ATRASADA/);
  assert.match(oldAndBad, /a última cópia de alfa \(outro\) está incompleta/);
  assert.match(oneBad, /a última cópia de alfa \(outro\) está incompleta/);
  for (const output of [dated, twice]) assert.match(output, /todas as cópias em dia e inteiras/);
});

test('a MySQL in a container is reported apart from the one of the server', (context) => {
  const output = checkCopies(context, { alfa: [COMPLETE] }, { container: 'ensaio' });
  assert.match(output, /Bancos no servidor: +1\n/);
  assert.match(output, /MySQL em contêiner: +ensaio, usa 400 MB de memória/);
  assert.match(output, /^alfa\n.*\n {3}inteira, 1 guardada$/m);
  assert.match(output, /há um MySQL separado, em contêiner, com ensaio, fora da cópia automática/);
});

test('a container database with its own daily copy is checked like the others', (context) => {
  const output = checkCopies(context, { alfa: [COMPLETE] }, { container: 'fokuslead', lead: COMPLETE });
  assert.match(output, /^fokuslead\n {3}última: .*, Lead\n {3}inteira, 1 guardada$/m);
  assert.doesNotMatch(output, /fora da cópia automática/);
  const broken = checkCopies(context, { alfa: [COMPLETE] }, { container: 'fokuslead', lead: '' });
  assert.match(broken, /a última cópia de fokuslead está incompleta/);
});

test('test databases without a backup are listed but are not a problem', (context) => {
  const output = checkCopies(context, { alfa: [COMPLETE] }, { live: ['mysql', 'fokuscloud_dev'], container: 'rei105_smoke' });
  assert.match(output, /MySQL em contêiner: +rei105_smoke/);
  assert.match(output, /todas as cópias em dia e inteiras/);
});

test('motivo-login.sh shows only time, route and status of the last sign-ins, and the state of each account', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-law-motivo-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.pm2/logs'), { recursive: true });
  const out = join(dir, '.pm2/logs/fokus-law-api-prod-out.log');
  // As contas vêm do banco, numa consulta só de leitura, sem CPF inteiro nem nome.
  writeFileSync(join(dir, 'mysql'), `#!/bin/sh\ncat > '${dir}/sql'\necho 'Conta 1'\n`, { mode: 0o755 });
  const run = () => spawnSync('bash', [script('motivo-login.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, SITE_HOME: dir } });
  writeFileSync(out, [
    JSON.stringify({ time: 1798240000000, route: '/auth/exchange', statusCode: 403, reqId: 'segredo-sintetico', ip: '203.0.113.9' }),
    'linha que não é JSON',
    JSON.stringify({ time: 1798240050000, route: '/health/ready', statusCode: 200 }),
    JSON.stringify({ time: 1798240060000, route: '/auth/support-exchange', statusCode: 401 }),
  ].join('\n'));
  const refused = run();
  assert.equal(refused.status, 0, refused.stderr);
  assert.match(refused.stdout, /25\/12 20:06:40 {2}normal {2}403 {2}a pessoa não tem acesso ativo/);
  assert.match(refused.stdout, /suporte {2}401/);
  assert.match(refused.stdout, /Contas no Law ===\nConta 1\nFIM\./);
  assert.match(readFileSync(join(dir, 'sql'), 'utf8'), /TRANSACTION READ ONLY/);
  assert.doesNotMatch(readFileSync(join(dir, 'sql'), 'utf8'), /UPDATE|DELETE|INSERT|display_name|cpf_hash/);
  assert.doesNotMatch(refused.stdout, /segredo-sintetico|203\.0\.113\.9|health/);
  writeFileSync(out, `${JSON.stringify({ time: 1, route: '/health/ready', statusCode: 200 })}\n`);
  assert.match(run().stdout, /Nenhuma tentativa aparece nos registros atuais/);
  // Uma entrada seguida de milhares de outras respostas continua aparecendo.
  writeFileSync(out, [JSON.stringify({ time: 1798240000000, route: '/auth/exchange', statusCode: 503 }),
    ...Array.from({ length: 5000 }, () => JSON.stringify({ time: 1798240050000, route: '/health/ready', statusCode: 200 }))].join('\n'));
  assert.match(run().stdout, /normal {2}503/);
  rmSync(out);
  assert.equal(run().status, 1);
});

test('limpar-testes.sh only empties a Law that has nothing but the test script data, after a copy and a written yes', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-law-limpar-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
  const clean = ({ reasons = '', later = reasons, answer = 'apagar', copy = 0, locked = '' } = {}) => {
    for (const name of ['sql', 'copied', 'checked']) rmSync(join(dir, name), { force: true });
    writeFileSync(join(dir, 'fokus-law-backup-prod'), `#!/bin/sh\ntouch '${dir}/copied'\nexit ${copy}\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'mysql'), `#!/usr/bin/env bash
case "$*" in
  *"table_name IN"*) echo 4 ;;
  *"ORDER BY table_name"*) printf '%s\\n' law_audit_events law_people law_processes ;;
  *"SELECT (SELECT"*) printf '2\\t1\\t3\\t40\\n' ;;
  *" -e "*) echo 0 ;;
  *) sql="$(cat)"
    case "$sql" in
      *"LOCK TABLES"*) if [ -n '${locked}' ]; then exit 1; fi; echo apagando; printf '%s\\n' "$sql" >> '${dir}/sql' ;;
      *reasons*) if [ -e '${dir}/checked' ]; then printf '%b' '${later}'; else touch '${dir}/checked'; printf '%b' '${reasons}'; fi ;;
      *) printf '%s\\n' "$sql" >> '${dir}/sql' ;;
    esac ;;
esac
`, { mode: 0o755 });
    const run = spawnSync('bash', [script('limpar-testes.sh')], { encoding: 'utf8', input: `${answer}\n`, env: { PATH: `${dir}:${process.env.PATH}`, FOKUS_ROOT: dir, FOKUS_SBIN: dir } });
    return { ...run, copied: existsSync(join(dir, 'copied')), sql: existsSync(join(dir, 'sql')) ? readFileSync(join(dir, 'sql'), 'utf8') : '' };
  };
  const done = clean();
  assert.equal(done.status, 0, done.stdout);
  assert.ok(done.copied);
  assert.deepEqual(done.sql.match(/TRUNCATE TABLE `\w+`/g), ['law_audit_events', 'law_people', 'law_processes'].map((table) => `TRUNCATE TABLE \`${table}\``));
  assert.match(done.sql, /LOCK TABLES `law_audit_events` WRITE,`law_people` WRITE,`law_processes` WRITE;[\s\S]+law_schema_migrations WHERE[\s\S]+TRUNCATE/);
  // A tarefa de uma expedição não guarda o processo, e conta que nunca entrou não gravou nada: nenhuma das duas impede a limpeza.
  assert.match(done.sql, /process_id IS NULL AND parent_item_id IS NULL/);
  assert.match(done.sql, /action_code = 'auth.session.opened'/);
  assert.match(clean({ locked: 'sim' }).stdout, /Nada foi alterado/);
  const real = '1\\tprocesso fora do roteiro\\n';
  for (const options of [{ reasons: real }, { later: real }, { answer: 'sim' }, { answer: '' }, { copy: 1 }]) assert.equal(clean(options).sql, '', JSON.stringify(options));
  assert.equal(clean({ reasons: real }).copied, false);
});
