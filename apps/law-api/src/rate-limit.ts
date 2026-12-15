import type { FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';

export type RateLimit = { max: number; windowMs: number };
export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Contador de janela fixa, em memória, por chave (endereço ou conta). Vale para um único processo do law-api,
 * como o consumo de tokens de identidade em `InMemoryLawSessionStore`; com mais de uma instância, cada uma conta
 * à parte. O número de chaves tem teto para que uma enxurrada de endereços não esgote a memória.
 */
export class FixedWindowLimiter {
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

/** Lê o máximo por janela de uma variável de ambiente. Valor inválido derruba a subida: limite desligado em silêncio é pior. */
export function readRateLimit(value: string | undefined, fallback: RateLimit): RateLimit {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value.trim())) throw new Error(`Limite de tentativas deve ser um inteiro positivo, recebido: ${JSON.stringify(value)}`);
  return { max: Number(value), windowMs: fallback.windowMs };
}

/**
 * Teto global por endereço (REI-688): protege o VPS de 1 vCPU de rajadas e varreduras antes de qualquer rota. Contador em
 * memória, como o do login; com mais de uma instância, cada uma conta à parte. O login mantém o limite próprio por conta
 * (`DEFAULT_AUTH_RATE_LIMITS`). As rotas de saúde ficam fora: o PM2 e o monitor as consultam sem parar e não podem
 * virar 429. Deve ser registrado antes do gancho de autenticação: o limitador entra como gancho onRequest da aplicação,
 * e ganchos da aplicação rodam na ordem de registro. Com `global: true` o plugin o poria como gancho de cada rota, que
 * roda depois dos ganchos da aplicação: a requisição com sessão inválida consultava o banco, levava 401 e nem era contada,
 * e endereço inexistente (404) ficava fora do limite.
 */
export async function registerGlobalRateLimit(app: FastifyInstance, limit: RateLimit): Promise<void> {
  await app.register(rateLimit, {
    global: false,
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
