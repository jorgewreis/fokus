import { describe, expect, it } from 'vitest';
import { clientAddressHeaders, refusalPage, rejectionOf } from './exchange-request';

describe('clientAddressHeaders', () => {
  it('passes the proxy chain to the API so its rate limit sees the real client, not the Next server', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.2' });
    expect(clientAddressHeaders(headers)).toEqual({ 'x-forwarded-for': '203.0.113.7, 10.0.0.2' });
  });
  it('sends nothing when the request did not come through a proxy', () => {
    expect(clientAddressHeaders(new Headers())).toEqual({});
    expect(clientAddressHeaders(new Headers({ 'x-forwarded-for': '   ' }))).toEqual({});
  });
  it('caps the length of the forwarded value', () => {
    const long = 'a'.repeat(2000);
    expect(clientAddressHeaders(new Headers({ 'x-forwarded-for': long }))['x-forwarded-for']).toHaveLength(512);
  });
});

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

describe('rejectionOf', () => {
  it('tells a rate limit apart from the support ticket limit, since both are HTTP 429', async () => {
    expect(await rejectionOf(reply(429, { error: 'too_many_requests' }, { 'retry-after': '42' }))).toEqual({ error: 'too_many_requests', retryAfter: '42' });
    expect(await rejectionOf(reply(429, { error: 'support_ticket_limit_reached' }))).toEqual({ error: 'support_ticket_limit_reached' });
  });
  it('ignores other statuses and unreadable bodies', async () => {
    expect(await rejectionOf(reply(401, { error: 'invalid_identity_token' }))).toBeNull();
    expect(await rejectionOf(new Response(null, { status: 204 }))).toBeNull();
    expect(await rejectionOf(reply(429, 'not json'))).toBeNull();
    expect(await rejectionOf(reply(429, { error: 'outro' }))).toBeNull();
  });
  it('drops a Retry-After that is not a number of seconds', async () => {
    expect(await rejectionOf(reply(429, { error: 'too_many_requests' }, { 'retry-after': 'amanha' }))).toEqual({ error: 'too_many_requests' });
  });
});

describe('refusalPage', () => {
  it('says what happened in plain words and offers a new sign-in', () => {
    expect(refusalPage('no_access')).toContain('não encontrou um acesso ativo');
    expect(refusalPage('failed')).toContain('Não foi possível entrar');
    for (const reason of ['no_access', 'failed'] as const) expect(refusalPage(reason)).toContain('href="/auth/login" target="_top"');
  });
});
