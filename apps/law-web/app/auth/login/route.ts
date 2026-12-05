import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
// Lê a configuração do OIDC a cada pedido, nunca de um resultado gerado no build.
export const dynamic = 'force-dynamic';

const b64 = (value: Buffer) => value.toString('base64url');

export async function GET() {
  const issuer = process.env.CLOUD_OIDC_ISSUER;
  const clientId = process.env.CLOUD_OIDC_CLIENT_ID;
  const redirectUri = process.env.CLOUD_OIDC_REDIRECT_URI;
  if (!issuer || !clientId || !redirectUri) {
    // Instalação embutida no site da Vara: o login volta pela página do site que reemite a asserção da ponte.
    const legacyLogin = process.env.LAW_LEGACY_LOGIN_URL;
    if (legacyLogin && /^https?:\/\//.test(legacyLogin)) return NextResponse.redirect(legacyLogin, 303);
    return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });
  }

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

  const response = NextResponse.redirect(authorize);
  const secure = process.env.NODE_ENV === 'production';
  for (const [name, value] of [['law_oidc_state', state], ['law_oidc_nonce', nonce], ['law_oidc_verifier', verifier]]) {
    response.cookies.set(name, value, { httpOnly: true, secure, sameSite: 'lax', path: '/auth/callback', maxAge: 300 });
  }
  return response;
}
