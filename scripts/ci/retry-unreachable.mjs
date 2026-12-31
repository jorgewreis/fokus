import { pathToFileURL } from 'node:url';

/**
 * Retoma em outra máquina o trabalho que parou porque a máquina do GitHub não alcançou o servidor.
 *
 * Medido em 29/12/2026, com 100 máquinas: as da Microsoft (76) alcançaram todas as portas; das da Amazon (24), 9 não
 * alcançaram nenhuma, nem a 443. Os pacotes somem na rede da operadora, antes do servidor, e a mesma máquina não se
 * recupera. Repetir na mesma máquina não resolve; numa nova execução, o GitHub sorteia outra.
 */

/** Fluxos acompanhados e as etapas que só conectam ou leem: se a falha foi nelas, nada mudou no servidor. */
export const WATCHED = {
  'Fokus Law — deploy PRODUÇÃO': { steps: ['Conferir acesso SSH'], publishes: true },
  'Fokus Law — deploy DEV (módulo no site da Vara)': { steps: ['Conferir acesso SSH'], publishes: true },
  // O relatório das fases roda sempre e falha junto com qualquer etapa anterior.
  'Cloud · Deploy Fokus Cloud Laravel': { steps: ['Configure SSH'], follows: ['Report each publication phase'], publishes: true },
  'Fokus Cloud — deploy DEV': { steps: ['Configure SSH'], publishes: true },
  'Cloud · Encrypted production backup and isolated restore': { steps: ['Create encrypted database and private-storage backups'], publishes: false },
  'Cloud · Read-only production server diagnostics': { steps: ['Configure SSH'], publishes: false },
  'Fokus Law — diagnóstico de produção (só leitura)': { steps: ['Diagnosticar'], publishes: false },
  'Fokus Law — ligar ou desligar os avisos por e-mail': { steps: ['Conferir acesso SSH'], publishes: false },
};
export const MAX_ATTEMPTS = 5;
const UNREACHABLE = /ssh: connect to host \S+ port \S+: (?:Connection timed out|No route to host|Network is unreachable)/;

/** Decide se a execução deve ser retomada. `failed` traz só os trabalhos que falharam na última tentativa. */
export function decide({ run, failed, branchHead }) {
  const rule = WATCHED[run.name];
  if (!rule) return { retry: false, reason: 'fluxo não acompanhado' };
  if (run.event === 'pull_request' || run.head_repository?.full_name !== run.repository?.full_name) return { retry: false, reason: 'execução de PR' };
  if (run.conclusion !== 'failure' || !failed.length) return { retry: false, reason: `terminou como ${run.conclusion}` };
  const allowed = [...rule.steps, ...rule.follows ?? []];
  const elsewhere = failed.find((job) => !job.steps.some((step) => rule.steps.includes(step)) || job.steps.some((step) => !allowed.includes(step)));
  if (elsewhere) return { retry: false, reason: `a falha não foi na conexão (${elsewhere.name})` };
  if (failed.some((job) => !UNREACHABLE.test(job.log))) return { retry: false, reason: 'o servidor respondeu; a falha é outra' };
  // Retomar uma versão antiga publicaria por cima da mais nova.
  if (rule.publishes && run.head_sha !== branchHead) return { retry: false, reason: 'já há versão mais nova na ramificação' };
  if (run.run_attempt >= MAX_ATTEMPTS) return { retry: false, exhausted: true, reason: `${MAX_ATTEMPTS} máquinas não alcançaram o servidor` };
  return { retry: true, reason: 'esta máquina não alcançou o servidor' };
}

export async function follow({ runId, api, sleep, log, pollMs = 20_000, maxPolls = 150 }) {
  let run = await api.run(runId);
  for (;;) {
    const failed = run.conclusion === 'failure' && WATCHED[run.name] ? await api.failedJobs(run) : [];
    const verdict = decide({ run, failed, branchHead: failed.length ? await api.branchHead(run.head_branch) : null });
    log(`${run.name}, tentativa ${run.run_attempt}: ${verdict.reason}.${verdict.retry ? ' Retomando em outra máquina.' : ''}`);
    if (!verdict.retry) return verdict;
    const previous = run.run_attempt;
    await api.rerunFailed(runId);
    let polls = 0;
    do {
      if (polls++ >= maxPolls) { log('A nova tentativa ainda não terminou; o próprio fluxo mostra o resultado.'); return { retry: false, reason: 'espera esgotada' }; }
      await sleep(pollMs);
      run = await api.run(runId);
    } while (run.run_attempt === previous || run.status !== 'completed');
  }
}

export function githubApi({ repo, token, fetcher = fetch }) {
  const call = async (path, init = {}) => {
    const response = await fetcher(`https://api.github.com/repos/${repo}/${path}`, {
      ...init, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status} a ${path}.`);
    return response;
  };
  return {
    run: async (id) => (await call(`actions/runs/${id}`)).json(),
    branchHead: async (branch) => (await (await call(`git/ref/heads/${branch}`)).json()).object.sha,
    rerunFailed: (id) => call(`actions/runs/${id}/rerun-failed-jobs`, { method: 'POST' }),
    failedJobs: async (run) => {
      const { jobs } = await (await call(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`)).json();
      return Promise.all(jobs.filter((job) => job.conclusion === 'failure').map(async (job) => ({
        name: job.name,
        steps: job.steps.filter((step) => step.conclusion === 'failure').map((step) => step.name),
        // Trabalho recusado antes de começar (ramificação fora do environment) não tem etapa nem registro.
        log: job.steps.length ? await (await call(`actions/jobs/${job.id}/logs`)).text() : '',
      })));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token, RUN_ID: runId } = process.env;
  if (!/^\d+$/.test(runId ?? '')) throw new Error('RUN_ID ausente.');
  const verdict = await follow({ runId, api: githubApi({ repo, token }), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }), log: console.log });
  if (verdict.exhausted) {
    console.error('::error::Nenhuma das máquinas alcançou o servidor. Agora a suspeita é o próprio servidor: confira se a VPS está no ar.');
    process.exitCode = 1;
  }
}
