import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/email-producao.sh', import.meta.url));
const cloudScript = fileURLToPath(new URL('../../deploy/law-dev/email-conta-cloud.php', import.meta.url));
const workflow = readFileSync(new URL('../../.github/workflows/law-email-envio.yml', import.meta.url), 'utf8');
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
async function box(context, { mail = {}, password = PASSWORD, accepts = password, api = 'LAW_DATABASE_NAME=fokus_prod\n', breaks = false, hangsUp = false, byPhone = false } = {}) {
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
  fake('id', `echo ${byPhone ? 1000 : 0}`);
  // Pelo celular não há sudo: o comando já roda como o usuário do site.
  const login = spawnSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim();
  if (byPhone) writeFileSync(join(at('bin'), 'bash'), `#!${login}\n[ "$1" != -lc ] || { shift; exec ${login} -c "$@"; }\nexec ${login} "$@"\n`, { mode: 0o755 });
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
  /** Como no workflow: o arquivo entra pela entrada padrão, sem terminal, e a pasta de passagem é do teste. */
  const passages = at('passagem');
  const phone = async (...args) => {
    const child = spawn(login, ['-s', '--', ...args], { env: {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOMES: join(dir, 'home'), PASSAGE_PARENT: passages, SMTP_TLS_PORT: String(smtp.port), SSL_CERT_FILE: smtp.cert, READY_SECONDS: '1',
    } });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => { output += part; });
    child.stdin.end(readFileSync(script));
    const status = await new Promise((resolve) => { child.on('close', resolve); });
    assert.ok(!output.includes(password) && !output.includes(Buffer.from(password).toString('base64')), 'a senha nunca aparece na tela');
    return { status, screen: output };
  };
  /** O Cloud de verdade, com um Laravel de mentira que só responde config(). */
  const cloudSends = (folder, key) => {
    at('home', 'cloud', 'app', 'releases', 'r1', 'vendor'); at('home', 'cloud', 'app', 'releases', 'r1', 'bootstrap');
    const settings = { 'mail.default': account.default, 'mail.from.address': account.from, 'mail.mailers.smtp': { url: account.url, host: account.host, port: account.port, username: account.user, password: account.password } };
    // Os valores ficam em um arquivo de dados: o PHP do teste é sempre o mesmo texto.
    writeFileSync(join(release, 'vendor', 'settings.json'), JSON.stringify(settings));
    writeFileSync(join(release, 'vendor', 'autoload.php'), `<?php function config($name) { return json_decode(file_get_contents(__DIR__.'/settings.json'), true)[$name] ?? null; }
      function class_basename($thing) { return is_object($thing) ? get_class($thing) : $thing; }`);
    writeFileSync(join(release, 'bootstrap', 'app.php'), '<?php return new class { public function make($name) { return new class { public function bootstrap() {} }; } };');
    const out = spawnSync('php', ['-d', 'display_errors=0', '--', join(cloud, 'current'), folder, key], { input: readFileSync(cloudScript), encoding: 'utf8' });
    assert.ok(!out.stdout.includes(password) && !out.stdout.includes(SENDER), 'nem a conta nem a senha aparecem');
    return { status: out.status, screen: out.stdout, check: /^CONFERENCIA=(\w+)$/m.exec(out.stdout)?.[1] };
  };
  const leftovers = () => [...readdirSync(passages), ...readdirSync(join(file, '..')).filter((name) => name.startsWith('.fokus'))];
  const reloads = () => { try { return readFileSync(join(dir, 'reloads'), 'utf8').trim().split('\n'); } catch { return []; } };
  return { run, phone, cloudSends, leftovers, reloads, smtp, api: () => readFileSync(file, 'utf8'), file, copies: () => readdirSync(join(dir, 'copias')) };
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

const opened = (screen) => ({ folder: /^PASTA=(.+)$/m.exec(screen)[1], key: /^CHAVE=(.+)$/m.exec(screen)[1] });

