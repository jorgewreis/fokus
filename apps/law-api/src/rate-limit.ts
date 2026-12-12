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
