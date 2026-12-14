import type { LawSessionContextValue } from '../app/session-context';
import { isLawAuthorizationView, isLawSessionView } from './payload-guards';

/** O layout da raiz segura a página inteira: passado este tempo, a página segue e o navegador lê a sessão. */
export const SERVER_SESSION_TIMEOUT_MS = 1500;

export type ServerSessionInput = {
  /** LAW_API_INTERNAL_URL: a API no loopback do servidor, sem o prefixo /api do nginx. */
  apiUrl: string | undefined;
  /** O cabeçalho Cookie do pedido que chegou ao Next, repassado como veio. */
  cookie: string;
  /** X-Forwarded-For do pedido, para a API registrar o endereço de quem acessa e não o do servidor. */
  forwardedFor?: string | null;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

/**
 * Lê a sessão e a autorização no servidor, antes da primeira pintura. Só devolve a sessão quando as duas leituras
 * dão certo, ou quando a autorização responde 403 (identidade sem perfil na unidade, como no navegador). Em qualquer
 * outra resposta devolve null, e o navegador lê a sessão como antes.
 *
 * Um 401 aqui não quer dizer que a pessoa saiu: o cookie de sessão é SameSite=Strict, e quem chega por um link de outro
 * site não o envia na primeira página. Por isso o servidor nunca decide "entre para continuar"; só o navegador decide.
 */
export async function readServerSession(input: ServerSessionInput): Promise<LawSessionContextValue | null> {
  const apiUrl = input.apiUrl?.trim();
  if (!apiUrl || !input.cookie) return null;
  const doFetch = input.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = { cookie: input.cookie, accept: 'application/json' };
  const forwarded = input.forwardedFor?.trim();
  if (forwarded) headers['x-forwarded-for'] = forwarded.slice(0, 512);
  const signal = AbortSignal.timeout(input.timeoutMs ?? SERVER_SESSION_TIMEOUT_MS);
  const read = (path: string) => doFetch(new URL(path, `${apiUrl.replace(/\/+$/, '')}/`), { headers, cache: 'no-store', redirect: 'error', signal });

  try {
    // As duas leituras saem juntas: a página espera a mais lenta, não a soma.
    const [sessionResponse, authorizationResponse] = await Promise.all([read('auth/session'), read('auth/authorization')]);
    if (!sessionResponse.ok) return null;
    const session: unknown = await sessionResponse.json();
    if (!isLawSessionView(session)) return null;
    if (authorizationResponse.status === 403) return { session, authorization: null };
    if (!authorizationResponse.ok) return null;
    const authorization: unknown = await authorizationResponse.json();
    if (!isLawAuthorizationView(authorization)) return null;
    return { session, authorization };
  } catch {
    // Tempo esgotado, API fora do ar ou resposta que não é JSON: o navegador tenta, como antes.
    return null;
  }
}
