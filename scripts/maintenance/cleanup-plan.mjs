// Decides what the daily cleanup may remove. Pure: it receives the state already read.

const protectedBranches = new Set(['main', 'develop']);
const integrationBases = new Set(['main', 'develop']);

/** Compose projects created by test runners of this repository: everything in them is disposable. */
const testProjects = [/^fokus-law-test-/];
/** Networks hold no data, so the unused ones left by past probes may go too. */
const disposableNetworks = [/^fokus-law-test-/, /^fokus-auth-probe/, /^fokus-law-linux-/, /^fokus-rei60-upgrade-/];
/** Ignored paths that can always be built again. Anything else ignored (an .env, a database) keeps the worktree. */
const rebuildable = [/(^|\/)node_modules\/$/, /(^|\/)\.next\/$/, /(^|\/)dist\/$/, /(^|\/)test-results\/$/,
  /(^|\/)playwright-report\/$/, /(^|\/)coverage\/$/, /\.tsbuildinfo$/, /(^|\/)next-env\.d\.ts$/];

/** A test run may take a while: nothing newer than this is touched. */
const minimumAgeHours = 6;

const matches = (patterns, value) => patterns.some((pattern) => pattern.test(value));
const normalize = (path) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

/** Why a branch holds nothing that is not already in develop or main, or null. */
function integrationReason(branch, pulls) {
  const merged = pulls.find((pull) => pull.state === 'MERGED' && !pull.isCrossRepository
    && pull.headRefName === branch.name && integrationBases.has(pull.baseRefName)
    && (pull.headRefOid === branch.sha || branch.behindHeadOf.includes(pull.number)));
  if (merged) return `PR ${merged.number} mesclado em ${merged.baseRefName}`;
  return branch.inBase ? 'todos os commits já estão em develop ou main' : null;
}

function planBranches({ pulls, locals, remotes, worktrees, currentDirectory }, actions, attention) {
  const openHeads = new Set(pulls.filter((pull) => pull.state === 'OPEN').flatMap((pull) => [pull.headRefName, pull.baseRefName]));
  const kept = new Set();
  const current = normalize(currentDirectory);

  for (const worktree of worktrees) {
    const { branch, path } = worktree;
    if (worktree.changes === null) {
      attention.push({ kind: 'worktree', target: path, reason: 'não foi possível ler o estado' });
    } else if (worktree.changes > 0) {
      attention.push({ kind: 'worktree', target: path, reason: `${worktree.changes} alterações sem commit em ${branch ?? 'HEAD solto'}` });
    }
    const local = locals.find((item) => item.name === branch);
    const reason = local && !protectedBranches.has(local.name) && !openHeads.has(local.name) ? integrationReason(local, pulls) : null;
    const inUse = current === normalize(path) || current.startsWith(`${normalize(path)}/`);
    const precious = worktree.ignored.filter((entry) => !matches(rebuildable, entry));
    if (reason && !worktree.main && !worktree.locked && !inUse && worktree.changes === 0) {
      if (precious.length) {
        attention.push({ kind: 'worktree', target: path, reason: `branch integrada, mas há arquivos ignorados a conferir: ${precious.slice(0, 3).join(', ')}` });
      } else {
        actions.push({ kind: 'worktree', target: path, reason: `limpa e ${reason}` });
        continue;
      }
    }
    if (branch) kept.add(branch);
  }

  for (const [kind, branches] of [['local-branch', locals], ['remote-branch', remotes]]) {
    for (const branch of branches) {
      if (protectedBranches.has(branch.name) || openHeads.has(branch.name)) continue;
      if (kind === 'local-branch' && kept.has(branch.name)) continue;
      const reason = integrationReason(branch, pulls);
      if (reason) actions.push({ kind, target: branch.name, sha: branch.sha, reason });
      else attention.push({ kind, target: branch.name, reason: 'sem PR aberto e com commits fora de develop e main: integrar ou descartar' });
    }
  }
}

function planDocker({ docker, now }, actions, attention) {
  if (!docker) return;
  const old = (createdAt) => now - new Date(createdAt) >= minimumAgeHours * 3_600_000;
  const removed = new Set();
  const busyProjects = new Set(docker.containers.filter((item) => item.state === 'running' || !old(item.createdAt)).map((item) => item.project));

  for (const container of docker.containers) {
    const { project } = container;
    if (!project?.startsWith('fokus-')) continue;
    if (matches(testProjects, project) && !busyProjects.has(project)) {
      removed.add(container.id);
      actions.push({ kind: 'container', target: container.name, reason: `sobra de teste (${container.state})` });
    } else if (!matches(testProjects, project) && container.state !== 'running') {
      attention.push({ kind: 'container', target: container.name, reason: `parado, projeto ${project}: pode guardar dados` });
    }
  }

  const remaining = docker.containers.filter((item) => !removed.has(item.id));
  const used = (kind) => new Set(remaining.flatMap((item) => item[kind]));
  const usedNetworks = used('networks');
  for (const network of docker.networks) {
    if (matches(disposableNetworks, network.name) && !usedNetworks.has(network.name) && old(network.createdAt)) {
      actions.push({ kind: 'network', target: network.name, reason: 'rede de teste sem contêiner' });
    }
  }
  const usedVolumes = used('volumes');
  for (const volume of docker.volumes) {
    if (!volume.name.startsWith('fokus-') || usedVolumes.has(volume.name) || !old(volume.createdAt)) continue;
    if (matches(testProjects, volume.name)) actions.push({ kind: 'volume', target: volume.name, reason: 'dados de uma execução de teste' });
    else attention.push({ kind: 'volume', target: volume.name, reason: 'sem contêiner: pode guardar dados' });
  }
}

/** Actions come in the order they must run: a worktree before its branch, containers before networks. */
export function planCleanup(state) {
  const actions = [];
  const attention = [];
  planBranches(state, actions, attention);
  planDocker(state, actions, attention);
  return { actions, attention };
}
