import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checksForRehearsalBranch, enforcePolicy, expectedChecks, isDevRehearsal } from './law-promotion.mjs';

const sha = 'a'.repeat(40);
const workflowSource = (workflow) => readFileSync(new URL(`../../.github/workflows/${workflow}`, import.meta.url), 'utf8');
const api = 'law-api-ci.yml';
const web = 'law-web-ci.yml';

test('checks follow the Law push filters for API, Web, shared code and docs', () => {
  assert.deepEqual(expectedChecks(['apps/law-api/src/server.ts'], workflowSource), [api]);
  assert.deepEqual(expectedChecks(['apps/law-web/app/page.tsx'], workflowSource), [web]);
  assert.deepEqual(expectedChecks(['packages/contracts/src/index.js'], workflowSource), [api, web]);
  assert.deepEqual(expectedChecks(['docs/governance/migration-plan.md'], workflowSource), []);
  assert.throws(() => expectedChecks(['docs/README.md'], () => 'on: push'), /não foi possível ler/i);
});

test('release rehearsal requires both Law CIs even when the final commit only changes Cloud', () => {
  assert.deepEqual(checksForRehearsalBranch('release/law-develop-20261219', ['apps/cloud/app/Http/Controllers/Api/AuthController.php'], workflowSource), [api, web]);
  assert.throws(() => checksForRehearsalBranch('feature/unsafe', [], workflowSource), /develop ou de release\/law-develop/);
});

test('only the successful DEV workflow can supply evidence for this SHA', () => {
  const artifact = { name: `law-dev-rehearsal-${sha}`, expired: false, workflow_run: { id: 3 } };
  const run = { id: 3, workflow_id: 2, event: 'workflow_dispatch', head_branch: 'develop', status: 'completed', conclusion: 'success' };
  assert.equal(isDevRehearsal(artifact, run, sha, 2), true);
  assert.equal(isDevRehearsal(artifact, { ...run, head_branch: 'release/law-develop-20261219' }, sha, 2), true);
  assert.equal(isDevRehearsal(artifact, run, 'b'.repeat(40), 2), false);
  assert.equal(isDevRehearsal({ ...artifact, expired: true }, run, sha, 2), false);
  assert.equal(isDevRehearsal(artifact, { ...run, head_branch: 'fix/test' }, sha, 2), false);
  assert.equal(isDevRehearsal(artifact, { ...run, head_branch: 'release/law-develop-unsafe' }, sha, 2), false);
  assert.equal(isDevRehearsal(artifact, { ...run, conclusion: 'failure' }, sha, 2), false);
  assert.equal(isDevRehearsal(artifact, { ...run, workflow_id: 5 }, sha, 2), false);
});

test('production rejects an untested SHA, missing applicable CI and refs outside main', () => {
  const allowed = { ref: sha, dispatchRef: 'refs/heads/main', isAncestor: true, checks: [[api, { status: 'completed', conclusion: 'success' }]], rehearsal: true };
  assert.doesNotThrow(() => enforcePolicy(allowed));
  assert.throws(() => enforcePolicy({ ...allowed, rehearsal: false }), /não tem evidência/);
  assert.throws(() => enforcePolicy({ ...allowed, checks: [...allowed.checks, [web, undefined]] }), /law-web-ci/);
  assert.throws(() => enforcePolicy({ ...allowed, checks: [[api, { status: 'completed', conclusion: 'skipped' }]] }), /law-api-ci/);
  assert.throws(() => enforcePolicy({ ...allowed, dispatchRef: 'refs/heads/develop' }), /branch main/);
  assert.throws(() => enforcePolicy({ ...allowed, isAncestor: false }), /integrado em main/);
  assert.throws(() => enforcePolicy({ ...allowed, ref: 'develop' }), /SHA completo/);
});
