import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../deploy/law-dev/alerta-copias.sh', import.meta.url));
const GOOD = 'RESULTADO: todas as cópias em dia e inteiras.';
const URL_BETTER = 'https://incidents.betterstack.com/api/v1/heartbeat/ficticio';

/** Roda o alerta com uma conferência e um `curl` de mentira, que anota os endereços tocados. */
function alert(context, result, { args = [], url = URL_BETTER, curlStatus = 0, health = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fokus-alerta-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'conf'), `ALERT_URL=${url}\n`);
  writeFileSync(join(dir, 'conferir.sh'), `printf '%s\\n' '=== detalhe ===' '${result}' '- item.'\n`);
  writeFileSync(join(dir, 'bin', 'id'), '#!/bin/sh\necho 0\n', { mode: 0o755 });
  writeFileSync(join(dir, 'bin', 'curl'), `#!/bin/sh\necho "$*" >> '${dir}/args'\ncat >> '${dir}/toques'\nexit ${curlStatus}\n`, { mode: 0o755 });
  if (health !== null) {
    mkdirSync(join(dir, 'estado'));
    writeFileSync(join(dir, 'estado', 'unico'), '');
    writeFileSync(join(dir, 'saude'), `#!/bin/sh\ncat '${dir}/estado/falhas' > '${dir}/contagem'\nexit ${health}\n`, { mode: 0o755 });
  }
  const run = spawnSync('bash', [script, ...args], { encoding: 'utf8', input: '', env: {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, ALERT_CONF: join(dir, 'conf'), ALERT_CHECK: join(dir, 'conferir.sh'), ALERT_PAUSE: '0', ALERT_STATE: join(dir, 'estado'), ALERT_HEALTH: join(dir, 'saude'),
  } });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  // O endereço do monitor é tratado como segredo: não vai à tela nem aos argumentos, que qualquer usuário do servidor vê.
  assert.doesNotMatch(run.stdout + run.stderr + read('args'), /ficticio/);
  return { ...run, count: read('contagem'), touches: [...read('toques').matchAll(/url = "([^"]+)"/g)].map((found) => found[1]) };
}

test('the monitor hears "all good" only when every backup is good', (context) => {
  const good = alert(context, GOOD);
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual(good.touches, [URL_BETTER]);
  for (const result of ['RESULTADO: ATENÇÃO.', 'RESULTADO: PAROU. Nada foi alterado.', 'sem resultado']) {
    const bad = alert(context, result);
    assert.equal(bad.status, 1);
    assert.deepEqual(bad.touches, [`${URL_BETTER}/fail`]);
  }
});

test('a monitor that does not take failures is left without the touch', (context) => {
  const bad = alert(context, 'RESULTADO: ATENÇÃO.', { url: 'https://monitor.example/api/push/ficticio?status=up' });
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.touches, []);
});

test('the e-mail test reports a failure and then goes back to normal', (context) => {
  assert.deepEqual(alert(context, GOOD, { args: ['testar'] }).touches, [`${URL_BETTER}/fail`, URL_BETTER]);
  assert.equal(alert(context, GOOD, { args: ['testar'], curlStatus: 22 }).status, 1);
  assert.equal(alert(context, GOOD, { args: ['outro'] }).status, 2);
});

test('with a single monitor, the test never closes a real incident', (context) => {
  for (const health of [0, 1]) {
    const run = alert(context, GOOD, { args: ['testar'], health });
    assert.deepEqual(run.touches, [`${URL_BETTER}/fail`], 'o toque só pode vir da conferência de verdade');
    assert.equal(run.count, '1\n', 'um problema que continua é informado de novo na mesma hora');
    assert.equal(run.status, health);
  }
  assert.deepEqual(alert(context, GOOD, { health: 0 }).touches, []);
});
