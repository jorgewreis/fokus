import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/email-producao.sh', import.meta.url));
const SENDER = 'suporte@example.test';
const PASSWORD = 'Sintetica #1 $HOME `x` "a"';

/** Um servidor de e-mail de mentira, com TLS: aceita a senha certa e anota os comandos recebidos. */
async function mailServer(context, dir, password) {
  const [key, cert] = [join(dir, 'mail.key'), join(dir, 'mail.crt')];
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert]);
  assert.equal(made.status, 0);
  const commands = [];
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (socket) => {
    socket.on('error', () => {});
    socket.write('220 localhost\r\n');
    socket.on('data', (chunk) => {
      for (const command of chunk.toString().split('\r\n').filter(Boolean)) {
        const verb = command.split(' ')[0].toUpperCase();
        commands.push(verb);
        if (verb === 'EHLO') socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
        else if (verb === 'AUTH') {
          const [, user, sent] = Buffer.from(command.split(' ')[2], 'base64').toString().split('\0');
          socket.write(user === SENDER && sent === password ? '235 ok\r\n' : '535 no\r\n');
        } else if (verb === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  return { commands, port: server.address().port, cert };
}

/** O Cloud, o Law de produção no PM2 e o servidor de e-mail, todos de mentira. */
async function box(context, { mail = {}, password = PASSWORD, accepts = password, api = 'LAW_DATABASE_NAME=fokus_prod\n', breaks = false, hangsUp = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-email-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = (...parts) => { const path = join(dir, ...parts); mkdirSync(path, { recursive: true }); return path; };
  const smtp = await mailServer(context, dir, accepts);
  const cloud = at('home', 'cloud', 'app');
  const release = at('home', 'cloud', 'app', 'releases', 'r1');
  at('home', 'cloud', 'app', 'releases', 'r1', '.release'); at('home', 'cloud', 'app', 'releases', 'r1', 'public', 'auth');
  writeFileSync(join(release, '.release', 'manifest.json'), '{}');
  writeFileSync(join(release, 'public', 'auth', 'entrar.js'), '');
  symlinkSync(release, join(cloud, 'current'));
  const config = join(at('home', 'cloud', 'app', 'shared'), '.env');
  writeFileSync(config, 'APP_NAME=Cloud\n');
  symlinkSync(config, join(release, '.env'));
  writeFileSync(join(at('php', '8.4', 'fpm', 'pool.d'), 'fokuscloud.com.br.conf'), '[site]\nuser = x\n');
  const file = join(at('home', 'law-fokus-prod', 'law-modulo', 'shared'), 'api.env');
  writeFileSync(file, api);
  chmodSync(file, 0o600);
  at('copias');
  const account = { default: 'smtp', url: null, host: 'localhost', port: smtp.port, user: SENDER, password, from: SENDER, ...mail };
  const fake = (name, body) => writeFileSync(join(at('bin'), name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fake('id', 'echo 0');
  // O shell de login refaria o PATH e perderia os comandos de mentira.
  fake('sudo', 'shift 2; [ "$1" != -H ] || shift; if [ "$1" = bash ]; then shift 2; exec bash -c "$@"; fi; exec "$@"');
  fake('php', `echo CONTA=${Buffer.from(JSON.stringify(account)).toString('base64')}`);
  writeFileSync(join(dir, 'pid'), '100');
  fake('pm2', `case "$1" in
  jlist) echo "[{\\"name\\":\\"fokus-law-api-prod\\",\\"pid\\":$(cat '${dir}/pid'),\\"pm2_env\\":{\\"status\\":\\"online\\"}}]" ;;
  reload) echo "$2" >> '${dir}/reloads'; echo $(( $(cat '${dir}/pid') + 1 )) > '${dir}/pid'
    ${hangsUp ? `[ -f '${dir}/hung' ] || { touch '${dir}/hung'; kill -HUP "$(cat '${dir}/python')"; }` : ':'} ;;
esac`);
  // Guarda o número do processo do comando, para o teste derrubar a conexão no meio da mudança.
  if (hangsUp) fake('python3', `echo $$ > '${dir}/python'; exec "${spawnSync('bash', ['-c', 'command -v python3'], { encoding: 'utf8' }).stdout.trim()}" "$@"`);
  fake('curl', breaks ? `grep -q '^LAW_MESSAGING_MODE=live' '${file}' && printf 503 || printf 200` : 'printf 200');
  const run = async (mode, answer = '') => {
    const child = spawn('script', ['-qec', `bash '${script}' ${mode}`, '/dev/null'], { env: {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOMES: join(dir, 'home'), PHP_DIR: join(dir, 'php'), PHP_BIN: 'php', BACKUP_PARENT: join(dir, 'copias'),
      SMTP_TLS_PORT: String(smtp.port), SSL_CERT_FILE: smtp.cert, READY_SECONDS: '1',
    } });
    let output = '';
    child.stdout.on('data', (part) => { output += part; });
    child.stdin.write(`${answer}\n`);
    const status = await new Promise((resolve) => { child.on('close', resolve); });
    assert.ok(!output.includes(password), 'a senha nunca aparece na tela');
    assert.ok(!output.includes(Buffer.from(password).toString('base64')));
    return { status, screen: output.replaceAll('\r', '') };
  };
  const reloads = () => { try { return readFileSync(join(dir, 'reloads'), 'utf8').trim().split('\n'); } catch { return []; } };
  return { run, reloads, smtp, api: () => readFileSync(file, 'utf8'), file, copies: () => readdirSync(join(dir, 'copias')) };
}

/** O que o Node do Law lê do arquivo, com o mesmo `--env-file` do PM2. */
function lawReads(file) {
  const names = ['LAW_DATABASE_NAME', 'LAW_MESSAGING_MODE', 'LAW_MESSAGING_COURT_AUTHORIZATION', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
  const out = spawnSync(process.execPath, [`--env-file=${file}`, '-e', `console.log(JSON.stringify(${JSON.stringify(names)}.map((name) => process.env[name])))`], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  return JSON.parse(out.stdout);
}

test('turns the Law e-mail on with the account of the Cloud, without sending a message or showing the password', async (context) => {
  const law = await box(context);
  const checked = await law.run('conferir');
  assert.equal(checked.status, 0, checked.screen);
  assert.match(checked.screen, /pronto para ligar/);
  assert.match(checked.screen, /Fokus Law <suporte@example\.test>/);
  assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
  assert.deepEqual(law.reloads(), []);

  const on = await law.run('ligar', 'autorizado');
  assert.equal(on.status, 0, on.screen);
  assert.match(on.screen, /e-mail do Law ligado/);
  assert.deepEqual(lawReads(law.file), ['fokus_prod', 'live', 'confirmed', 'localhost', String(law.smtp.port), SENDER, PASSWORD, `Fokus Law <${SENDER}>`]);
  assert.equal(statSync(law.file).mode & 0o777, 0o600);
  assert.deepEqual(law.reloads(), ['fokus-law-api-prod']);
  assert.equal(law.copies().length, 1);
  assert.ok(law.smtp.commands.includes('AUTH'));
  assert.ok(!law.smtp.commands.includes('MAIL'), 'nenhuma mensagem é enviada');

  const again = await law.run('ligar', 'autorizado');
  assert.match(again.screen, /já está ligado/);
  const off = await law.run('desligar', 'sim');
  assert.equal(off.status, 0, off.screen);
  assert.equal(lawReads(law.file)[1], 'off');
  assert.ok(!law.api().includes(PASSWORD), 'desligar apaga a cópia da senha');
  assert.equal(law.reloads().length, 2);
});

test('the authorization of the court is never declared without the whole word', async (context) => {
  const law = await box(context);
  for (const answer of ['', 'sim', 'autoriza']) {
    const { screen } = await law.run('ligar', answer);
    assert.match(screen, /você declara/);
    assert.match(screen, /cancelado/);
  }
  assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
  assert.deepEqual(law.reloads(), []);
});

test('nothing changes when the account is refused, missing or not a plain SMTP account', async (context) => {
  const cases = [
    [{ accepts: 'outra' }, /recusou a conta ou a senha/], [{ mail: { default: 'log' } }, /não envia e-mail do jeito/], [{ mail: { url: 'smtp://x' } }, /não envia e-mail do jeito/],
    [{ mail: { user: null } }, /incompleta/], [{ api: 'LAW_DATABASE_NAME=fokus_prod\nTELEGRAM_BOT_TOKEN=x\n' }, /dados de Telegram/], [{ password: 'aspas\' e "duplas"' }, /combinação de símbolos/],
  ];
  for (const [options, reason] of cases) {
    const law = await box(context, options);
    const { status, screen } = await law.run('ligar', 'autorizado');
    assert.equal(status, 1);
    assert.match(screen, reason);
    assert.equal(law.api(), options.api ?? 'LAW_DATABASE_NAME=fokus_prod\n');
    assert.deepEqual(law.reloads(), []);
  }
});

test('the previous settings come back when the Law does not answer with the new ones', async (context) => {
  const law = await box(context, { breaks: true });
  const { status, screen } = await law.run('ligar', 'autorizado');
  assert.equal(status, 1);
  assert.match(screen, /A mudança foi desfeita/);
  assert.match(screen, /de volta, com o Law no ar/);
  assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
  assert.equal(law.reloads().length, 2);
});

test('losing the connection in the middle of the change brings the previous settings back', async (context) => {
  const law = await box(context, { hangsUp: true });
  const { status, screen } = await law.run('ligar', 'autorizado');
  assert.equal(status, 1);
  assert.match(screen, /A mudança foi desfeita: o comando foi interrompido/);
  assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
  assert.equal(law.reloads().length, 2);
});
