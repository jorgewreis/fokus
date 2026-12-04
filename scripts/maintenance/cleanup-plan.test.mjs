import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planCleanup } from './cleanup-plan.mjs';

const branch = (name, extra = {}) => ({ name, sha: `${name}-sha`, inBase: false, behindHeadOf: [], ...extra });
const pull = (name, state, extra = {}) => ({ number: 1, state, headRefName: name, headRefOid: `${name}-sha`, baseRefName: 'develop', isCrossRepository: false, ...extra });
const worktree = (path, name, extra = {}) => ({ path, branch: name, main: false, locked: false, changes: 0, ignored: [], ...extra });
const base = { pulls: [], locals: [], remotes: [], worktrees: [], docker: null, now: new Date('2026-12-05T04:00:00Z'), currentDirectory: '/elsewhere' };
const targets = (plan, kind) => plan.actions.filter((action) => action.kind === kind).map((action) => action.target);

describe('branches', () => {
  it('with a reused name, trusts only the pull request merged into a base', () => {
    const pulls = [pull('reused', 'MERGED', { number: 1, headRefOid: 'first', baseRefName: 'main' }),
      pull('reused', 'MERGED', { number: 2, headRefOid: 'second', baseRefName: 'feat/other' })];
    assert.deepEqual(targets(planCleanup({ ...base, pulls, remotes: [branch('reused', { behindHeadOf: [2] })] }), 'remote-branch'), []);
    assert.deepEqual(targets(planCleanup({ ...base, pulls, remotes: [branch('reused', { behindHeadOf: [1] })] }), 'remote-branch'), ['reused']);
  });

  it('removes only what is already integrated', () => {
    const plan = planCleanup({ ...base,
      pulls: [pull('done', 'MERGED'), pull('open', 'OPEN'), pull('moved', 'MERGED', { headRefOid: 'older' }),
        pull('stacked', 'MERGED', { baseRefName: 'feat/other' }), pull('fork', 'MERGED', { isCrossRepository: true })],
      remotes: [branch('main', { inBase: true }), branch('develop', { inBase: true }), branch('done'), branch('open', { inBase: true }),
        branch('moved'), branch('stacked'), branch('fork'), branch('contained', { inBase: true }), branch('lonely')],
    });
    assert.deepEqual(targets(plan, 'remote-branch'), ['done', 'contained']);
    assert.deepEqual(plan.attention.map((item) => item.target), ['moved', 'stacked', 'fork', 'lonely']);
  });

  it('never removes a worktree with work, with precious files, in use or of the main checkout', () => {
    const names = ['main-copy', 'dirty', 'secrets', 'current', 'locked', 'clean'];
    const plan = planCleanup({ ...base, currentDirectory: '/w/current/apps',
      pulls: names.map((name) => pull(name, 'MERGED')), locals: names.map((name) => branch(name)),
      worktrees: [worktree('/w/main-copy', 'main-copy', { main: true }), worktree('/w/dirty', 'dirty', { changes: 2 }),
        worktree('/w/secrets', 'secrets', { ignored: ['node_modules/', '.env'] }), worktree('/w/current', 'current'),
        worktree('/w/locked', 'locked', { locked: true }), worktree('/w/clean', 'clean', { ignored: ['apps/law-web/.next/'] })],
    });
    assert.deepEqual(targets(plan, 'worktree'), ['/w/clean']);
    assert.deepEqual(targets(plan, 'local-branch'), ['clean']);
    assert.ok(plan.attention.some((item) => item.target === '/w/dirty'));
    assert.ok(plan.attention.some((item) => item.target === '/w/secrets'));
  });
});

describe('docker', () => {
  const old = '2026-12-04T10:00:00Z';
  const container = (id, project, extra = {}) => ({ id, name: id, project, state: 'exited', createdAt: old, networks: [`${project}_default`], volumes: [`${project}_data`], ...extra });

  it('removes leftovers of tests, keeps what runs, what is recent, what holds data and what is not ours', () => {
    const containers = [container('left', 'fokus-law-test-a'), container('running', 'fokus-law-test-b', { state: 'running' }),
      container('recent', 'fokus-law-test-c', { createdAt: '2026-12-05T03:00:00Z' }), container('dev', 'fokus-law-synthetic'),
      container('photos', 'immich', { state: 'running' })];
    const names = ['fokus-law-test-a_default', 'fokus-law-test-b_default', 'fokus-law-test-c_default', 'fokus-law-synthetic_default', 'fokus-rei60-upgrade-1-internal', 'immich-tunnel'];
    const plan = planCleanup({ ...base, docker: { containers,
      networks: names.map((name) => ({ name, createdAt: old })),
      volumes: ['fokus-law-test-a_data', 'fokus-law-rei197_db', 'seafile_data', 'abc123'].map((name) => ({ name, createdAt: old })) } });
    assert.deepEqual(targets(plan, 'container'), ['left']);
    assert.deepEqual(targets(plan, 'network'), ['fokus-law-test-a_default', 'fokus-rei60-upgrade-1-internal']);
    assert.deepEqual(targets(plan, 'volume'), ['fokus-law-test-a_data']);
    assert.deepEqual(plan.attention.map((item) => item.target), ['dev', 'fokus-law-rei197_db']);
  });
});
