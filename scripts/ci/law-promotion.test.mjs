import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { automaticCandidate, enforcePolicy, expectedChecks, isDevRehearsal } from './law-promotion.mjs';

const sha = 'a'.repeat(40);
const workflowSource = (workflow) => readFileSync(new URL(`../../.github/workflows/${workflow}`, import.meta.url), 'utf8');
const api = 'law-api-ci.yml';
const web = 'law-web-ci.yml';

test('the DEV caller passes type-safe defaults to the reusable workflow on push', () => {
  const caller = workflowSource('law-dev-deploy.yml');
  assert.match(caller, /rollback_to: \$\{\{ inputs\.rollback_to \|\| '' \}\}/);
  assert.match(caller, /apply_migrations: \$\{\{ github\.event_name == 'push' \|\| inputs\.apply_migrations \}\}/);
});

test('production builds the validated source without keys, and the tunnel is opt-in', () => {
  const deploy = workflowSource('law-deploy.yml');
  const [build, publish] = deploy.split('\n  publish:\n');
  assert.doesNotMatch(build.split('\njobs:\n')[1], /secrets\./, 'npm da release nunca roda com segredos');
  assert.doesNotMatch(publish, /npm (ci|run)/);
  assert.doesNotMatch(deploy, /^\s+ref: \$\{\{ inputs\./m);
  for (const step of publish.split('\n      - ').filter((part) => /WG_CLIENT_PRIVATE_KEY: |wireguard_ci\.py\n/.test(part))) assert.match(step, /if: .*env\.VIA_WIREGUARD == 'true'/);
  const caller = workflowSource('law-prod-deploy.yml');
  assert.match(caller, /git archive --format=tar\.gz/);
  assert.match(caller, /release_sha: \$\{\{ inputs\.rollback_to == '' && needs\.confirmar\.outputs\.sha/);
});

test('each environment queues the whole flow, so an older build never lands over a newer one', () => {
  for (const [caller, group] of [['law-dev-deploy.yml', 'law-dev-fluxo'], ['law-prod-deploy.yml', 'law-prod-fluxo']]) {
    assert.match(workflowSource(caller), new RegExp(`^concurrency:\\n  group: ${group}\\n  cancel-in-progress: false$`, 'm'));
  }
  assert.match(workflowSource('law-deploy.yml'), /^      group: law-deploy-\$\{\{ inputs\.environment \}\}$/m);
});

test('checks follow the Law push filters for API, Web, shared code and docs', () => {
  assert.deepEqual(expectedChecks(['apps/law-api/src/server.ts'], workflowSource), [api]);
  assert.deepEqual(expectedChecks(['apps/law-web/app/page.tsx'], workflowSource), [web]);
  assert.deepEqual(expectedChecks(['packages/contracts/src/index.js'], workflowSource), [api, web]);
  assert.deepEqual(expectedChecks(['docs/governance/migration-plan.md'], workflowSource), []);
  assert.throws(() => expectedChecks(['docs/README.md'], () => 'on: push'), /não foi possível ler/i);
});

test('only the successful DEV workflow can supply evidence for this SHA', () => {
  const artifact = { name: `law-dev-rehearsal-${sha}`, expired: false, workflow_run: { id: 3 } };
  const run = { id: 3, workflow_id: 2, event: 'workflow_dispatch', head_branch: 'develop', status: 'completed', conclusion: 'success' };
  assert.equal(isDevRehearsal(artifact, run, sha, 2), true);
  assert.equal(isDevRehearsal(artifact, { ...run, event: 'push' }, sha, 2), true);
  assert.equal(isDevRehearsal(artifact, run, 'b'.repeat(40), 2), false);
  assert.equal(isDevRehearsal({ ...artifact, expired: true }, run, sha, 2), false);
  assert.equal(isDevRehearsal(artifact, { ...run, head_branch: 'fix/test' }, sha, 2), false);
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


test('automatic promotion selects only an identical, rehearsed tree', () => {
  const tree = new Map([['main', 'merge-tree'], ['candidate', 'merge-tree'], ['base', 'base-tree'], ['same-tree-parent', 'merge-tree']]);
  assert.equal(automaticCandidate({
    pushSha: 'main', parents: ['base', 'candidate'], treeOf: (sha) => tree.get(sha),
    rehearsed: (sha) => sha === 'candidate',
  }), 'candidate');
  assert.throws(() => automaticCandidate({
    pushSha: 'main', parents: ['base', 'candidate'], treeOf: (sha) => tree.get(sha), rehearsed: () => false,
  }), /sem SHA ensaiado/);
  assert.throws(() => automaticCandidate({
    pushSha: 'main', parents: ['same-tree-parent', 'candidate'], treeOf: (sha) => tree.get(sha), rehearsed: () => true,
  }), /ambígua/);
});
