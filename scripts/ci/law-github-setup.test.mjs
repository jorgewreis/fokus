import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/publicacao-github.sh', import.meta.url));
const TOKEN = 'gho_ficticio';
const OTHER_KEYS = 'ssh-ed25519 AAAAoutra pessoa@exemplo';
const OLD_KEY = 'restrict ssh-ed25519 AAAAantiga github-law-prod-20250101000000';

/** Roda a etapa 6 com servidor e GitHub de mentira. `gh` anota os argumentos e o que recebeu pela entrada padrão. */
function setup(context, { during = ':', login = 'jorgewreis', reviewers = 1, refuse = '', missing = '', sum = 0, revoke = 202, address = '203.0.113.9', ssh = 0, screen = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-github-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  const home = join(dir, 'home');
  const temp = join(dir, 'tmp');
  for (const path of [bin, join(home, '.ssh'), temp, join(dir, 'segredos')]) mkdirSync(path, { recursive: true });
  const keys = join(home, '.ssh', 'authorized_keys');
  writeFileSync(keys, `${OTHER_KEYS}\n${OLD_KEY}`); // sem quebra de linha no fim, como às vezes fica
  writeFileSync(join(dir, 'host.pub'), 'ssh-ed25519 AAAAservidor root@servidor\n');
  const fake = (name, body) => writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fake('id', 'echo 0');
  fake('uname', 'echo x86_64');
  fake('ip', `echo '1.1.1.1 via 203.0.113.1 dev eth0 src ${address} uid 0'`);
  fake('runuser', `shift 3; case "$*" in *shared/api.env*) exit 0 ;; esac; HOME='${home}' exec "$@"`);
  fake('ssh', `echo "$*" >> '${dir}/ssh'; cat > /dev/null; printf '%s' '${missing}'; exit ${ssh}`);
  fake('sha256sum', `cat > /dev/null; exit ${sum}`);
  fake('curl', `echo "$*" >> '${dir}/curl'
case "$*" in
  *credentials/revoke*) cat >> '${dir}/revogado'; printf '%s' ${revoke} ;;
  *) while [ "$1" != -o ]; do shift; done; tar -czf "$2" -C '${dir}/pacote' . ;;
esac`);
  const inner = join(dir, 'pacote', 'gh_2.89.0_linux_amd64', 'bin');
  mkdirSync(inner, { recursive: true });
  writeFileSync(join(inner, 'gh'), `#!/usr/bin/env bash
echo "$*" >> '${dir}/gh'
[ -z "\${GH_TOKEN:-}" ] || exit 9
case "$1 $2" in
  '${refuse || 'nada nada'}') exit 1 ;;
  'auth login') echo '! First copy your one-time code: ABCD-1234' >&2; ${during}; touch "$GH_CONFIG_DIR/login" ;;
  'auth token') [ -f "$GH_CONFIG_DIR/login" ] && echo ${TOKEN} ;;
  'api user') echo '${login}' ;;
  'api repos/jorgewreis/fokus/environments/law-prod') echo ${reviewers} ;;
  'variable set') echo "$3=\${@: -1}" >> '${dir}/variaveis' ;;
  'variable list') cat '${dir}/variaveis' ;;
  'secret set') [ "$3" != '${refuse}' ] || exit 1; cat > '${dir}/segredos/'"$3" ;;
  'secret list') ls '${dir}/segredos' ;;
esac
`, { mode: 0o755 });
  const env = { PATH: `${bin}:${process.env.PATH}`, TMPDIR: temp, FOKUS_ROOT: dir, SSH_HOST_KEY: join(dir, 'host.pub'), GH_TOKEN: 'de-outra-pessoa' };
  const run = spawnSync('setsid', ['-w', 'bash', '-c', 'echo $$ >"$FOKUS_ROOT/tela"; exec bash "$0"', script], { encoding: 'utf8', input: '', env });
  if (screen) spawnSync('flock', [join(dir, '.fokus-etapa6.log.trava'), 'true']); // espera o trabalho terminar
  const later = screen ? spawnSync('bash', [script, 'ver'], { encoding: 'utf8', env }).stdout : '';
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  const secrets = Object.fromEntries(readdirSync(join(dir, 'segredos')).map((name) => [name, read(`segredos/${name}`)]));
  // Nem a tela nem os argumentos (visíveis a qualquer usuário do servidor) podem levar o acesso, a chave ou o endereço dela.
  const visible = run.stdout + run.stderr + read('gh') + read('curl');
  assert.doesNotMatch(visible, new RegExp(TOKEN));
  if (secrets.LAW_SSH_KEY_B64) assert.ok(!visible.includes(secrets.LAW_SSH_KEY_B64));
  assert.doesNotMatch(run.stdout + run.stderr, /203\.0\.113\.9/);
  assert.deepEqual(readdirSync(temp), [], 'a pasta temporária, com a chave e o acesso, precisa sumir');
  return { ...run, later, secrets, keys: readFileSync(keys, 'utf8').trim().split('\n'), read };
}

test('the GitHub environment gets every value and the server keeps only the new key', (context) => {
  const run = setup(context);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /ETAPA 6: GITHUB PRONTO\./);
  assert.match(run.stdout, /continua pedindo a sua aprovação/);
  assert.deepEqual(run.read('variaveis').trim().split('\n'), [
    'LAW_WEB_ORIGIN=https://law.fokuscloud.com.br', 'LAW_FRAME_ANCESTORS=https://law.fokuscloud.com.br', 'LAW_LEGACY_SITE_ORIGIN=off',
  ]);
  assert.deepEqual({ ...run.secrets, LAW_SSH_KEY_B64: '' }, {
    LAW_SSH_KEY_B64: '', LAW_SSH_HOST: '203.0.113.9', LAW_SSH_USER: 'law-fokus-prod', LAW_PATH: '/home/law-fokus-prod/law-modulo',
    LAW_SSH_KNOWN_HOSTS: '203.0.113.9 ssh-ed25519 AAAAservidor\n',
  });
  // O par: a chave cadastrada no GitHub é a que abre a entrada liberada no servidor.
  const pair = spawnSync('bash', ['-c', 'umask 077; f="$(mktemp)"; base64 -d >"$f"; ssh-keygen -y -f "$f"; rm -f "$f"'], { encoding: 'utf8', input: run.secrets.LAW_SSH_KEY_B64 });
  assert.equal(run.keys[1].split(' ')[2], pair.stdout.split(' ')[1]);
  assert.equal(run.keys.length, 2);
  assert.equal(run.keys[0], OTHER_KEYS);
  assert.match(run.keys[1], /^restrict ssh-ed25519 \S+ github-law-prod-\d{14}$/);
  assert.notEqual(run.keys[1], OLD_KEY);
  assert.equal(run.read('revogado'), `{"credentials":["${TOKEN}"]}`);
});

