import type { LawSession } from '@fokus/auth';
import type { Pool } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { authorizationErrors } from '../src/authorization-routes.js';
import { ChannelError, readMessagingConfig, type ChannelAdapter, type OutgoingMessage } from '../src/channels.js';
import { registerDomainErrors } from '../src/http-errors.js';
import { contactCodeMessage, NoticeContactService, registerNoticeContactRoutes } from '../src/notice-contact.js';
import { FixedWindowLimiter } from '../src/rate-limit.js';
import { buildRouteTestApp, syntheticSession } from './helpers/route-app.js';

type Code = { address: string; codeHash: string; attempts: number; sentAt: number; expiresAt: number };

/** Banco em memória, só com as consultas deste módulo, e um canal que guarda o que sairia. */
function setup(options: { channel?: boolean; fails?: boolean; max?: number; session?: LawSession } = {}) {
  const codes = new Map<string, Code>();
  const contacts = new Map<string, string>();
  const audits: string[] = [];
  const sent: OutgoingMessage[] = [];
  const clock = { now: Date.parse('2026-12-31T12:00:00.000Z') };
  const execute = async (sql: string, params: unknown[] = []): Promise<[unknown, unknown]> => {
    const text = sql.replace(/\s+/g, ' ');
    const key = (params as string[]).slice(0, 5).join('|');
    const code = codes.get(key);
    if (text.startsWith('SELECT address, account_address')) return [contacts.has(key) ? [{ address: contacts.get(key), accountAddress: null, source: 'typed', enabled: 1 }] : [], undefined];
    if (text.startsWith('SELECT address, code_hash')) return [code ? [{ ...code }] : [], undefined];
    if (text.startsWith('INSERT INTO law_message_contact_codes')) {
      const [address, codeHash, sentAt, expiresAt] = params.slice(5) as [string, string, number, number];
      codes.set(key, { address, codeHash, attempts: 0, sentAt, expiresAt });
    } else if (text.startsWith('UPDATE law_message_contact_codes')) code!.attempts += 1;
    else if (text.startsWith('DELETE FROM law_message_contact_codes')) codes.delete(key);
    else if (text.startsWith('INSERT INTO law_message_contacts')) contacts.set(key, params[5] as string);
    else if (text.startsWith('UPDATE law_message_contacts SET address = account_address')) return [{ affectedRows: 0 }, undefined];
    else if (text.startsWith('UPDATE law_message_contacts SET address = COALESCE')) return [{ affectedRows: Number(contacts.delete(key)) }, undefined];
    else if (text.startsWith('INSERT INTO law_audit_events')) audits.push(JSON.stringify(params));
    else throw new Error(`Consulta inesperada: ${text}`);
    return [{ affectedRows: 1 }, undefined];
  };
  const connection = { execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} };
  const pool = { execute, getConnection: async () => connection } as unknown as Pool;
  const email: ChannelAdapter = { channel: 'email', simulated: false, async send(message) {
    if (options.fails) throw new ChannelError('email', 'smtp_auth');
    sent.push(message);
    return { providerMessageId: null };
  } };
  const limit = { max: options.max ?? 5, windowMs: 86_400_000 };
  const service = new NoticeContactService(pool, { secret: 'synthetic-secret-'.padEnd(48, 'x'), email: options.channel === false ? undefined : email,
    perMember: new FixedWindowLimiter(limit, () => clock.now), perAddress: new FixedWindowLimiter(limit, () => clock.now), now: () => clock.now });
  const app = buildRouteTestApp({ session: options.session });
  registerDomainErrors(app, authorizationErrors);
  registerNoticeContactRoutes(app, pool, 'x', { adapters: {} }, service);
  const call = async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: Record<string, unknown>) => {
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: response.json() };
  };
  const lastCode = () => /(\d{6})/.exec(sent.at(-1)!.text)![1]!;
  return { codes, contacts, audits, sent, clock, call, lastCode };
}
const ask = (box: ReturnType<typeof setup>, address = 'ana@example.test') => box.call('POST', '/me/notice-contact', { address });
const answer = (box: ReturnType<typeof setup>, code: string) => box.call('POST', '/me/notice-contact/verify', { code });
const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

