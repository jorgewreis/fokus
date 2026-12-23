import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('rolls back to the previous Law release when the new release fails readiness', (context) => {
  // Exercise the exact remote activation script with local substitutes for MySQL, PM2 and readiness.
  const workflow = readFileSync(new URL('../../.github/workflows/law-deploy.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /^      WG_HELPER: \$\{\{ runner\.temp \}\}/m, 'runner.temp is valid only in step-level contexts');
  assert.match(workflow, /path: \$\{\{ runner\.temp \}\}\/law-bundle\/\n\s+(?:#.*\n\s+)?include-hidden-files: true/,
    'the Next standalone build is hidden under .next and must survive artifact upload');
  assert.match(workflow, /LAW_RELEASE_SHA: \$\{\{ steps\.release\.outputs\.release \}\}/, 'the packaged source has no .git, so the build must receive the SHA');
  const activate = workflow.match(/<<'ACTIVATE_RELEASE'\n([\s\S]*?)^          ACTIVATE_RELEASE$/m)?.[1]
    .split('\n').map((line) => line.replace(/^ {10}/, '')).join('\n');
  assert.ok(activate);

  const base = mkdtempSync(join(tmpdir(), 'fokus-law-release-'));
  context.after(() => rmSync(base, { recursive: true, force: true }));
  const previous = 'a'.repeat(40);
  const candidate = 'b'.repeat(40);
  const candidateDir = join(base, 'releases', candidate);
  const previousDir = join(base, 'releases', previous);
  for (const dir of [candidateDir, previousDir]) {
    mkdirSync(join(dir, 'api'), { recursive: true });
    mkdirSync(join(dir, 'web', 'apps', 'law-web', '.next'), { recursive: true });
    writeFileSync(join(dir, 'web', 'apps', 'law-web', '.next', 'BUILD_ID'), 'fixture-build');
    writeFileSync(join(dir, 'web', 'apps', 'law-web', 'server.js'), '');
  }
  const shared = join(base, 'shared');
  mkdirSync(shared);
  for (const file of ['api.env', 'web.env', 'migrate.env']) writeFileSync(join(shared, file), '');
  for (const dir of [candidateDir, previousDir]) {
    writeFileSync(join(dir, 'api', 'migrate.mjs'), `
      import { appendFileSync } from 'node:fs';
      const log = (line) => appendFileSync(process.env.FAKE_LAW_ORDER, line + '\\n');
      if (process.argv[2] === '--list') process.stdout.write(process.env.FAKE_LAW_PENDING ?? '');
      else if (process.argv[2] === '--check-data') {
        log('check');
        if (process.env.FAKE_LAW_DATA === 'unsafe') { console.error('Trava de dados'); process.exit(1); }
        process.stdout.write(process.env.FAKE_LAW_DATA);
      } else { log('migrate ' + (process.argv[2] ?? '')); }
      if (!process.argv[2]?.match(/--list|--check-data/)) appendFileSync(process.env.FAKE_LAW_MIGRATIONS, 'applied');
    `);
  }
  symlinkSync(previousDir, join(base, 'current'));

  const bin = join(base, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o700 });
  writeFileSync(join(bin, 'curl'), `#!/usr/bin/env bash
[[ "$(readlink "$FAKE_LAW_BASE/current")" == "$FAKE_LAW_PREVIOUS" ]]
`, { mode: 0o700 });
  writeFileSync(join(bin, 'sudo'), `#!/usr/bin/env bash
echo "backup $*" >> "$FAKE_LAW_ORDER"
[[ "$FAKE_LAW_BACKUP" == fails ]] && exit 1
[[ "$FAKE_LAW_BACKUP" == silent ]] || echo "Backup concluído: /var/backups/exemplo.sql.gz (10 bytes)."
`, { mode: 0o700 });
  writeFileSync(join(bin, 'pm2'), `#!/usr/bin/env bash
case "$1" in
  startOrReload) dirname "$2" > "$FAKE_LAW_BASE/pm2-release" ;;
  jlist)
    release="$(cat "$FAKE_LAW_BASE/pm2-release")"
    printf '[{"name":"fokus-law-api","pm2_env":{"pm_cwd":"%s","status":"online"}},{"name":"fokus-law-web","pm2_env":{"pm_cwd":"%s","status":"online"}}]\n' "$release" "$release"
    ;;
esac
`, { mode: 0o700 });

  const run = (sha, mode, apply = 'true', pending = '', { protect = 'false', data = 'com-dados', backup = 'ok' } = {}) => spawnSync('bash', ['-s', '--', base, sha, mode, apply, ...(protect === null ? [] : [protect])], {
    input: activate,
    encoding: 'utf8',
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LAW_BASE: base, FAKE_LAW_PREVIOUS: previousDir,
      FAKE_LAW_PENDING: pending, FAKE_LAW_MIGRATIONS: join(base, 'migrations-applied'),
      FAKE_LAW_ORDER: join(base, 'order'), FAKE_LAW_DATA: data, FAKE_LAW_BACKUP: backup,
    },
  });

  test('migration preview stops before applying or activating even when there are no pending migrations', () => {
    const emptyPreview = run(candidate, 'deploy', 'false');
    assert.equal(emptyPreview.status, 1);
    assert.match(emptyPreview.stderr, /Prévia somente: nada foi publicado/);
    assert.equal(readlinkSync(join(base, 'current')), previousDir);
    assert.equal(existsSync(join(base, 'pm2-release')), false);

    const pendingPreview = run(candidate, 'deploy', 'false', '086_example.sql');
    assert.equal(pendingPreview.status, 1);
    assert.match(pendingPreview.stdout, /086_example\.sql/);
    assert.equal(readlinkSync(join(base, 'current')), previousDir);
    assert.equal(existsSync(join(base, 'migrations-applied')), false);
  });

  // Trava de dados (REI-926): em produção, conferir, copiar e só então mudar o banco.
  const order = () => (existsSync(join(base, 'order')) ? readFileSync(join(base, 'order'), 'utf8').trim().split('\n') : []);
  const untouched = (result, message) => {
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    assert.equal(existsSync(join(base, 'migrations-applied')), false);
    assert.equal(existsSync(join(base, 'pm2-release')), false);
    assert.equal(readlinkSync(join(base, 'current')), previousDir);
  };
  untouched(run(candidate, 'deploy', 'true', '088_x.sql', { protect: 'true', data: 'unsafe' }), /trava de dados/i);
  assert.deepEqual(order(), ['check'], 'recusa antes do backup');
  untouched(run(candidate, 'deploy', 'true', '088_x.sql', { protect: 'true', backup: 'fails' }), /backup antes da migração falhou/);
  untouched(run(candidate, 'deploy', 'true', '088_x.sql', { protect: 'true', backup: 'silent' }), /não foi confirmado/);
  untouched(run(candidate, 'deploy', 'true', '088_x.sql', { protect: 'true', data: '' }), /não respondeu como esperado/);
  untouched(run(candidate, 'deploy', 'true', '088_x.sql', { protect: null, data: 'unsafe' }), /trava de dados/i);
  assert.match(workflow, /PROTECT_DATA: \$\{\{ inputs\.environment != 'law-dev' \}\}/);

  writeFileSync(join(shared, 'deploy.env'), 'LAW_PM2_SUFFIX=prod\n');
  rmSync(join(base, 'order'));
  run(candidate, 'deploy', 'true', '088_x.sql', { protect: 'true' });
  assert.deepEqual(order(), ['check', 'backup -n /usr/local/sbin/fokus-law-backup-prod', 'migrate --protect-data']);
  rmSync(join(base, 'order'));
  run(candidate, 'deploy', 'true', '001_x.sql', { protect: 'true', data: 'novo' });
  assert.deepEqual(order(), ['check', 'migrate --protect-data'], 'banco novo dispensa o backup');
  rmSync(join(shared, 'deploy.env'));
  rmSync(join(base, 'order'));
  rmSync(join(base, 'current'));
  symlinkSync(previousDir, join(base, 'current'));

  const failure = run(candidate, 'deploy', 'true', '088_x.sql');
  assert.deepEqual(order(), ['migrate'], 'o DEV segue como antes');
  assert.equal(failure.status, 1, failure.stderr);
  assert.match(failure.stderr, new RegExp(`rollback_to=${previous}`));
  assert.equal(readlinkSync(join(base, 'current')), candidateDir);

  const rollback = run(previous, 'rollback');
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.match(rollback.stdout, new RegExp(`Release ${previous} ativa \\(rollback\\)`));
  assert.equal(readlinkSync(join(base, 'current')), previousDir);
  assert.equal(readFileSync(join(base, 'pm2-release'), 'utf8').trim(), previousDir);
});
