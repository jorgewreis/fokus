// PM2 do módulo Fokus Law no VPS (CloudPanel). Os segredos ficam em ../../shared/*.env, fora do artefato e do repositório.
//
// Este arquivo é lido a partir da própria release (.../releases/<sha>/ecosystem.config.cjs), e os processos apontam para
// essa pasta, não para o symlink `current`: `pm2 startOrReload <release>/ecosystem.config.cjs` troca cwd e script para a
// release nova, e `wait_ready` só derruba a instância antiga da API quando a nova já atende (REI-688). Ambientes no mesmo
// servidor (DEV, staging, produção) se distinguem por shared/deploy.env: sufixo dos nomes no PM2 e portas.
const fs = require('node:fs');
const path = require('node:path');

const release = __dirname;
const base = path.resolve(release, '..', '..');
const shared = path.join(base, 'shared');

/** KEY=VALUE por linha, sem interpolação. Só as chaves conhecidas abaixo são lidas. */
function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue;
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

const deploy = readEnvFile(path.join(shared, 'deploy.env'));
const suffix = deploy.LAW_PM2_SUFFIX ? `-${deploy.LAW_PM2_SUFFIX}` : '';
const apiPort = deploy.LAW_API_PORT || '3401';
const webPort = deploy.LAW_WEB_PORT || '3400';

module.exports = {
  apps: [
    {
      name: `fokus-law-api${suffix}`,
      cwd: path.join(release, 'api'),
      script: 'server.mjs',
      node_args: `--env-file=${path.join(shared, 'api.env')}`,
      exec_mode: 'fork',
      instances: 1,
      // A API avisa `ready` depois do listen (server.ts); até 20 s para subir, 12 s para encerrar (o servidor força a saída em 10 s).
      wait_ready: true,
      listen_timeout: 20000,
      kill_timeout: 12000,
      max_memory_restart: '400M',
      env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: apiPort },
    },
    {
      name: `fokus-law-web${suffix}`,
      cwd: path.join(release, 'web', 'apps', 'law-web'),
      script: 'server.js',
      node_args: `--env-file=${path.join(shared, 'web.env')}`,
      exec_mode: 'fork',
      instances: 1,
      kill_timeout: 8000,
      max_memory_restart: '500M',
      env: { NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: webPort },
    },
  ],
};
