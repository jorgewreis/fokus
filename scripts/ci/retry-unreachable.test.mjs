import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { decide, follow, githubApi, MAX_ATTEMPTS, WATCHED } from './retry-unreachable.mjs';

const LAW = 'Fokus Law — deploy PRODUÇÃO';
const TIMEOUT = 'ssh: connect to host 203.0.113.9 port 22: Connection timed out';
const run = (changes = {}) => ({ id: 7, name: LAW, conclusion: 'failure', status: 'completed', run_attempt: 1, head_sha: 'aaa', head_branch: 'main', ...changes });
const job = (changes = {}) => ({ name: 'deploy / publish', steps: ['Conferir acesso SSH'], log: TIMEOUT, ...changes });

test('retoma só quando a máquina não alcançou o servidor, antes de qualquer mudança', () => {
  assert.equal(decide({ run: run(), failed: [job()], branchHead: 'aaa' }).retry, true);
  assert.equal(decide({ run: run(), failed: [job({ steps: ['Migrar, ativar e conferir'] })], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run(), failed: [job(), job({ name: 'outro', steps: ['Testes'] })], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run(), failed: [job({ steps: [] })], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run(), failed: [job({ log: 'Permission denied (publickey).' })], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run({ conclusion: 'cancelled' }), failed: [], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run({ name: 'Security' }), failed: [job()], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run({ event: 'pull_request' }), failed: [job()], branchHead: 'aaa' }).retry, false);
  assert.equal(decide({ run: run({ head_repository: { full_name: 'x/fokus' }, repository: { full_name: 'o/fokus' } }), failed: [job()], branchHead: 'aaa' }).retry, false);
});

test('no Cloud, o relatório final que falha junto não impede a retomada, e sozinho não a provoca', () => {
  const cloud = run({ name: 'Cloud · Deploy Fokus Cloud Laravel' });
  const verdict = (...steps) => decide({ run: cloud, failed: [job({ steps })], branchHead: 'aaa' }).retry;
  assert.equal(verdict('Configure SSH', 'Report each publication phase'), true);
  assert.equal(verdict('Report each publication phase'), false);
  assert.equal(verdict('Switch the current symlink atomically', 'Report each publication phase'), false);
});

test('não publica versão antiga por cima da nova, mas repete a leitura e a cópia', () => {
  assert.equal(decide({ run: run(), failed: [job()], branchHead: 'bbb' }).retry, false);
  const backup = 'Cloud · Encrypted production backup and isolated restore';
  assert.equal(decide({ run: run({ name: backup }), failed: [job({ steps: WATCHED[backup].steps })], branchHead: 'bbb' }).retry, true);
});

test('troca de máquina até alcançar o servidor, e desiste no limite', async () => {
  const scenario = async (outcomes) => {
    let current = run(); const reruns = [];
    const api = {
      run: async () => current, branchHead: async () => 'aaa', failedJobs: async () => [job()],
      rerunFailed: async () => { reruns.push(current.run_attempt); current = run({ run_attempt: current.run_attempt + 1, conclusion: outcomes[reruns.length - 1] ?? 'failure' }); },
    };
    return { verdict: await follow({ runId: '7', api, sleep: async () => {}, log: () => {} }), reruns };
  };
  const recovered = await scenario(['failure', 'success']);
  assert.deepEqual(recovered.reruns, [1, 2]);
  assert.notEqual(recovered.verdict.exhausted, true);
  const lost = await scenario([]);
  assert.equal(lost.reruns.length, MAX_ATTEMPTS - 1);
  assert.equal(lost.verdict.exhausted, true);
});

test('espera a nova tentativa terminar antes de decidir de novo', async () => {
  const states = [run(), run(), run({ run_attempt: 2, status: 'in_progress', conclusion: null }), run({ run_attempt: 2, conclusion: 'success' })];
  let reruns = 0;
  const api = { run: async () => states.shift(), branchHead: async () => 'aaa', failedJobs: async () => [job()], rerunFailed: async () => { reruns += 1; } };
  await follow({ runId: '7', api, sleep: async () => {}, log: () => {} });
  assert.equal(reruns, 1);
  assert.equal(states.length, 0);
});

test('lê só os trabalhos que falharam na tentativa atual', async () => {
  const asked = [];
  const fetcher = async (url) => {
    asked.push(url);
    if (url.endsWith('/logs')) return new Response(TIMEOUT);
    return Response.json({ jobs: [{ id: 1, name: 'build', conclusion: 'success', steps: [] }, { id: 2, name: 'publish', conclusion: 'failure', steps: [{ name: 'Preparar SSH', conclusion: 'success' }, { name: 'Conferir acesso SSH', conclusion: 'failure' }] }] });
  };
  const failed = await githubApi({ repo: 'o/r', token: 't', fetcher }).failedJobs(run({ run_attempt: 3 }));
  assert.deepEqual(failed, [{ name: 'publish', steps: ['Conferir acesso SSH'], log: TIMEOUT }]);
  assert.match(asked[0], /runs\/7\/attempts\/3\/jobs/);
  assert.equal(asked.length, 2);
});

test('trabalho recusado pelo environment, sem etapa nem registro, não é retomado nem derruba a conferência', async () => {
  const fetcher = async (url) => (url.endsWith('/logs') ? new Response('', { status: 404 }) : Response.json({ jobs: [{ id: 1, name: 'chave', conclusion: 'failure', steps: [] }] }));
  const failed = await githubApi({ repo: 'o/r', token: 't', fetcher }).failedJobs(run());
  assert.deepEqual(failed, [{ name: 'chave', steps: [], log: '' }]);
  assert.equal(decide({ run: run(), failed, branchHead: 'aaa' }).retry, false);
});

test('os fluxos e as etapas acompanhados existem, e o gatilho lista os mesmos fluxos', () => {
  const folder = new URL('../../.github/workflows/', import.meta.url);
  const sources = readdirSync(folder).filter((file) => file.endsWith('.yml')).map((file) => readFileSync(new URL(file, folder), 'utf8'));
  const nameOf = (source) => source.match(/^name: (.+)$/m)?.[1].replace(/^(['"])(.*)\1$/, '$2');
  for (const [name, { steps, follows = [] }] of Object.entries(WATCHED)) {
    const own = sources.find((source) => nameOf(source) === name);
    assert.ok(own, `não há fluxo chamado ${name}`);
    const text = own.includes('uses: ./.github/workflows/law-deploy.yml') ? readFileSync(new URL('law-deploy.yml', folder), 'utf8') : own;
    for (const step of [...steps, ...follows]) assert.ok(text.includes(`- name: ${step}\n`), `${name} não tem a etapa ${step}`);
  }
  const trigger = readFileSync(new URL('retomar-servidor.yml', folder), 'utf8').match(/^    workflows:\n((?:      - .+\n)+)/m)[1];
  assert.deepEqual([...trigger.matchAll(/- '(.+)'/g)].map((match) => match[1]).sort(), Object.keys(WATCHED).sort());
});
