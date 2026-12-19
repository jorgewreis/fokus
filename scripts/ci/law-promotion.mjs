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

export function checksForRehearsalBranch(branch, changed, workflowSource) {
  if (branch === 'develop') return expectedChecks(changed, workflowSource);
  if (/^release\/law-develop-\d{8}$/.test(branch)) return lawCi;
  throw new Error('O ensaio precisa vir de develop ou de release/law-develop-YYYYMMDD.');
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
  const validBranch = run.head_branch === 'develop' || /^release\/law-develop-\d{8}$/.test(run.head_branch ?? '');
  return !artifact.expired && artifact.name === `law-dev-rehearsal-${sha}`
    && artifact.workflow_run?.id === run.id && run.workflow_id === workflowId
    && run.event === 'workflow_dispatch' && validBranch
    && run.status === 'completed' && run.conclusion === 'success';
}

function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_REF: dispatchRef, GITHUB_SHA: workflowSha, RELEASE_REF: ref } = process.env;
  if (dispatchRef !== 'refs/heads/main' || !/^(?:[0-9a-f]{40}|law-v\d+\.\d+\.\d+)$/.test(ref ?? '')) {
    throw new Error('Acione o workflow pela main com um SHA completo ou uma tag law-vX.Y.Z.');
  }
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
  const get = (path) => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/${path}`], { encoding: 'utf8' }));
  const sha = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
  const isAncestor = git('merge-base', sha, workflowSha) === sha;
  if (!isAncestor) throw new Error('O commit candidato precisa estar integrado na main que iniciou o deploy.');

  const devWorkflow = get('workflows/law-dev-deploy.yml').id;
  const { artifacts } = get(`artifacts?name=law-dev-rehearsal-${sha}&per_page=100`);
  let rehearsalRun = null;
  const rehearsal = artifacts.some((artifact) => {
    if (artifact.expired || artifact.name !== `law-dev-rehearsal-${sha}` || !artifact.workflow_run?.id) return false;
    const run = get(`runs/${artifact.workflow_run.id}`);
    if (!isDevRehearsal(artifact, run, sha, devWorkflow)) return false;
    rehearsalRun = run;
    return true;
  });

  const branch = rehearsalRun?.head_branch;
  const changed = git('diff', '--no-renames', '--name-only', '-z', `${sha}^1`, sha).split('\0').filter(Boolean);
  const requiredChecks = checksForRehearsalBranch(branch, changed, (workflow) => git('show', `${sha}:.github/workflows/${workflow}`) + '\n');
  const event = branch === 'develop' ? 'push' : 'pull_request';
  const query = new URLSearchParams({ head_sha: sha, branch, event, per_page: '1' });
  const checks = requiredChecks.map((workflow) => [workflow, get(`workflows/${workflow}/runs?${query}`).workflow_runs[0]]);

  enforcePolicy({ ref, dispatchRef, isAncestor, checks, rehearsal });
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
