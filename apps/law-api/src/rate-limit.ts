import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import rateLimit, { type FastifyRateLimitStore, type FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import type { Pool, ResultSetHeader } from 'mysql2/promise';

export type RateLimit = { max: number; windowMs: number };
export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** O que as rotas usam (REI-845): a mesma interface para o contador em memória (testes) e o do MySQL (produção). */
export interface RateLimiter {
  hit(key: string): RateLimitDecision | Promise<RateLimitDecision>;
}

/**
 * Contador de janela fixa, em memória, por chave (endereço ou conta). Vale para um único processo do law-api,
 * como o consumo de tokens de identidade em `InMemoryLawSessionStore`; com mais de uma instância, cada uma conta
 * à parte. O número de chaves tem teto para que uma enxurrada de endereços não esgote a memória.
 */
export class FixedWindowLimiter implements RateLimiter {
  private readonly windows = new Map<string, { count: number; resetsAt: number }>();

  constructor(
    private readonly limit: RateLimit,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000,
  ) {}

  get size(): number {
    return this.windows.size;
  }

  hit(key: string): RateLimitDecision {
    const now = this.now();
    const current = this.windows.get(key);
    if (!current || current.resetsAt <= now) {
      this.makeRoom(now);
      this.windows.set(key, { count: 1, resetsAt: now + this.limit.windowMs });
      return { allowed: true };
    }
    if (current.count >= this.limit.max) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetsAt - now) / 1000)) };
    }
    current.count += 1;
    return { allowed: true };
  }

  private makeRoom(now: number): void {
    if (this.windows.size < this.maxKeys) return;
    for (const [key, window] of this.windows) if (window.resetsAt <= now) this.windows.delete(key);
    // Ainda cheio: descarta as mais antigas (a ordem de inserção do Map é a ordem de chegada).
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }
}

/** A chave guardada é um hash com o escopo: nem o endereço nem a conta ficam em claro na tabela. */
export const rateLimitBucketHash = (scope: string, key: string): string =>
  createHash('sha256').update(`law-rate:v1:${scope}:${key}`).digest('hex');

/**
 * Conta uma requisição na janela fixa atual, no MySQL, e devolve o total da janela. Um único comando atômico: o
 * `LAST_INSERT_ID(hits + 1)` faz o MySQL devolver o novo total no próprio upsert, sem uma leitura à parte que outra
 * instância pudesse intercalar. Na primeira requisição da janela a linha é criada e o total é 1.
 */
export async function countInWindow(pool: Pick<Pool, 'execute'>, scope: string, key: string, windowMs: number, now: number):
Promise<{ current: number; ttl: number }> {
  const start = Math.floor(now / windowMs) * windowMs;
  const end = start + windowMs;
  const [result] = await pool.execute<ResultSetHeader>(`INSERT INTO law_rate_limit_buckets (bucket_key_hash, window_start_ms, hits, expires_at_ms)
    VALUES (?, ?, 1, ?) ON DUPLICATE KEY UPDATE hits = LAST_INSERT_ID(hits + 1)`, [rateLimitBucketHash(scope, key), start, end]);
  const current = Number(result.insertId) > 0 ? Number(result.insertId) : 1;
  return { current, ttl: Math.max(1, end - now) };
}

/**
 * Limitador de janela fixa compartilhado por todas as instâncias do law-api (REI-845, Decisão 9). As janelas começam em
 * múltiplos do tamanho da janela, então duas instâncias contam na mesma linha.
 */
export class MysqlFixedWindowLimiter implements RateLimiter {
  constructor(
    private readonly pool: Pick<Pool, 'execute'>,
    private readonly scope: string,
    private readonly limit: RateLimit,
    private readonly now: () => number = Date.now,
  ) {}

  async hit(key: string): Promise<RateLimitDecision> {
    const { current, ttl } = await countInWindow(this.pool, this.scope, key, this.limit.windowMs, this.now());
    return current <= this.limit.max ? { allowed: true } : { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttl / 1000)) };
  }
}

/** Store do @fastify/rate-limit sobre o MySQL, para o teto global. O construtor do plugin só recebe opções: o pool vem daqui. */
export function mysqlRateLimitStore(pool: Pick<Pool, 'execute'>, scope = 'global', now: () => number = Date.now): FastifyRateLimitStoreCtor {
  return class MysqlRateLimitStore implements FastifyRateLimitStore {
    incr(key: string, callback: (error: Error | null, result?: { current: number; ttl: number }) => void, timeWindow: number): void {
      countInWindow(pool, scope, key, timeWindow, now()).then((result) => callback(null, result), (error: Error) => callback(error));
    }

    child(): FastifyRateLimitStore {
      return this;
    }
  };
}

/** Limpeza periódica das janelas já encerradas. */
export async function pruneRateLimitBuckets(pool: Pick<Pool, 'execute'>, now: number = Date.now()): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>('DELETE FROM law_rate_limit_buckets WHERE expires_at_ms <= ? LIMIT 5000', [now]);
  return result.affectedRows;
}

/** Lê o máximo por janela de uma variável de ambiente. Valor inválido derruba a subida: limite desligado em silêncio é pior. */
export function readRateLimit(value: string | undefined, fallback: RateLimit): RateLimit {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value.trim())) throw new Error(`Limite de tentativas deve ser um inteiro positivo, recebido: ${JSON.stringify(value)}`);
  return { max: Number(value), windowMs: fallback.windowMs };
}

/**
 * Teto global por endereço (REI-688): protege o VPS de 1 vCPU de rajadas e varreduras antes de qualquer rota. Em produção o
 * contador fica no MySQL e vale para todas as instâncias (REI-845); sem `store`, em memória (testes). O login mantém o limite próprio por conta
 * (`DEFAULT_AUTH_RATE_LIMITS`). As rotas de saúde ficam fora: o PM2 e o monitor as consultam sem parar e não podem
 * virar 429. Deve ser registrado antes do gancho de autenticação: o limitador entra como gancho onRequest da aplicação,
 * e ganchos da aplicação rodam na ordem de registro. Com `global: true` o plugin o poria como gancho de cada rota, que
 * roda depois dos ganchos da aplicação: a requisição com sessão inválida consultava o banco, levava 401 e nem era contada,
 * e endereço inexistente (404) ficava fora do limite.
 */
export async function registerGlobalRateLimit(app: FastifyInstance, limit: RateLimit, store?: FastifyRateLimitStoreCtor): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    // Com o MySQL (REI-845) o contador vale para todas as instâncias. Se o banco falhar, a requisição segue: as rotas
    // dependem do mesmo banco e respondem o erro delas, e o teto não pode derrubar sozinho o sistema.
    ...(store ? { store, skipOnError: true } : {}),
    max: limit.max,
    timeWindow: limit.windowMs,
    allowList: (request) => request.url === '/health' || request.url.startsWith('/health/'),
    // O plugin lança o que o builder devolve; o statusCode do erro é o que o Fastify responde (sem ele seria 500).
    errorResponseBuilder: (_request, context) => {
      const retryAfterSeconds = Math.max(1, Math.ceil(context.ttl / 1000));
      const error = new Error(`Muitas requisições deste endereço. Tente de novo em ${retryAfterSeconds} s.`) as Error & { statusCode: number; code: string };
      error.statusCode = context.statusCode;
      error.code = 'rate_limited';
      return error;
    },
  });
  app.addHook('onRequest', app.rateLimit());
}
