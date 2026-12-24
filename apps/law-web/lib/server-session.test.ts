import { describe, expect, it, vi } from 'vitest';
import { readServerSession, readServerTheme } from './server-session';

const session = { subject: 's1', userIdentifier: 'u1', displayName: 'Pessoa Sintética', unitName: 'Vara', mfaMethods: [], authenticatedAt: 1, tenant: { organizationId: 'o', unitId: 'u' } };
const authorization = { role: 'lead', moduleEnabled: true, permissions: ['work.read'], policies: {}, substitute: false };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function api(replies: Record<string, Response | Error>) {
  return vi.fn(async (...[url]: [string | URL | Request, RequestInit?]) => {
    const reply = replies[new URL(String(url)).pathname];
    if (!reply) return json(404, {});
    if (reply instanceof Error) throw reply;
    return reply.clone();
  });
}

describe('readServerSession', () => {
  it('reads session and authorization from the loopback API with the request cookie', async () => {
    const fetch = api({ '/auth/session': json(200, session), '/auth/authorization': json(200, authorization) });
    const value = await readServerSession({ apiUrl: 'http://127.0.0.1:3401/', cookie: 'law_session=abc', forwardedFor: '203.0.113.7', fetch });
    expect(value).toEqual({ session, authorization });
    const [, init] = fetch.mock.calls[0]!;
    expect(init).toMatchObject({ cache: 'no-store', headers: { cookie: 'law_session=abc', 'x-forwarded-for': '203.0.113.7' } });
    expect(fetch.mock.calls.map(([url]) => String(url)).sort()).toEqual(['http://127.0.0.1:3401/auth/authorization', 'http://127.0.0.1:3401/auth/session']);
  });

  it('keeps the session when the identity has no profile in the unit (403)', async () => {
    const fetch = api({ '/auth/session': json(200, session), '/auth/authorization': json(403, { error: 'forbidden' }) });
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch })).toEqual({ session, authorization: null });
  });

  it('leaves the decision to the browser on 401, failures, bad shapes and missing configuration', async () => {
    const ok = { '/auth/authorization': json(200, authorization) };
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch: api({ ...ok, '/auth/session': json(401, {}) }) })).toBeNull();
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch: api({ ...ok, '/auth/session': json(200, { subject: 1 }) }) })).toBeNull();
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch: api({ '/auth/session': json(200, session), '/auth/authorization': json(503, {}) }) })).toBeNull();
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch: api({ ...ok, '/auth/session': new Error('down') }) })).toBeNull();
    const unused = api({});
    expect(await readServerSession({ apiUrl: undefined, cookie: 'c=1', fetch: unused })).toBeNull();
    expect(await readServerSession({ apiUrl: 'http://api', cookie: '', fetch: unused })).toBeNull();
    expect(unused).not.toHaveBeenCalled();
  });

  it('gives up after the timeout instead of holding the page', async () => {
    const hang = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    }));
    const started = Date.now();
    expect(await readServerSession({ apiUrl: 'http://api', cookie: 'c=1', fetch: hang, timeoutMs: 50 })).toBeNull();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('readServerTheme', () => {
  const read = (reply: Response | Error, cookie = 'c=1') => readServerTheme({ apiUrl: 'http://api', cookie, fetch: api({ '/me/view-preferences/theme': reply }) });
  it('reads the choice of the account, including none yet', async () => {
    expect(await read(json(200, { choice: 'dark' }))).toEqual({ choice: 'dark' });
    expect(await read(json(200, { choice: null }))).toEqual({ choice: null });
  });
  it('leaves the reading to the browser when it cannot answer', async () => {
    for (const reply of [json(401, {}), json(404, {}), json(200, { choice: 'sepia' }), new Error('down')]) expect(await read(reply)).toBeNull();
    expect(await read(json(200, { choice: 'dark' }), '')).toBeNull();
  });
});
