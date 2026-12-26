/**
 * O servidor do Next chama a API de dentro da máquina, então, para a API, todo login vem do mesmo endereço.
 * Repassar a cadeia `X-Forwarded-For` que o nginx montou permite que o limite de tentativas (REI-773) conte cada
 * pessoa separadamente. A API só confia nesse cabeçalho vindo dos proxies de `LAW_TRUST_PROXY`.
 */
export function clientAddressHeaders(incoming: Headers): Record<string, string> {
  const forwarded = incoming.get('x-forwarded-for')?.trim();
  return forwarded ? { 'x-forwarded-for': forwarded.slice(0, 512) } : {};
}

/** Página simples para quem não conseguiu entrar: antes a pessoa via só um texto técnico numa tela em branco. */
export function refusalPage(reason: 'no_access' | 'failed'): string {
  const [title, text] = reason === 'no_access'
    ? ['Sua conta não tem acesso a esta unidade', 'O login deu certo, mas o Fokus Law não encontrou um acesso ativo para a sua conta. Peça ao administrador da unidade para conferir o seu perfil no Fokus Cloud.']
    : ['Não foi possível entrar', 'O Fokus Law não conseguiu confirmar o seu login. Tente de novo. Se continuar, saia do Fokus Cloud, entre outra vez e digite um novo código do autenticador.'];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} | Fokus Law</title>`
    + '<style>:root{color-scheme:light dark}body{font:1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto 0;padding:0 1.5rem}h1{font-size:1.5rem;line-height:1.25}a{display:inline-block;padding:.75rem 0}</style></head>'
    + `<body><main><h1>${title}</h1><p>${text}</p><p><a href="/auth/login" target="_top">Entrar novamente</a></p></main></body></html>`;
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
