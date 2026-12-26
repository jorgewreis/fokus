import { createCloudOidcVerifier } from '@fokus/auth/oidc';
import { NextRequest, NextResponse } from 'next/server';
import { clientAddressHeaders, refusalPage, rejectionOf } from '../exchange-request';

export const runtime = 'nodejs';
// Lê a configuração do OIDC a cada pedido, nunca de um resultado gerado no build.
export const dynamic = 'force-dynamic';

/**
 * Behind the reverse proxy request.url carries the internal origin (https://localhost:3400), so the
 * public origin is taken from the registered callback address, which is where the browser arrived.
 */
const publicOrigin = (redirectUri: string): string => new URL(redirectUri).origin;

/**
 * Where the browser goes after a successful login. LAW_WEB_POST_LOGIN_URL lets an installation
 * embedded in another site (the Vara shell) send the user back to the page that frames the
 * module; it must be an absolute https URL. Otherwise the module's own home page is used.
 */
function postLoginUrl(publicOrigin: string): URL {
  const configured = process.env.LAW_WEB_POST_LOGIN_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === 'https:') return url;
    } catch {
      // Falls back to the module's home page below.
    }
  }
  return new URL('/', publicOrigin);
}

/**
 * Leaves the callback with a page instead of an HTTP redirect. The callback is reached from the
 * Cloud's verification form, and browsers apply that form's form-action CSP to every redirect
 * in the chain, which would block the hop back to the Vara shell on another origin.
 */
function continueTo(target: URL): NextResponse {
  const href = target.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${href}"><title>Entrando…</title></head><body><p>Entrando… <a href="${href}">Continuar</a></p></body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
  });
}

const refuse = (reason: 'no_access' | 'failed'): NextResponse => new NextResponse(refusalPage(reason), {
  status: reason === 'no_access' ? 403 : 401,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
});

export async function GET(request: NextRequest) {
  const config = {
    issuer: process.env.CLOUD_OIDC_ISSUER,
    clientId: process.env.CLOUD_OIDC_CLIENT_ID,
    redirectUri: process.env.CLOUD_OIDC_REDIRECT_URI,
    apiUrl: process.env.LAW_API_INTERNAL_URL,
  };
  const state = request.cookies.get('law_oidc_state')?.value;
  const nonce = request.cookies.get('law_oidc_nonce')?.value;
  const verifier = request.cookies.get('law_oidc_verifier')?.value;
  const code = request.nextUrl.searchParams.get('code');
  const returnedState = request.nextUrl.searchParams.get('state');
  if (!config.issuer || !config.clientId || !config.redirectUri || !config.apiUrl || !state || !nonce || !verifier || !code || returnedState !== state) {
    return NextResponse.json({ error: 'invalid_oidc_callback' }, { status: 400 });
  }

  try {
    const metadataResponse = await fetch(new URL('/.well-known/openid-configuration', config.issuer), { cache: 'no-store', redirect: 'error' });
    if (!metadataResponse.ok) throw new Error();
    const metadata = await metadataResponse.json() as { issuer?: string; token_endpoint?: string };
    if (metadata.issuer !== config.issuer || !metadata.token_endpoint) throw new Error();
    const issuerUrl = new URL(config.issuer);
    const tokenEndpoint = new URL(metadata.token_endpoint);
    if (tokenEndpoint.origin !== issuerUrl.origin || (issuerUrl.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost', '[::1]'].includes(issuerUrl.hostname)))) throw new Error();
    const tokenResponse = await fetch(metadata.token_endpoint, {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: config.clientId, redirect_uri: config.redirectUri, code_verifier: verifier }),
    });
    if (!tokenResponse.ok) throw new Error();
    const tokens = await tokenResponse.json() as { id_token?: string };
    if (!tokens.id_token) throw new Error();
    await createCloudOidcVerifier({
      issuer: config.issuer,
      audience: config.clientId,
      allowLoopbackHttp: process.env.NODE_ENV !== 'production',
    }).verify(tokens.id_token, nonce);
    // ADR-0003: com os cookies de suporte, a troca é a de sessão de suporte; o API só a aceita com o claim assinado.
    const supportOrg = request.cookies.get('law_support_org')?.value;
    const supportUnit = request.cookies.get('law_support_unit')?.value;
    const supportTicket = request.cookies.get('law_support_ticket')?.value;
    const supportReasonRaw = request.cookies.get('law_support_reason')?.value;
    const support = supportOrg && supportUnit && supportTicket && supportReasonRaw
      ? { organizationId: supportOrg, unitId: supportUnit, ticket: supportTicket, reason: decodeURIComponent(supportReasonRaw) } : null;
    const exchange = await fetch(new URL(support ? '/auth/support-exchange' : '/auth/exchange', config.apiUrl), {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...clientAddressHeaders(request.headers) },
      body: JSON.stringify({ idToken: tokens.id_token, nonce, ...(support ?? {}) }),
    });
    const rejection = await rejectionOf(exchange);
    if (rejection?.error === 'support_ticket_limit_reached') return NextResponse.json({ error: rejection.error }, { status: 429 });
    if (rejection?.error === 'too_many_requests') {
      return NextResponse.json({ error: rejection.error }, { status: 429, headers: { 'cache-control': 'no-store', ...(rejection.retryAfter ? { 'retry-after': rejection.retryAfter } : {}) } });
    }
    if (exchange.status === 403) return refuse('no_access');
    if (!exchange.ok || exchange.status !== 204) throw new Error();
    const response = continueTo(support ? new URL('/expedicoes/configuracao/espacos', publicOrigin(config.redirectUri)) : postLoginUrl(publicOrigin(config.redirectUri)));
    for (const name of ['law_support_org', 'law_support_unit', 'law_support_ticket', 'law_support_reason']) response.cookies.set(name, '', { path: '/auth/callback', maxAge: 0 });
    const cookies = exchange.headers.getSetCookie();
    if (cookies.length !== 2) throw new Error();
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    return response;
  } catch {
    return refuse('failed');
  }
}
