import { execFileSync } from 'node:child_process';
import { matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';

const lawCi = ['law-api-ci.yml', 'law-web-ci.yml'];

export function expectedChecks(changed, workflowSource) {
  return lawCi.filter((workflow) => {
    // Os filtros de push são a fonte de verdade. Se mudarem de formato, bloquear a promoção até revisar a leitura.
    const paths = workflowSource(workflow).match(/^  push:\n    branches: \[develop\]\n    paths:\n((?:      - '[^'\n]+'\n)+)(?=\n|\S|$)/m)?.[1];
    if (!paths) throw new Error(`Não foi possível ler os filtros push.paths de ${workflow}.`);
    const includes = [...paths.matchAll(/      - '([^'\n]+)'/g)].map((match) => match[1]);
    if (includes.some((pattern) => pattern.startsWith('!'))) throw new Error(`Filtro de exclusão ainda não suportado em ${workflow}.`);
    return changed.some((file) => includes.some((pattern) => matchesGlob(file, pattern)));
  });
}

export function enforcePolicy({ ref, dispatchRef, isAncestor, checks, rehearsal }) {
  if (dispatchRef !== 'refs/heads/main') throw new Error('Acione o workflow de produção pela branch main.');
  if (!/^(?:[0-9a-f]{40}|law-v\d+\.\d+\.\d+)$/.test(ref) || !isAncestor) {
    throw new Error('Use um SHA completo ou uma tag law-vX.Y.Z que aponte para um commit integrado em main.');
  }
  if (!rehearsal) throw new Error('Este SHA não tem evidência válida de deploy no Law DEV.');
  for (const [workflow, run] of checks) {
    if (run?.status !== 'completed' || run.conclusion !== 'success') {
      throw new Error(`Falta CI aprovado de ${workflow} no SHA da release.`);
    }
  }
}

export function isDevRehearsal(artifact, run, sha, workflowId) {
  return !artifact.expired && artifact.name === `law-dev-rehearsal-${sha}`
    && artifact.workflow_run?.id === run.id && run.workflow_id === workflowId
    && ['push', 'workflow_dispatch'].includes(run.event) && run.head_branch === 'develop'
    && run.status === 'completed' && run.conclusion === 'success';
}

export function automaticCandidate({ pushSha, parents, treeOf, rehearsed }) {
  const integratedTree = treeOf(pushSha);
  const candidates = [pushSha, ...parents].filter((sha) => treeOf(sha) === integratedTree && rehearsed(sha));
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    throw new Error('Push em main sem SHA ensaiado no DEV cuja árvore seja idêntica à integrada. Nada foi publicado.');
  }
  throw new Error('Mais de um SHA ensaiado corresponde à árvore integrada em main. Promoção automática ambígua; nada foi publicado.');
}

function main() {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: dispatchRef,
    GITHUB_SHA: workflowSha,
    GITHUB_EVENT_NAME: eventName,
    RELEASE_REF: requestedRef,
  } = process.env;
  if (dispatchRef !== 'refs/heads/main') throw new Error('Acione o workflow de produção pela branch main.');
  if (eventName !== 'push' && eventName !== 'workflow_dispatch') {
    throw new Error('A promoção do Law só aceita push em main ou workflow_dispatch.');
  }
  if (eventName === 'workflow_dispatch' && !/^(?:[0-9a-f]{40}|law-v\d+\.\d+\.\d+)$/.test(requestedRef ?? '')) {
    throw new Error('Informe SHA completo ou tag law-vX.Y.Z para publicação manual.');
  }

  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
  const get = (path) => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/${path}`], { encoding: 'utf8' }));
  const devWorkflow = get('workflows/law-dev-deploy.yml').id;
  const rehearsed = (sha) => {
    const { artifacts } = get(`artifacts?name=law-dev-rehearsal-${sha}&per_page=100`);
    const named = artifacts?.filter((artifact) => !artifact.expired && artifact.name === `law-dev-rehearsal-${sha}`) ?? [];
    return named.some((artifact) => {
      if (!artifact.workflow_run?.id) return false;
      const run = get(`runs/${artifact.workflow_run.id}`);
      return isDevRehearsal(artifact, run, sha, devWorkflow);
    });
  };

  let sha;
  if (eventName === 'push') {
    const parents = git('rev-list', '--parents', '-n', '1', workflowSha).split(' ').slice(1);
    sha = automaticCandidate({
      pushSha: workflowSha,
      parents,
      treeOf: (candidate) => git('rev-parse', `${candidate}^{tree}`),
      rehearsed,
    });
  } else {
    sha = git('rev-parse', '--verify', '--end-of-options', `${requestedRef}^{commit}`);
  }

  const isAncestor = git('merge-base', sha, workflowSha) === sha;
  const changed = git('diff', '--no-renames', '--name-only', '-z', `${sha}^1`, sha).split('\0').filter(Boolean);
  const checks = expectedChecks(changed, (workflow) => git('show', `${sha}:.github/workflows/${workflow}`) + '\n')
    .map((workflow) => [workflow, get(`workflows/${workflow}/runs?head_sha=${sha}&branch=develop&event=push&per_page=1`).workflow_runs[0]]);

  if (eventName === 'workflow_dispatch') {
    enforcePolicy({ ref: requestedRef, dispatchRef, isAncestor, checks, rehearsal: rehearsed(sha) });
  } else {
    enforcePolicy({ ref: sha, dispatchRef, isAncestor, checks, rehearsal: true });
  }
  console.log(`${sha} tem ensaio válido no Law DEV e os CIs aplicáveis: ${checks.map(([workflow]) => workflow).join(', ') || 'nenhum caminho de CI alterado'}.`);
  return sha;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { appendFileSync } = await import('node:fs');
  try {
    appendFileSync(process.env.GITHUB_OUTPUT, `sha=${main()}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
