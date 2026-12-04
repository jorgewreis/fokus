#!/usr/bin/env node
// Daily cleanup of this repository: integrated branches (local and GitHub), integrated worktrees and
// disposable Docker resources. Without --apply it only reports. It never discards uncommitted work.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { planCleanup } from './cleanup-plan.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const repoFlag = args.indexOf('--repo');
const repo = resolve(repoFlag >= 0 ? args[repoFlag + 1] : process.cwd());

function run(command, parameters, cwd = repo) {
  return execFileSync(command, parameters, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
}
const git = (...parameters) => run('git', parameters);
const lines = (text) => text.split(/\r?\n/).filter(Boolean);
const succeeds = (action) => { try { action(); return true; } catch { return false; } };

function readWorktrees() {
  const found = [];
  for (const block of git('worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).filter(Boolean)) {
    const fields = Object.fromEntries(lines(block).map((line) => [line.split(' ')[0], line.slice(line.indexOf(' ') + 1)]));
    const path = fields.worktree;
    const entry = { path, branch: fields.branch?.replace('refs/heads/', '') ?? null, main: found.length === 0,
      locked: 'locked' in fields, changes: null, ignored: [] };
    try {
      const status = lines(run('git', ['status', '--porcelain', '--ignored'], path));
      entry.changes = status.filter((line) => !line.startsWith('!!')).length;
      entry.ignored = status.filter((line) => line.startsWith('!!')).map((line) => line.slice(3));
    } catch { /* an unreadable worktree stays untouched */ }
    found.push(entry);
  }
  return found;
}

function readRefs(prefix) {
  return lines(git('for-each-ref', '--format=%(refname)%09%(objectname)', prefix)).map((line) => {
    const [ref, sha] = line.split('\t');
    return { name: ref.slice(prefix.length), sha };
  });
}

function readGitState() {
  git('fetch', '--prune', 'origin');
  const pulls = JSON.parse(run('gh', ['pr', 'list', '--state', 'all', '--limit', '1000',
    '--json', 'number,state,headRefName,headRefOid,baseRefName,isCrossRepository']));
  const locals = readRefs('refs/heads/');
  const remotes = readRefs('refs/remotes/origin/').filter((ref) => ref.name !== 'HEAD');
  const bases = ['origin/develop', 'origin/main'];
  const contains = (ancestor, descendant) => succeeds(() => git('merge-base', '--is-ancestor', ancestor, descendant));
  const describe = (branch) => ({
    ...branch,
    inBase: bases.some((base) => contains(branch.sha, base)),
    // A branch left behind the head that was merged holds nothing of its own either. Kept per pull request:
    // with a reused name, only the one merged into a base may justify the removal.
    behindHeadOf: pulls.filter((pull) => pull.state === 'MERGED' && pull.headRefName === branch.name && contains(branch.sha, pull.headRefOid))
      .map((pull) => pull.number),
  });
  return { pulls, locals: locals.map(describe), remotes: remotes.map(describe), worktrees: readWorktrees() };
}

function readDockerState() {
  const docker = (...parameters) => lines(run('docker', parameters)).map((line) => JSON.parse(line));
  try {
    const format = '{{json .}}';
    const containers = docker('ps', '-a', '--format', format).map((item) => {
      const [detail] = JSON.parse(run('docker', ['inspect', item.ID]));
      return { id: item.ID, name: item.Names, state: item.State, createdAt: detail.Created,
        project: detail.Config.Labels?.['com.docker.compose.project'] ?? null,
        networks: Object.keys(detail.NetworkSettings.Networks ?? {}),
        volumes: detail.Mounts.filter((mount) => mount.Type === 'volume').map((mount) => mount.Name) };
    });
    const networks = docker('network', 'ls', '--format', format).map((item) => {
      const [detail] = JSON.parse(run('docker', ['network', 'inspect', item.ID]));
      return { name: item.Name, createdAt: detail.Created };
    });
    const volumes = docker('volume', 'ls', '--format', format).map((item) => {
      const [detail] = JSON.parse(run('docker', ['volume', 'inspect', item.Name]));
      return { name: item.Name, createdAt: detail.CreatedAt };
    });
    return { containers, networks, volumes };
  } catch (error) {
    console.log(`Docker indisponível, seção ignorada: ${String(error.message).split('\n')[0]}`);
    return null;
  }
}

function perform(action) {
  switch (action.kind) {
    case 'worktree': return git('worktree', 'remove', action.target);
    case 'local-branch':
      // Read again: a worktree whose removal failed must not lose the branch under its checkout.
      if (readWorktrees().some((worktree) => worktree.branch === action.target)) throw new Error('a branch continua em um worktree');
      return git('update-ref', '-d', `refs/heads/${action.target}`, action.sha);
    // The lease refuses the deletion if somebody pushed to the branch after it was read.
    case 'remote-branch': return git('push', `--force-with-lease=refs/heads/${action.target}:${action.sha}`, 'origin', `:refs/heads/${action.target}`);
    case 'container': return run('docker', ['rm', action.target]);
    case 'network': return run('docker', ['network', 'rm', action.target]);
    case 'volume': return run('docker', ['volume', 'rm', action.target]);
    default: throw new Error(`Ação desconhecida: ${action.kind}`);
  }
}

export function main() {
  const state = { ...readGitState(), docker: readDockerState(), now: new Date(), currentDirectory: process.cwd() };
  const { actions, attention } = planCleanup(state);
  console.log(`Limpeza de ${repo} em ${state.now.toISOString()} (${apply ? 'aplicando' : 'simulação, nada é removido'})`);
  console.log(`\n${apply ? 'Removendo' : 'Seria removido'}: ${actions.length}`);
  let failures = 0;
  for (const action of actions) {
    console.log(`  [${action.kind}] ${action.target} — ${action.reason}`);
    if (!apply) continue;
    try { perform(action); } catch (error) {
      failures += 1;
      console.log(`    falhou: ${String(error.stderr || error.message).trim().split('\n')[0]}`);
    }
  }
  if (apply) git('worktree', 'prune');
  console.log(`\nPede decisão de uma pessoa: ${attention.length}`);
  for (const item of attention) console.log(`  [${item.kind}] ${item.target} — ${item.reason}`);
  if (failures) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
