import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { E2E_BUILD_ENV } from './e2e-env.mjs';
import { missingBuildSettings } from './e2e-guard.mjs';

const dirs = [];
function fakeBuild({ client = '', routes = '{}' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-guard-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'static', 'chunks'), { recursive: true });
  writeFileSync(join(dir, 'BUILD_ID'), 'x');
  writeFileSync(join(dir, 'static', 'chunks', 'app.js'), client);
  writeFileSync(join(dir, 'routes-manifest.json'), routes);
  return dir;
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('e2e build guard', () => {
  it('reports a missing build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-guard-'));
    dirs.push(dir);
    assert.match(missingBuildSettings(dir)[0], /ainda não foi construído/);
  });

  it('lists every setting that the build lacks', () => {
    assert.deepEqual(missingBuildSettings(fakeBuild()), [
      `NEXT_PUBLIC_LAW_API_BASE_URL=${E2E_BUILD_ENV.NEXT_PUBLIC_LAW_API_BASE_URL}`,
      `NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN=${E2E_BUILD_ENV.NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN}`,
      `LAW_WEB_FRAME_ANCESTORS=${E2E_BUILD_ENV.LAW_WEB_FRAME_ANCESTORS}`,
    ]);
  });

  it('accepts a build made with the e2e settings', () => {
    const client = `"${E2E_BUILD_ENV.NEXT_PUBLIC_LAW_API_BASE_URL}" "${E2E_BUILD_ENV.NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN}"`;
    const routes = JSON.stringify({ headers: [{ value: `frame-ancestors 'self' ${E2E_BUILD_ENV.LAW_WEB_FRAME_ANCESTORS}` }] });
    assert.deepEqual(missingBuildSettings(fakeBuild({ client, routes })), []);
  });
});
