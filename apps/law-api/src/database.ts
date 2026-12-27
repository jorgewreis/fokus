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

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

// O MySQL 8.4 autentica com caching_sha2_password e, sem TLS, exige a chave pública RSA do servidor.
// Buscá-la só é seguro quando o tráfego não sai da máquina; por isso a permissão vale apenas para loopback.
export function allowsPublicKeyRetrieval(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function createLawDatabase(config: LawDatabaseConfig): Pool {
  const pool = createPool({
    ...config,
    allowPublicKeyRetrieval: allowsPublicKeyRetrieval(config.host),
    charset: 'utf8mb4',
    connectionLimit: 10,
    enableKeepAlive: true,
    waitForConnections: true,
    queueLimit: 0,
    connectTimeout: 5_000,
    timezone: 'Z',
  });
  // `timezone` só diz ao driver como ler e escrever datas; o relógio do banco (CURRENT_TIMESTAMP) segue o fuso da sessão.
  // Sem fixá-la, um servidor em -03:00 carimba três horas atrás do que a API lê (REI-940).
  // É o primeiro comando de cada conexão; se falhar, ela é descartada para nunca gravar no fuso errado.
  pool.on('connection', (connection) => {
    const raw = connection as unknown as { query(sql: string, done: (error: Error | null) => void): void; destroy(): void };
    raw.query("SET time_zone = '+00:00'", (error) => { if (error) raw.destroy(); });
  });
  return pool;
}
