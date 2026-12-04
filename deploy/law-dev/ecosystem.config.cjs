// PM2 do módulo Fokus no VPS da Vara (CloudPanel). Os segredos ficam em
// ../../shared/*.env, fora do artefato e do repositório.
const path = require('node:path');

const release = __dirname;
const shared = path.resolve(release, '..', '..', 'shared');

module.exports = {
  apps: [
    {
      name: 'fokus-law-api',
      cwd: path.join(release, 'api'),
      script: 'server.mjs',
      node_args: `--env-file=${path.join(shared, 'api.env')}`,
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '400M',
      env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3401' },
    },
    {
      name: 'fokus-law-web',
      cwd: path.join(release, 'web', 'apps', 'law-web'),
      script: 'server.js',
      node_args: `--env-file=${path.join(shared, 'web.env')}`,
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '500M',
      env: { NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: '3400' },
    },
  ],
};
