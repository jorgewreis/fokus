import { NextRequest, NextResponse } from 'next/server';
import { UNIT_PREFERENCE_COOKIE, continueTo, postLoginUrl, publicOrigin, unitPreferenceValue } from '../session-handoff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Recebe a unidade escolhida depois do login e abre a sessão do Law nela. */
export async function POST(request: NextRequest) {
  const apiUrl = process.env.LAW_API_INTERNAL_URL;
  const redirectUri = process.env.CLOUD_OIDC_REDIRECT_URI;
  if (!apiUrl || !redirectUri) return NextResponse.json({ error: 'identity_provider_unavailable' }, { status: 503 });
  const form = await request.formData().catch(() => null);
  const selectionToken = form?.get('selectionToken');
  const unit = form?.get('unit');
  if (typeof selectionToken !== 'string' || typeof unit !== 'string') return NextResponse.json({ error: 'invalid_unit_selection' }, { status: 400 });
  const [organizationId, unitId, extra] = unit.split('|');
  if (!organizationId || !unitId || extra !== undefined) return NextResponse.json({ error: 'invalid_unit_selection' }, { status: 400 });

  try {
    const selected = await fetch(new URL('/auth/select-unit', apiUrl), {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ selectionToken, organizationId, unitId }),
    });
    if (selected.status === 401) {
      // Bilhete vencido ou já usado: recomeça o login, que volta para esta escolha.
      return continueTo(new URL('/auth/login', publicOrigin(redirectUri)));
    }
    if (selected.status !== 204) return NextResponse.json({ error: 'unit_context_unavailable' }, { status: 403 });
    const cookies = selected.headers.getSetCookie();
    if (cookies.length !== 2) throw new Error();
    const response = continueTo(postLoginUrl(publicOrigin(redirectUri)));
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    const secure = process.env.NODE_ENV === 'production';
    if (form?.get('remember') === '1') {
      response.cookies.set(UNIT_PREFERENCE_COOKIE, unitPreferenceValue(organizationId, unitId), { httpOnly: true, secure, sameSite: 'lax', path: '/auth', maxAge: 60 * 60 * 24 * 365 });
    } else {
      response.cookies.set(UNIT_PREFERENCE_COOKIE, '', { path: '/auth', maxAge: 0 });
    }
    return response;
  } catch {
    return NextResponse.json({ error: 'oidc_authentication_failed' }, { status: 401 });
  }
}
