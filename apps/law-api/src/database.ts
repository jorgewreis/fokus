import { createPool, type Pool } from 'mysql2/promise';

export type LawDatabaseConfig = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
};

export function readLawDatabaseConfig(env: NodeJS.ProcessEnv = process.env): LawDatabaseConfig {
  const host = env.LAW_DATABASE_HOST?.trim();
  const database = env.LAW_DATABASE_NAME?.trim();
  const user = env.LAW_DATABASE_USER?.trim();
  const password = env.LAW_DATABASE_PASSWORD;
  const port = Number(env.LAW_DATABASE_PORT ?? 3306);
  if (!host || !database || !user || !password || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Configuração do MySQL do Fokus Law incompleta.');
  }
  return { host, port, database, user, password };
}

export function createLawDatabase(config: LawDatabaseConfig): Pool {
  return createPool({
    ...config,
    charset: 'utf8mb4',
    connectionLimit: 10,
    enableKeepAlive: true,
    waitForConnections: true,
    queueLimit: 0,
    connectTimeout: 5_000,
    timezone: 'Z',
  });
}
