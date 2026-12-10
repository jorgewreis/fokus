import { createCloudOidcVerifier } from '@fokus/auth/oidc';
import { NextRequest, NextResponse } from 'next/server';
import { UNIT_PREFERENCE_COOKIE, continueTo, postLoginUrl, publicOrigin, readUnitPreference, unitChoicePage, type UnitChoice } from '../session-handoff';

export const runtime = 'nodejs';
// Lê a configuração do OIDC a cada pedido, nunca de um resultado gerado no build.
export const dynamic = 'force-dynamic';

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
    const preferredUnit = support ? null : readUnitPreference(request.cookies.get(UNIT_PREFERENCE_COOKIE)?.value);
    const exchange = await fetch(new URL(support ? '/auth/support-exchange' : '/auth/exchange', config.apiUrl), {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ idToken: tokens.id_token, nonce, ...(support ?? {}), ...(preferredUnit ? { preferredUnit } : {}) }),
    });
    if (support && exchange.status === 429) return NextResponse.json({ error: 'support_ticket_limit_reached' }, { status: 429 });
    // Mais de uma unidade ativa: a pessoa escolhe agora, depois do autenticador.
    if (!support && exchange.status === 409) {
      const choice = await exchange.json() as { error?: string; selectionToken?: string; units?: UnitChoice[] };
      if (choice.error !== 'unit_selection_required' || !choice.selectionToken || !choice.units?.length) throw new Error();
      return unitChoicePage({ issuer: config.issuer, selectionToken: choice.selectionToken, units: choice.units, preferred: preferredUnit });
    }
    if (!exchange.ok || exchange.status !== 204) throw new Error();
    const response = continueTo(support ? new URL('/expedicoes/configuracao/espacos', publicOrigin(config.redirectUri)) : postLoginUrl(publicOrigin(config.redirectUri)));
    for (const name of ['law_support_org', 'law_support_unit', 'law_support_ticket', 'law_support_reason']) response.cookies.set(name, '', { path: '/auth/callback', maxAge: 0 });
    const cookies = exchange.headers.getSetCookie();
    if (cookies.length !== 2) throw new Error();
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    return response;
  } catch {
    return NextResponse.json({ error: 'oidc_authentication_failed' }, { status: 401 });
  }
}
