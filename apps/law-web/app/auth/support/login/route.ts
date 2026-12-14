import { NextRequest, NextResponse } from 'next/server';
import { startOidcLogin } from '../../oidc-start';
import { isSameOriginPost } from '../same-origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const TICKET = /^[A-Za-z0-9_.:-]{3,40}$/;

/**
 * ADR-0003: guarda a unidade e o motivo do suporte em cookies de curta duração e segue para o login do Cloud.
 * O motivo vai por POST, nunca na URL, para não parar em registro de acesso.
 */
export async function POST(request: NextRequest) {
  // Recusa o formulário enviado por outro site, que poderia abrir sessão de suporte com unidade e motivo escolhidos por terceiros.
  if (!isSameOriginPost(request.headers, process.env.CLOUD_OIDC_REDIRECT_URI)) {
    return NextResponse.json({ error: 'cross_origin_request' }, { status: 403 });
  }
  const form = await request.formData();
  const organizationId = String(form.get('organizationId') ?? '').trim();
  const unitId = String(form.get('unitId') ?? '').trim();
  const ticket = String(form.get('ticket') ?? '').trim();
  const reason = String(form.get('reason') ?? '').trim();
  if (!ID.test(organizationId) || !ID.test(unitId) || !TICKET.test(ticket) || reason.length < 10 || reason.length > 500) {
    return NextResponse.json({ error: 'invalid_support_request' }, { status: 400 });
  }
  return startOidcLogin([
    ['law_support_org', organizationId], ['law_support_unit', unitId], ['law_support_ticket', ticket], ['law_support_reason', encodeURIComponent(reason)],
  ], 'POST');
}