test('a failure before the key is sent leaves the previous key in place and cancels the access', (context) => {
  for (const [options, message] of [
    [{ login: 'outra-conta' }, /outra conta/],
    [{ refuse: 'LAW_SSH_KNOWN_HOSTS' }, /recusou o segredo LAW_SSH_KNOWN_HOSTS/],
    [{ refuse: 'variable set' }, /recusou a variável/],
  ]) {
    const run = setup(context, options);
    assert.equal(run.status, 1);
    assert.match(run.stdout, message);
    assert.match(run.stdout, /ETAPA 6 NÃO CONCLUÍDA/);
    assert.deepEqual(run.keys, [OTHER_KEYS, OLD_KEY]);
    assert.notEqual(run.read('revogado'), '');
  }
});

test('when GitHub may have received the new key, both keys keep working', (context) => {
  const run = setup(context, { refuse: 'LAW_SSH_KEY_B64' });
  assert.equal(run.status, 1);
  assert.equal(run.keys.length, 3);
  assert.notEqual(run.read('revogado'), '');
});

test('nothing reaches GitHub when the server is not ready', (context) => {
  for (const options of [{ ssh: 255 }, { address: '10.0.0.4' }, { sum: 1 }, { refuse: 'auth login' }]) {
    const run = setup(context, options);
    assert.equal(run.status, 1);
    assert.deepEqual(run.secrets, {});
    assert.deepEqual(run.keys, [OTHER_KEYS, OLD_KEY]);
  }
});

test('the work goes on when the phone closes the terminal, and the result can be seen later', (context) => {
  // A tela é o processo que lançou o trabalho; derrubá-la no meio do login é o que o celular faz ao trocar de aba.
  const run = setup(context, { during: 'kill -HUP "$(cat "$FOKUS_ROOT/tela")"; sleep 0.5', screen: true });
  assert.notEqual(run.status, 0);
  assert.match(run.read('.fokus-etapa6.log'), /ETAPA 6: GITHUB PRONTO\./);
  assert.notEqual(run.read('revogado'), '');
  assert.match(run.later, /ETAPA 6: GITHUB PRONTO\./);
});

test('stopping from the keyboard undoes the key and cancels nothing else', (context) => {
  const run = setup(context, { during: 'kill -INT -- "-$(cat "$FOKUS_ROOT/tela")"; sleep 20', screen: true });
  assert.notEqual(run.status, 0);
  assert.match(run.later, /A chave nova foi retirada do servidor/);
  assert.match(run.later, /ETAPA 6 NÃO CONCLUÍDA/);
  assert.deepEqual(run.secrets, {});
});

test('what still needs attention is said at the end', (context) => {
  const lacking = setup(context, { missing: 'pm2\nweb.env' });
  assert.equal(lacking.status, 0, lacking.stderr);
  assert.match(lacking.stdout, /não encontraria no servidor: pm2,web\.env\./);
  assert.match(setup(context, { reviewers: 0 }).stdout, /o ambiente não pede aprovação/);
  assert.match(setup(context, { revoke: 422 }).stdout, /não consegui cancelar o acesso/);
});
