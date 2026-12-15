import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('rolls back to the previous Law release when the new release fails readiness', (context) => {
  // Exercise the exact remote activation script with local substitutes for MySQL, PM2 and readiness.
  const workflow = readFileSync(new URL('../../.github/workflows/law-deploy.yml', import.meta.url), 'utf8');
  const activate = workflow.match(/<<'ACTIVATE_RELEASE'\n([\s\S]*?)^          ACTIVATE_RELEASE$/m)?.[1]
    .split('\n').map((line) => line.replace(/^ {10}/, '')).join('\n');
  assert.ok(activate);

  const base = mkdtempSync(join(tmpdir(), 'fokus-law-release-'));
  context.after(() => rmSync(base, { recursive: true, force: true }));
  const previous = 'a'.repeat(40);
  const candidate = 'b'.repeat(40);
  const candidateDir = join(base, 'releases', candidate);
  const previousDir = join(base, 'releases', previous);
  for (const dir of [candidateDir, previousDir]) mkdirSync(join(dir, 'api'), { recursive: true });
  const shared = join(base, 'shared');
  mkdirSync(shared);
  for (const file of ['api.env', 'web.env', 'migrate.env']) writeFileSync(join(shared, file), '');
  for (const dir of [candidateDir, previousDir]) {
    writeFileSync(join(dir, 'api', 'migrate.mjs'), 'if (process.argv[2] !== "--list") process.exit(1);\n');
  }
  symlinkSync(previousDir, join(base, 'current'));

  const bin = join(base, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o700 });
  writeFileSync(join(bin, 'curl'), `#!/usr/bin/env bash
[[ "$(readlink "$FAKE_LAW_BASE/current")" == "$FAKE_LAW_PREVIOUS" ]]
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

  const run = (sha, mode) => spawnSync('bash', ['-s', '--', base, sha, mode, 'false'], {
    input: activate,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LAW_BASE: base, FAKE_LAW_PREVIOUS: previousDir },
  });
  const failure = run(candidate, 'deploy');
  assert.equal(failure.status, 1, failure.stderr);
  assert.match(failure.stderr, new RegExp(`rollback_to=${previous}`));
  assert.equal(readlinkSync(join(base, 'current')), candidateDir);

  const rollback = run(previous, 'rollback');
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.match(rollback.stdout, new RegExp(`Release ${previous} ativa \\(rollback\\)`));
  assert.equal(readlinkSync(join(base, 'current')), previousDir);
  assert.equal(readFileSync(join(base, 'pm2-release'), 'utf8').trim(), previousDir);
});
