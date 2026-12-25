import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/conferir-producao.sh', import.meta.url));
const MONITOR = 'https://uptime.betterstack.com/api/v1/heartbeat/ficticio';
const CRON = `# comentário\n*/5 * * * * root curl -fsS http://127.0.0.1:3401/health/ready >/dev/null && curl -fsS "${MONITOR}" >/dev/null\n0 3 * * * root /bin/true\n`;
const GOOD = 'Checksum do backup conferido.\nRestaurado (tabelas, gatilhos): 104\t2\nRestauração conferida: contagens iguais.\nBanco de ensaio fokus_prod_restore_ensaio apagado.';

/** Um servidor de mentira. `down`: trecho do endereço que não responde. */
function check(context, { cron = CRON, rehearsal = GOOD, answer = 'sim', down = 'nada', log = '', vhost = '', configured = false, files = {}, nginx = 'ok' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-etapa8-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ['bin', 'sbin', 'units', 'cron/etc/cron.d', 'cron/usr/local/bin', 'cron/root', 'home/.pm2/logs', 'conf.d']) mkdirSync(join(dir, path), { recursive: true });
  const fake = (path, body) => writeFileSync(join(dir, path), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fake('bin/id', 'echo 0');
  fake('bin/systemctl', `echo "$*" >> '${dir}/systemctl'`);
  // Os argumentos ficam anotados: o endereço do monitor não pode aparecer neles.
  fake('bin/curl', `echo "$*" >> '${dir}/args'; case "$*" in *${down}*) exit 22 ;; *--config*) cat >> '${dir}/toques' ;; esac`);
  fake('sbin/fokus-law-backup-prod', `echo feito >> '${dir}/copia'`);
  writeFileSync(join(dir, 'ensaio'), `${rehearsal}\n`);
  fake('sbin/fokus-law-restore-rehearsal-prod', `cat '${dir}/ensaio'; ! grep -q '^ERRO' '${dir}/ensaio'`);
  writeFileSync(join(dir, 'cron/etc/cron.d/fokus-saude'), cron);
  writeFileSync(join(dir, 'home/.pm2/logs/fokus-law-api-prod-out.log'), log);
  writeFileSync(join(dir, 'vhost'), vhost);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, 'cron', path), text);
  // `nginx -T` mostra a configuração em uso; `recusa` simula um nginx que não aceita o arquivo novo, e `ignora`, um que não o lê.
  fake('bin/nginx', `[ "$1" = -T ] && { ${nginx === 'ignora' ? ':' : `cat '${dir}'/conf.d/* 2>/dev/null; true`}; exit 0; }; ${nginx === 'recusa' ? 'exit 1' : 'exit 0'}`);
  const conf = join(dir, '.fokus-alerta-law-prod.env');
  if (configured) writeFileSync(conf, `ALERT_URL=${MONITOR}\n`);
  const run = spawnSync('bash', [script], { encoding: 'utf8', input: `${answer}\n`, env: {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, FOKUS_ROOT: dir, FOKUS_SBIN: join(dir, 'sbin'), SYSTEMD_UNITS: join(dir, 'units'), CRON_ROOT: join(dir, 'cron'),
    SITE_HOME: join(dir, 'home'), NGINX_VHOST: join(dir, 'vhost'), HEALTH_CONF: conf, NGINX_CONF_D: join(dir, 'conf.d'),
  } });
  const read = (path) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : '');
  assert.doesNotMatch(run.stdout + run.stderr + read('args'), /ficticio|111\.444/);
  return { ...run, cron: read('cron/etc/cron.d/fokus-saude'), touches: read('toques'), systemctl: read('systemctl'), conf: existsSync(conf), format: read('conf.d/fokus-law-log-privado.conf') };
}

test('the backup is proved and the downtime monitor moves to production', (context) => {
  const run = check(context, { vhost: 'add_header Strict-Transport-Security "max-age=1" always;\naccess_log /x law_private;\naccess_log /x law_private;' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /104 tabelas e 2 gatilhos/);
  assert.match(run.stdout, /Serviço do monitor: uptime\.betterstack\.com\n/);
  assert.match(run.stdout, /SERVIDOR CONFERIDO\./);
  assert.match(run.touches, /url = ".*ficticio"/);
  assert.match(run.systemctl, /enable --now fokus-law-prod-saude\.timer/);
  assert.match(run.cron, /^# Passou para o Law de produção: \*\/5/m);
  assert.match(run.cron, /^0 3 \* \* \* root \/bin\/true$/m);
});

test('the test system keeps its monitor when production does not take over', (context) => {
  for (const options of [{ answer: 'não' }, { down: 'signed-out' }, { cron: '0 3 * * * root /bin/true\n' }, { cron: CRON + CRON.replace('ficticio', 'ficticio2') }]) {
    const run = check(context, options);
    assert.equal(run.cron, options.cron ?? CRON);
    assert.equal(run.conf, false);
    assert.match(run.stdout, /CONFERIDO, com pendências/);
  }
});

test('the monitor is found when the schedule only calls a script, and never confused with the one of the backups', (context) => {
  const called = '*/5 * * * * root /usr/local/bin/saude.sh\n';
  const files = {
    'usr/local/bin/saude.sh': 'source /root/.saude.env\ncurl -fsS "http://127.0.0.1:$PORTA/health/ready" && curl -fsS "$URL"\n',
    'root/.saude.env': `PORTA=3401\nURL=${MONITOR}\n`,
  };
  const run = check(context, { cron: called, files });
  assert.match(run.touches, /ficticio"/);
  assert.equal(run.cron, `# Passou para o Law de produção: ${called}`);

  // Outras formas de escrever a mesma coisa: pasta pessoal, endereço em outra linha do arquivo e outro serviço de monitor.
  const health = '127.0.0.1:3401/health/ready';
  for (const [cron, more] of [
    [`*/5 * * * * root curl -fsS ${health} && curl -fsS "$(cat ~/.monitor)"\n`, { 'root/.monitor': `${MONITOR}\n` }],
    [`*/5 * * * * root curl -fsS ${health} && curl -fsS "$(<$HOME/.monitor)"\n`, { 'root/.monitor': `${MONITOR}\n` }],
    [`*/5 * * * * root curl -fsS ${health} &&\n curl -fsS ${MONITOR}\n`, {}],
    [`*/5 * * * * root curl -fsS ${health} && curl https://hc.exemplo.com/ficticio\n`, {}],
  ]) {
    const other = check(context, { cron, files: more });
    assert.match(other.touches, /ficticio"/, cron + other.stdout);
    assert.doesNotMatch(other.cron, /^[^#\n]/m);
  }

  // Os outros agendamentos do mesmo arquivo continuam.
  const mixed = `AVISO=${MONITOR}\n*/5 * * * * root curl -fsS ${health} && curl -fsS $AVISO\n0 2 * * * root /usr/local/sbin/copia\n`;
  const kept = check(context, { cron: mixed });
  assert.match(kept.touches, /ficticio"/);
  assert.equal(kept.cron, mixed.replace('*/5', '# Passou para o Law de produção: */5'));

  // O endereço de outro agendamento nunca é tomado pelo do monitor, nem quando vem logo abaixo.
  for (const probe of [`curl -fsS ${health}`, `curl -fsS ${health} &&`]) {
    const foreign = `*/5 * * * * root ${probe}\n0 2 * * * root curl -fsS https://arquivo.exemplo.com/ficticio\nOUTRO=https://outro.exemplo.com/ficticio\n`;
    const safe = check(context, { cron: foreign });
    assert.equal(safe.cron, foreign);
    assert.equal(safe.touches, '');
    assert.match(safe.stdout, /Não achei/);
  }

  const lost = check(context, { cron: called, files: { ...files, 'root/.saude.env': 'PORTA=3401\n' } });
  assert.match(lost.stdout, /\/etc\/cron\.d\/fokus-saude, linha 1, com 0 endereço/);
  assert.equal(lost.cron, called);
  const hidden = check(context, { cron: `*/5 * * * * root curl -fsS ${health} && avisa AbCdEfGhIjKlMnOpQrStUvWx1234 /root/.nada\n` });
  assert.match(hidden.stdout, /avisa \*\*\* \/root\/\.nada/);
  assert.match(hidden.stdout, /\/root\/\.nada: não existe/);
});

test('the lines for the CloudPanel are exact, and a refused nginx file is taken back', (context) => {
  const vhost = 'server { access_log /home/law/logs/access.log main; location / { proxy_pass http://127.0.0.1:3410; } }';
  const run = check(context, { vhost });
  assert.match(run.stdout, /add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;\naccess_log \/home\/law\/logs\/access\.log law_private;\nerror_log \/dev\/null;/);
  assert.match(run.format, /log_format law_private/);
  // Um registro comum esquecido em qualquer bloco ainda guardaria endereços completos.
  const partial = check(context, { vhost: 'access_log /x main;\nlocation / { access_log /x law_private; }' });
  assert.match(partial.stdout, /trocar \{\{nginx_access_log\}\}/);
  for (const nginx of ['recusa', 'ignora']) {
    const refused = check(context, { vhost, nginx });
    assert.equal(refused.format, '');
    assert.doesNotMatch(refused.stdout, /access_log \//);
  }
});

test('running again does not ask nor change the schedule', (context) => {
  const run = check(context, { configured: true, answer: '' });
  assert.match(run.stdout, /Já estava ligado/);
  assert.equal(run.cron, CRON);
});

test('a failed rehearsal, a leftover copy and data in the logs are reported without showing them', (context) => {
  assert.match(check(context, { rehearsal: 'ERRO: contagens diferentes da origem; o ensaio falhou.' }).stdout, /por que o ensaio de restauração falhou/);
  assert.match(check(context, { rehearsal: GOOD.replace(/\nBanco.*/, '') }).stdout, /por que o ensaio de restauração falhou/);
  assert.match(check(context, { log: '{"msg":"CPF 111.444.777-35"}\n{"authorization":"[Redacted]"}\n' }).stdout, /examinar 1 linhas/);
  const down = check(context, { down: '3411' });
  assert.equal(down.status, 1);
  assert.equal(down.cron, CRON);
});