describe('e-mail dos avisos, confirmado por código', () => {
  it('só grava o contato depois do código certo, e a auditoria não leva o endereço', async () => {
    const box = setup();
    expect((await box.call('GET', '/me/notice-contact')).body).toEqual({ available: true, email: null, source: null, account: null, pending: null });
    const asked = await ask(box, 'Ana@Example.test');
    expect(asked).toEqual({ status: 200, body: { available: true, email: null, source: null, account: null,
      pending: { address: 'ana@example.test', expiresAt: '2026-12-31T12:15:00.000Z', resendAt: '2026-12-31T12:01:00.000Z' } } });
    expect(box.sent).toEqual([{ to: 'ana@example.test', ...contactCodeMessage(box.lastCode()) }]);
    expect(box.contacts.size).toBe(0);
    expect(JSON.stringify([...box.codes.values()])).not.toContain(box.lastCode());

    expect(await answer(box, wrong(box.lastCode()))).toEqual({ status: 422, body: { error: 'contact_code_invalid' } });
    expect(await answer(box, box.lastCode())).toEqual({ status: 200, body: { available: true, email: 'a***@example.test', source: 'typed', account: null, pending: null } });
    expect([...box.contacts.values()]).toEqual(['ana@example.test']);
    expect(await answer(box, box.lastCode())).toEqual({ status: 409, body: { error: 'contact_code_expired' } });
    expect(box.audits).toHaveLength(1);
    expect(box.audits[0]).toContain('message.contact.verified');
    expect(box.audits[0]).not.toContain('example.test');
  });

  it('mantém o contato anterior até o novo ser confirmado, e desistir não o retira', async () => {
    const box = setup();
    await ask(box);
    await answer(box, box.lastCode());
    box.clock.now += 61_000;
    expect((await ask(box, 'nova@example.test')).body).toMatchObject({ email: 'a***@example.test', source: 'typed', account: null, pending: { address: 'nova@example.test' } });
    expect((await box.call('DELETE', '/me/notice-contact/pending')).body).toEqual({ available: true, email: 'a***@example.test', source: 'typed', account: null, pending: null });
    expect((await box.call('DELETE', '/me/notice-contact')).body).toEqual({ available: true, email: null, source: null, account: null, pending: null });
    expect(box.audits.at(-1)).toContain('message.contact.removed');
    await box.call('DELETE', '/me/notice-contact');
    expect(box.audits).toHaveLength(2);
  });

  it('encerra o código após cinco erros ou quinze minutos', async () => {
    const box = setup();
    await ask(box);
    const code = box.lastCode();
    for (let attempt = 1; attempt <= 4; attempt += 1) expect((await answer(box, wrong(code))).status).toBe(422);
    expect((await answer(box, wrong(code))).body).toEqual({ error: 'contact_code_expired' });
    expect((await answer(box, code)).status).toBe(409);

    const late = setup();
    await ask(late);
    late.clock.now += 15 * 60_000;
    expect((await late.call('GET', '/me/notice-contact')).body.pending).toBeNull();
    expect((await answer(late, late.lastCode())).body).toEqual({ error: 'contact_code_expired' });
    expect(late.contacts.size).toBe(0);
  });

  it('espera um minuto entre códigos e tem limite por dia', async () => {
    const box = setup({ max: 2 });
    await ask(box);
    box.clock.now += 20_000;
    expect(await ask(box)).toEqual({ status: 429, body: { error: 'contact_code_too_soon', retryAfterSeconds: 40 } });
    box.clock.now += 41_000;
    expect((await ask(box)).status).toBe(200);
    box.clock.now += 61_000;
    expect((await ask(box)).body).toMatchObject({ error: 'contact_code_limit' });
    expect(box.sent).toHaveLength(2);
  });

  it('não deixa pedido à espera quando o e-mail não sai, e recusa sem o canal, no suporte ou com endereço inválido', async () => {
    const failing = setup({ fails: true });
    expect(await ask(failing)).toEqual({ status: 502, body: { error: 'contact_code_not_sent', reason: 'smtp_auth' } });
    expect(failing.codes.size).toBe(0);

    const off = setup({ channel: false });
    expect((await off.call('GET', '/me/notice-contact')).body.available).toBe(false);
    expect(await ask(off)).toEqual({ status: 409, body: { error: 'channel_unavailable' } });

    const support = setup({ session: { ...syntheticSession, support: { ticketId: 't1' } } as unknown as LawSession });
    expect((await ask(support)).status).toBe(403);
    expect(support.sent).toHaveLength(0);

    const box = setup();
    for (const address of ['sem-arroba', 'a@b', 'a@example.test, b@example.test', 'Ana <ana@example.test>', 'a@example.test\nBcc: b@example.test']) expect((await ask(box, address)).status, address).toBe(400);
    for (const code of ['12345', 'abcdef', '1234567']) expect((await answer(box, code)).status, code).toBe(400);
  });

  it('no modo simulado o canal conta como indisponível, porque o código não chegaria', async () => {
    const app = buildRouteTestApp({});
    const pool = { execute: async () => [[], undefined] } as unknown as Pool;
    registerNoticeContactRoutes(app, pool, 'x', readMessagingConfig({ LAW_MESSAGING_MODE: 'simulated' }));
    expect((await app.inject({ method: 'GET', url: '/me/notice-contact' })).json()).toMatchObject({ available: false });
    expect((await app.inject({ method: 'POST', url: '/me/notice-contact', payload: { address: 'ana@example.test' } })).statusCode).toBe(409);
  });
});
