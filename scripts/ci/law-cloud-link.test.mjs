import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/ligar-producao.sh', import.meta.url));
const ISSUER = 'https://www.fokuscloud.com.br';
const vhost = (names, web, api) => `server {
  listen 443 ssl; # server_name comentado.exemplo;
  server_name ${names};
  location /api/ { proxy_pass http://127.0.0.1:${api}/; }
  location / { proxy_pass http://127.0.0.1:${web}; }
}\n`;

/** Um servidor de mentira com o Cloud (login já cadastrado), o Law de produção e o nginx. */
function server(context, { triggers = '1', vhosts = { 'law.fokuscloud.com.br.conf': vhost('law.fokuscloud.com.br', 3400, 3401) }, breaks = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-ligar-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = (...parts) => { const path = join(dir, ...parts); mkdirSync(path, { recursive: true }); return path; };
  const cloud = at('home', 'cloud', 'htdocs', 'app');
  const release = at('home', 'cloud', 'htdocs', 'app', 'releases', 'r1');
  for (const part of ['.release', 'public/auth']) at('home', 'cloud', 'htdocs', 'app', 'releases', 'r1', part);
  writeFileSync(join(release, '.release', 'manifest.json'), '{}');
  writeFileSync(join(release, 'public', 'auth', 'entrar.js'), '');
  symlinkSync(release, join(cloud, 'current'));
  at('home', 'cloud', 'htdocs', 'app', 'shared');
  const key = join(cloud, 'shared', 'chave.pem');
  writeFileSync(key, 'ficticia');
  const files = { cloud: join(cloud, 'shared', '.env'), api: join(at('home', 'law-fokus-prod', 'law-modulo', 'shared'), 'api.env') };
  writeFileSync(files.cloud, `APP_NAME="Fokus Cloud"\nLAW_API_URL=\nFOKUS_OIDC_ISSUER=${ISSUER}\nFOKUS_OIDC_CLIENT_ID=fokus-law-web
FOKUS_OIDC_REDIRECT_URI=https://law.fokuscloud.com.br/auth/callback\nFOKUS_OIDC_PRIVATE_KEY_PATH=${key}\nFOKUS_OIDC_KEY_ID=k1\n`, { mode: 0o600 });
  symlinkSync(files.cloud, join(release, '.env'));
  writeFileSync(files.api, `LAW_DATABASE_NAME=fokus_prod\nCLOUD_OIDC_ISSUER=${ISSUER}\n`, { mode: 0o600 });
  writeFileSync(join(dir, 'home', 'law-fokus-prod', 'law-modulo', 'shared', 'web.env'), `CLOUD_OIDC_ISSUER=${ISSUER}\n`);
  const user = spawnSync('id', ['-un'], { encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(at('php', '8.4', 'fpm', 'pool.d'), 'fokuscloud.com.br.conf'), `[site]\nuser = ${user}\n`);
  at('nginx'); at('units'); at('copias');
  for (const [name, text] of Object.entries(vhosts)) writeFileSync(join(dir, 'nginx', name), text);
  const fake = (name, body) => writeFileSync(join(at('bin'), name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fake('id', '[ "$1" = -u ] && [ $# -eq 1 ] && echo 0; exit 0');
  fake('mysql', `echo ${triggers}`);
  fake('sudo', 'shift 2; exec "$@"');
  fake('runuser', "echo /opt/node/bin/pm2; echo /opt/node/bin/node");
  fake('systemctl', `echo "$*" >> '${dir}/systemctl'; [ "$1" != is-enabled ] || [ -f '${dir}/ligado' ] || exit 1; [ "$1" != enable ] || touch '${dir}/ligado'`);
  fake('php', `case "$*" in
  *LIGADAS=*) echo LIGADAS=0 ;;
  *LIGACAO=*) n=$(grep -cE '^LAW_(API_URL=http://127.0.0.1:3411|OIDC_ISSUER=${ISSUER}|UNIT_PROJECTION_SECRET=.{32,}|SERVICE_SECRET=.{32,})$' '${files.cloud}'); [ "$n" -eq 4 ] && echo LIGACAO=1 || echo LIGACAO=0 ;;
esac`);
  // O Cloud: com `breaks`, para de atender assim que a configuração muda.
  fake('curl', `for url; do :; done; code=200; body='{}'
case "$url" in
  *example.com*) code=400 ;;
  */oauth/authorize*) code=302 ;;
  *openid-configuration*) body='{"issuer":"${ISSUER}"}' ;;
  *jwks.json*) body='{"keys":[{"kid":"k1"}]}' ;;
  */entrar) ${breaks ? `grep -q '^LAW_SERVICE_SECRET=' '${files.cloud}' && code=500` : ':'} ;;
esac
printf '%s\\n%s' "$body" "$code"`);
  const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
  const run = (answer = 'sim') => {
    // `script` dá ao comando um terminal, de onde ele lê a resposta.
    const done = spawnSync('script', ['-qec', `bash '${script}'`, '/dev/null'], { encoding: 'utf8', input: `${answer}\n`, env: {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOMES: join(dir, 'home'), PHP_DIR: join(dir, 'php'), PHP_BIN: 'php', BACKUP_PARENT: join(dir, 'copias'),
      FOKUS_ROOT: dir, NGINX_VHOSTS: join(dir, 'nginx'), SYSTEMD_UNITS: join(dir, 'units'),
    } });
    for (const [, value] of (read(files.cloud) + read(files.api)).matchAll(/_SECRET=(.+)/g)) assert.ok(!done.stdout.includes(value));
    return { status: done.status, screen: done.stdout.replaceAll('\r', '') };
  };
  return { dir, files, read, run, state: () => [read(files.cloud), read(files.api), readdirSync(join(dir, 'units'))] };
}
const value = (text, name) => new RegExp(`^${name}=(.*)$`, 'm').exec(text)?.[1];

test('Cloud and Law get the same two passwords, and nothing else changes', (context) => {
  const box = server(context);
  const { status, screen } = box.run();
  assert.equal(status, 0, screen);
  assert.match(screen, /Cloud e Law ligados\./);
  assert.match(screen, /site law\.fokuscloud\.com\.br, apontar para as portas 3410/);
  const [cloud, api, units] = box.state();
  const names = ['LAW_UNIT_PROJECTION_SECRET', 'LAW_SERVICE_SECRET'];
  for (const name of names) {
    assert.match(value(cloud, name), /^[0-9a-f]{64}$/);
    assert.equal(value(cloud, name), value(api, name));
  }
  assert.notEqual(value(cloud, names[0]), value(cloud, names[1]));
  assert.equal(value(cloud, 'LAW_API_URL'), 'http://127.0.0.1:3411');
  assert.equal(value(api, 'LAW_CLOUD_SERVICE_URL'), ISSUER);
  assert.match(cloud, /^APP_NAME="Fokus Cloud"\n/);
  assert.match(api, /^LAW_DATABASE_NAME=fokus_prod\n/);
  assert.deepEqual(units, ['pm2-law-fokus-prod.service']);
  const unit = box.read(join(box.dir, 'units', units[0]));
  assert.match(unit, /^User=law-fokus-prod$/m);
  assert.match(unit, /^ExecStart=\/opt\/node\/bin\/pm2 resurrect$/m);
  assert.doesNotMatch(box.read(join(box.dir, 'systemctl')), /^(re)?start/m, 'nada é reiniciado');

  const again = box.run('não');
  assert.equal(again.status, 0, again.screen);
  assert.match(again.screen, /já estavam ligados/);
  assert.match(again.screen, /Já estava ligada/);
  assert.deepEqual(box.state(), [cloud, api, units]);
});

test('without a "sim", or when the Cloud stops answering, everything stays as it was', (context) => {
  const cancelled = server(context);
  const before = cancelled.state();
  assert.match(cancelled.run('n').screen, /cancelado/);
  assert.deepEqual(cancelled.state(), before);

  const broken = server(context, { breaks: true });
  const original = broken.state();
  const { status, screen } = broken.run();
  assert.equal(status, 1);
  assert.match(screen, /A mudança foi desfeita/);
  assert.match(screen, /de volta, tudo como antes/);
  assert.deepEqual(broken.state(), original);
});

test('a MySQL that would refuse the migrations stops everything before any change', (context) => {
  for (const triggers of ['0', '']) {
    const box = server(context, { triggers });
    const before = box.state();
    assert.equal(box.run().status, 1);
    assert.deepEqual(box.state(), before);
  }
});

test('the address check protects the test system', (context) => {
  const ready = server(context, { vhosts: { 'law.fokuscloud.com.br.conf': vhost('law.fokuscloud.com.br', 3410, 3411) } });
  assert.match(ready.run().screen, /SERVIDOR PRONTO PARA A PUBLICAÇÃO/);
  const shared = server(context, { vhosts: { 'law.conf': vhost('law.fokuscloud.com.br\n    law.ios1vcrime.com.br', 3400, 3401) } });
  const { screen } = shared.run();
  assert.match(screen, /NÃO mude as portas/);
  assert.doesNotMatch(screen, /apontar para as portas/);
  const named = server(context, { vhosts: { 'law.conf': 'upstream law { server 127.0.0.1:3400; }\nserver { server_name law.fokuscloud.com.br; location / { proxy_pass http://law; } }\n' } });
  assert.match(named.run().screen, /Portas de hoje: nenhuma\n[^]*apontar para as portas 3410/);
  const none = server(context, { vhosts: { 'outro.conf': vhost('xlaw.fokuscloud.com.br', 1, 2) } });
  assert.match(none.run().screen, /achei 0/);
});
