import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';

const b64 = (value: Buffer) => value.toString('base64url');

export async function startOidcLogin(extraCookies: ReadonlyArray<readonly [string, string]> = [], method: 'GET' | 'POST' = 'GET') {
  const issuer = process.env.CLOUD_OIDC_ISSUER;
  const clientId = process.env.CLOUD_OIDC_CLIENT_ID;
  const redirectUri = process.env.CLOUD_OIDC_REDIRECT_URI;
  if (!issuer || !clientId || !redirectUri) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });

  const metadataResponse = await fetch(new URL('/.well-known/openid-configuration', issuer), { cache: 'no-store', redirect: 'error' });
  if (!metadataResponse.ok) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });
  const metadata = await metadataResponse.json() as { issuer?: string; authorization_endpoint?: string };
  if (metadata.issuer !== issuer || !metadata.authorization_endpoint) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });
  const issuerUrl = new URL(issuer);
  const authorizationUrl = new URL(metadata.authorization_endpoint);
  if (issuerUrl.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost', '[::1]'].includes(issuerUrl.hostname))) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });
  if (authorizationUrl.origin !== issuerUrl.origin) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });

  const state = b64(randomBytes(32));
  const nonce = b64(randomBytes(32));
  const verifier = b64(randomBytes(48));
  const challenge = b64(createHash('sha256').update(verifier).digest());
  const authorize = authorizationUrl;
  authorize.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
    scope: 'openid', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString();

  // 303 faz o navegador seguir com GET depois de um POST de formulário.
  const response = NextResponse.redirect(authorize, method === 'POST' ? 303 : 307);
  const secure = process.env.NODE_ENV === 'production';
  for (const [name, value] of [['law_oidc_state', state], ['law_oidc_nonce', nonce], ['law_oidc_verifier', verifier], ...extraCookies]) {
    response.cookies.set(name, value, { httpOnly: true, secure, sameSite: 'lax', path: '/auth/callback', maxAge: 300 });
  }
  return response;
}
