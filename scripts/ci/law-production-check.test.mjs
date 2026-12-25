import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/conferir-producao.sh', import.meta.url));
const MONITOR = 'https://uptime.betterstack.com/api/v1/heartbeat/ficticio';
const CRON = '*/30 * * * * root /usr/local/sbin/fokus-law-health-ping\n0 2 * * * root /usr/local/sbin/copia\n';
const COPIES = 'RESULTADO: todas as cópias em dia e inteiras.';
const alertScript = fileURLToPath(new URL('../../deploy/law-dev/alerta-queda.sh', import.meta.url));
const GOOD = 'Checksum do backup conferido.\nRestaurado (tabelas, gatilhos): 104\t2\nRestauração conferida: contagens iguais.\nBanco de ensaio fokus_prod_restore_ensaio apagado.';

/** Um servidor de mentira. `down`: trecho do endereço que não responde. */
function check(context, { deadline = 'sim', cron = CRON, rehearsal = GOOD, answer = 'sim', down = 'nada', log = '', vhost = '', copies = COPIES, unique = false, nginx = 'ok' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-etapa8-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ['bin', 'sbin', 'units', 'cron/etc/cron.d', 'estado', 'home/.pm2/logs', 'conf.d']) mkdirSync(join(dir, path), { recursive: true });
  const fake = (path, body) => writeFileSync(join(dir, path), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  fake('bin/id', 'echo 0');
  fake('bin/systemctl', `echo "$*" >> '${dir}/systemctl'`);
  // Os argumentos ficam anotados: o endereço do monitor não pode aparecer neles.
  fake('bin/curl', `echo "$*" >> '${dir}/args'; case "$*" in *${down}*) exit 22 ;; *--config*) cat >> '${dir}/toques' ;; esac`);
  fake('sbin/fokus-law-backup-prod', `echo feito >> '${dir}/copia'`);
  writeFileSync(join(dir, 'ensaio'), `${rehearsal}\n`);
  fake('sbin/fokus-law-restore-rehearsal-prod', `cat '${dir}/ensaio'; ! grep -q '^ERRO' '${dir}/ensaio'`);
  writeFileSync(join(dir, 'cron/etc/cron.d/fokus-law-health'), cron);
  writeFileSync(join(dir, 'home/.pm2/logs/fokus-law-api-prod-out.log'), log);
  writeFileSync(join(dir, 'vhost'), vhost);
  // `nginx -T` mostra a configuração em uso; `recusa` simula um nginx que não aceita o arquivo novo, e `ignora`, um que não o lê.
  fake('bin/nginx', `[ "$1" = -T ] && { ${nginx === 'ignora' ? ':' : `cat '${dir}'/conf.d/* 2>/dev/null; true`}; exit 0; }; ${nginx === 'recusa' ? 'exit 1' : 'exit 0'}`);
  const conf = join(dir, '.fokus-alerta-copias.env');
  writeFileSync(conf, `ALERT_URL=${MONITOR}\n`);
  writeFileSync(join(dir, 'conferir-copias.sh'), `echo '${copies}'\n`);
  if (unique) for (const mark of ['unico', 'prazo']) writeFileSync(join(dir, 'estado', mark), '');
  const run = spawnSync('bash', [script], { encoding: 'utf8', input: `${answer}\n${deadline}\n`, env: {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, FOKUS_ROOT: dir, FOKUS_SBIN: join(dir, 'sbin'), SYSTEMD_UNITS: join(dir, 'units'), CRON_ROOT: join(dir, 'cron'),
    SITE_HOME: join(dir, 'home'), NGINX_VHOST: join(dir, 'vhost'), ALERT_CONF: conf, ALERT_CHECK: join(dir, 'conferir-copias.sh'), ALERT_STATE: join(dir, 'estado'), NGINX_CONF_D: join(dir, 'conf.d'),
  } });
  const read = (path) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : '');
  assert.doesNotMatch(run.stdout + run.stderr + read('args'), /ficticio|111\.444/);
  return { ...run, cron: read('cron/etc/cron.d/fokus-law-health'), touches: read('toques'), systemctl: read('systemctl'), unique: existsSync(join(dir, 'estado/unico')), format: read('conf.d/fokus-law-log-privado.conf') };
}

test('the backup is proved and the downtime monitor moves to production', (context) => {
  const run = check(context, { vhost: 'add_header Strict-Transport-Security "max-age=1" always;\naccess_log /x law_private;\naccess_log /x law_private;' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /104 tabelas e 2 gatilhos/);
  assert.match(run.stdout, /SERVIDOR CONFERIDO\./);
  assert.match(run.touches, /url = ".*ficticio"/);
  assert.match(run.systemctl, /enable --now fokus-law-prod-saude\.timer/);
  assert.match(run.cron, /^# Passou para o Law de produção: \*\/30/m);
  assert.match(run.cron, /^0 2 \* \* \* root \/usr\/local\/sbin\/copia$/m);
  assert.equal(run.unique, true);

  // Sem o prazo curto no site do monitor, a queda do servidor inteiro passaria um dia sem aviso.
  const late = check(context, { deadline: 'não' });
  assert.equal(late.unique, true);
  assert.match(late.stdout, /mudar o prazo do monitor para 5 minutos/);
});

test('the test system keeps its monitor when production does not take over', (context) => {
  for (const options of [{ answer: 'não' }, { down: 'signed-out' }, { copies: 'RESULTADO: ATENÇÃO.' }]) {
    const run = check(context, options);
    assert.equal(run.cron, CRON);
    assert.equal(run.unique, false);
    assert.doesNotMatch(run.systemctl, /enable/);
    assert.match(run.stdout, /CONFERIDO, com pendências/);
  }
});

test('one monitor speaks for the Law and the backups, and a single failure is not an alert', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-saude-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'conf'), `ALERT_URL=${MONITOR}\n`);
  // `fora` faz o Law não responder; os toques no monitor ficam anotados.
  writeFileSync(join(dir, 'curl'), `#!/usr/bin/env bash
case "$*" in *--config*) cat >> '${dir}/toques' ;; *) [ ! -e '${dir}/fora' ] ;; esac\n`, { mode: 0o755 });
  const now = Math.floor(Date.now() / 1000);
  const state = (text) => writeFileSync(join(dir, 'estado'), text);
  const run = () => {
    rmSync(join(dir, 'toques'), { force: true });
    const { status } = spawnSync('bash', [alertScript], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, ALERT_CONF: join(dir, 'conf'), ALERT_STATE: dir } });
    return [status, existsSync(join(dir, 'toques')) ? readFileSync(join(dir, 'toques'), 'utf8') : ''];
  };
  const good = [0, `url = "${MONITOR}"\n`];
  const failure = (reason) => [1, `url = "${MONITOR}/fail"\ndata = "${reason}"\n`];
  state(`bom ${now}\n`);
  assert.deepEqual(run(), good);
  writeFileSync(join(dir, 'fora'), '');
  assert.deepEqual(run(), [1, '']);
  assert.deepEqual(run(), failure('O Fokus Law de producao nao responde.'));
  assert.deepEqual(run(), [1, ''], 'o mesmo problema não gera um aviso a cada 5 minutos');
  rmSync(join(dir, 'fora'));
  assert.deepEqual(run(), good);
  // Com o Law no ar, uma cópia ruim ou uma conferência parada não pode ser encoberta pelo toque.
  for (const [text, reason] of [[`ruim ${now}\n`, 'Alguma copia de seguranca do servidor nao esta em dia.'], [`bom ${now - 100_000}\n`, 'A conferencia diaria das copias nao rodou.'], ['', 'Alguma copia de seguranca do servidor nao esta em dia.']]) {
    state(text);
    assert.deepEqual(run(), [1, '']);
    assert.deepEqual(run(), failure(reason));
    state(`bom ${now}\n`);
    assert.deepEqual(run(), good);
  }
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
  const cron = CRON.replace('*/30', '# */30');
  const run = check(context, { unique: true, answer: '', cron });
  assert.match(run.stdout, /Ligado: Law de produção e cópias/);
  assert.doesNotMatch(run.stdout, /Digite sim|fica sem alerta/);
  assert.equal(run.cron, cron);
});

test('a failed rehearsal, a leftover copy and data in the logs are reported without showing them', (context) => {
  assert.match(check(context, { rehearsal: 'ERRO: contagens diferentes da origem; o ensaio falhou.' }).stdout, /por que o ensaio de restauração falhou/);
  assert.match(check(context, { rehearsal: GOOD.replace(/\nBanco.*/, '') }).stdout, /por que o ensaio de restauração falhou/);
  assert.match(check(context, { log: '{"msg":"CPF 111.444.777-35"}\n{"authorization":"[Redacted]"}\n' }).stdout, /examinar 1 linhas/);
  const down = check(context, { down: '3411' });
  assert.equal(down.status, 1);
  assert.equal(down.cron, CRON);
});
