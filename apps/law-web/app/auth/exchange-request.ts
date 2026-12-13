/**
 * O servidor do Next chama a API de dentro da máquina, então, para a API, todo login vem do mesmo endereço.
 * Repassar a cadeia `X-Forwarded-For` que o nginx montou permite que o limite de tentativas (REI-773) conte cada
 * pessoa separadamente. A API só confia nesse cabeçalho vindo dos proxies de `LAW_TRUST_PROXY`.
 */
export function clientAddressHeaders(incoming: Headers): Record<string, string> {
  const forwarded = incoming.get('x-forwarded-for')?.trim();
  return forwarded ? { 'x-forwarded-for': forwarded.slice(0, 512) } : {};
}

export type ExchangeRejection =
  | { error: 'too_many_requests'; retryAfter?: string }
  | { error: 'support_ticket_limit_reached' };

/**
 * A API usa o mesmo status 429 para dois motivos: o limite de tentativas e o limite de acessos do chamado de suporte.
 * O corpo é que os distingue; qualquer outra resposta devolve nulo e segue o tratamento de falha de sempre.
 */
export async function rejectionOf(exchange: Response): Promise<ExchangeRejection | null> {
  if (exchange.status !== 429) return null;
  let code: unknown;
  try {
    code = ((await exchange.json()) as { error?: unknown }).error;
  } catch {
    return null;
  }
  if (code === 'support_ticket_limit_reached') return { error: code };
  if (code !== 'too_many_requests') return null;
  const retryAfter = exchange.headers.get('retry-after');
  return retryAfter && /^\d{1,6}$/.test(retryAfter) ? { error: code, retryAfter } : { error: code };
}