test('by phone, the account crosses encrypted, the Law turns on and nothing is left behind', async (context) => {
  const law = await box(context, { byPhone: true });
  const { status, screen } = await law.phone('chave');
  assert.equal(status, 0, screen);
  const { folder, key } = opened(screen);
  assert.ok(!screen.includes('PRIVATE'));
  assert.equal(statSync(folder).mode & 0o777, 0o733);
  const sent = law.cloudSends(folder, key);
  assert.equal(sent.status, 0, sent.screen);
  const sealed = readFileSync(join(folder, 'conta'));
  assert.ok(!sealed.includes(PASSWORD) && !sealed.includes(SENDER));
  assert.equal(law.cloudSends(folder, key).status, 1, 'a conta deixada não pode ser trocada');

  const on = await law.phone('receber', folder, sent.check, 'autorizado');
  assert.equal(on.status, 0, on.screen);
  assert.match(on.screen, /e-mail do Law ligado/);
  assert.deepEqual(lawReads(law.file), ['fokus_prod', 'live', 'confirmed', 'localhost', String(law.smtp.port), SENDER, PASSWORD, `Fokus Law <${SENDER}>`]);
  assert.equal(statSync(law.file).mode & 0o777, 0o600);
  assert.ok(!law.smtp.commands.includes('MAIL'), 'nenhuma mensagem é enviada');
  assert.deepEqual(law.leftovers(), []);

  const off = await law.phone('parar');
  assert.equal(off.status, 0, off.screen);
  assert.equal(lawReads(law.file)[1], 'off');
  assert.ok(!law.api().includes(PASSWORD));
  assert.deepEqual(law.leftovers(), []);
});

test('by phone, nothing changes without the word, with another file or with an account refused', async (context) => {
  const cases = [[{}, (sent) => [sent.check, ''], /Falta a declaração/], [{}, () => ['0'.repeat(64), 'autorizado'], /não é a que o Fokus Cloud enviou/], [{ accepts: 'outra' }, (sent) => [sent.check, 'autorizado'], /recusou a conta ou a senha/]];
  for (const [options, args, reason] of cases) {
    const law = await box(context, { byPhone: true, ...options });
    const { folder, key } = opened((await law.phone('chave')).screen);
    const { status, screen } = await law.phone('receber', folder, ...args(law.cloudSends(folder, key)));
    assert.equal(status, 1);
    assert.match(screen, reason);
    assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
    assert.deepEqual(law.reloads(), []);
    assert.deepEqual(law.leftovers(), []);
  }
});

test('by phone, a stopped attempt is cleaned by the next one and the previous settings come back on failure', async (context) => {
  const law = await box(context, { byPhone: true, breaks: true });
  const first = opened((await law.phone('chave')).screen);
  const { folder, key } = opened((await law.phone('chave')).screen);
  assert.ok(!existsSync(first.folder));
  const { status, screen } = await law.phone('receber', folder, law.cloudSends(folder, key).check, 'autorizado');
  assert.equal(status, 1);
  assert.match(screen, /A mudança foi desfeita/);
  assert.equal(law.api(), 'LAW_DATABASE_NAME=fokus_prod\n');
  assert.deepEqual(law.leftovers(), []);
});

test('the root commands and the phone commands do not mix', async (context) => {
  const law = await box(context, { byPhone: true });
  assert.match((await law.phone('ligar')).screen, /rode como root/);
  const root = await box(context);
  assert.match((await root.run('parar')).screen, /não do root/);
});

test('the button only goes on for the owner of the repository, on main, with the whole word', () => {
  const step = /- name: Conferir quem pede e a declaração[\s\S]*?run: \|\n([\s\S]*?)\n\n/.exec(workflow)[1].replace(/^ {10}/gm, '');
  const ask = (env) => spawnSync('bash', ['-c', step], { encoding: 'utf8', env: {
    PATH: process.env.PATH, GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR: 'dona', GITHUB_TRIGGERING_ACTOR: 'dona', GITHUB_REPOSITORY_OWNER: 'dona', ACAO: 'ligar', DECLARACAO: 'autorizado', ...env,
  } }).status;
  for (const env of [{}, { DECLARACAO: ' Autorizado ' }, { ACAO: 'desligar', DECLARACAO: '' }, { GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]' }]) assert.equal(ask(env), 0, JSON.stringify(env));
  for (const env of [{ DECLARACAO: '' }, { DECLARACAO: 'sim' }, { DECLARACAO: 'não autorizado' }, { DECLARACAO: '"' }, { GITHUB_REF: 'refs/heads/develop' }, { GITHUB_ACTOR: 'outra' },
    { GITHUB_TRIGGERING_ACTOR: 'outra' }, { GITHUB_ACTOR: 'outra', GITHUB_TRIGGERING_ACTOR: 'github-actions[bot]' }]) assert.equal(ask(env), 1, JSON.stringify(env));
});
