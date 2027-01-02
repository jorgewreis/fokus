import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthorizationService } from '../src/authorization.js';
import { ChannelError, type ChannelAdapter } from '../src/channels.js';
import { createLawDatabase } from '../src/database.js';
import { memoryInternalNonceRegistry } from '../src/internal-request-nonce.js';
import { canSendNow, MESSAGE_CREDITS_PATH, messageCreditsSignature, readMessageCredits, refundCredit, refundUnsent, registerMessageCreditIngestRoute, sendWithCredit } from '../src/message-credits.js';
import { NoticeDispatcher, NoticeService } from '../src/system-notices.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('Message credits integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const unit = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const other = { organizationId: 'synthetic-org', unitId: 'other-unit' };
const DAY = 86_400_000;
const member = { issuer: 'https://cloud.synthetic.test', subject: 'lead-synthetic' };
const zone = 'America/Bahia';

integration('créditos do WhatsApp no MySQL isolado (Jorge, 01/01/2027)', { timeout: 30_000 }, () => {
  let pool: Pool;
  let grants = 0;
  const sent: string[] = [];
  let failing: string | null = null;
  const whatsapp: ChannelAdapter = { channel: 'whatsapp', simulated: false, async send(message) {
    if (failing) throw new ChannelError('whatsapp', failing);
    sent.push(message.to);
    return { providerMessageId: 'm1' };
  } };
  const give = async (amount: number, at = new Date(), to = unit) => {
    const id = `LMC-${String(grants += 1).padStart(26, '0')}`;
    await pool.execute(`INSERT INTO law_message_credit_grants (grant_id, organization_id, unit_id, origin, granted, remaining, granted_at) VALUES (?, ?, ?, 'courtesy', ?, ?, ?)`,
      [id, to.organizationId, to.unitId, amount, amount, at]);
    return id;
  };
  const remaining = async (id: string) => Number((await pool.execute<Array<RowDataPacket & { remaining: number }>>('SELECT remaining FROM law_message_credit_grants WHERE grant_id = ?', [id]))[0][0]!.remaining);
  const balance = async (of = unit) => (await readMessageCredits(pool, of, zone)).balance;
  const send = (delivery: string) => sendWithCredit(pool, unit, 'whatsapp', delivery, () => whatsapp.send({ to: 'x', text: 'y' }));

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
  }, 60_000);
  beforeEach(async () => {
    failing = null;
    sent.length = 0;
    await pool.query('DELETE FROM law_message_credit_uses');
    await pool.query('DELETE FROM law_message_credit_grants');
    // Canal ligado nas duas unidades e modelo aprovado: aqui só o saldo varia.
    await pool.query("REPLACE INTO law_whatsapp_settings (organization_id, unit_id, enabled, daily_limit) VALUES ('synthetic-org', 'synthetic-unit', TRUE, 20), ('synthetic-org', 'other-unit', TRUE, 20)");
    await pool.query('REPLACE INTO law_whatsapp_state (state_id, approved_at) VALUES (1, CURRENT_TIMESTAMP(3))');
  });
  afterAll(async () => pool?.end());

  it('debita da concessão mais antiga, devolve o que não saiu e não cobra duas vezes a mesma entrega', async () => {
    const newer = await give(5);
    const older = await give(1, new Date(Date.now() - 86_400_000));
    const first = randomUUID();
    await send(first);
    expect([await remaining(older), await remaining(newer)]).toEqual([0, 5]);
    await send(first);
    expect(await balance()).toBe(5);

    failing = 'http_500';
    const second = randomUUID();
    await expect(send(second)).rejects.toMatchObject({ code: 'http_500' });
    expect(await balance()).toBe(5);
    failing = null;
    await send(second);
    expect(await balance()).toBe(4);
    const statement = await readMessageCredits(pool, unit, zone);
    expect(statement).toMatchObject({ balance: 4, granted: 6, usedLast30Days: 2 });
    expect(statement.entries.filter((entry) => entry.kind === 'use').map((entry) => entry.amount)).toEqual([2]);
  });

  it('com envios ao mesmo tempo, nunca gasta mais do que o saldo', async () => {
    await give(2);
    await give(1);
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => send(randomUUID())));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect(results.filter((result) => result.status === 'rejected').every((result) => (result as PromiseRejectedResult).reason.code === 'no_credit')).toBe(true);
    expect([await balance(), sent.length]).toEqual([0, 3]);
  });

  it('o saldo é de cada unidade, e só o canal pago depende dele', async () => {
    const email: ChannelAdapter = { ...whatsapp, channel: 'email' };
    await give(3, new Date(), other);
    expect(await Promise.all([email, whatsapp, { ...whatsapp, simulated: true }].map((adapter) => canSendNow(pool, { ...unit, ...member }, adapter)))).toEqual([true, false, true]);
    expect(await Promise.all([whatsapp, { ...whatsapp, noticeReady: false }].map((adapter) => canSendNow(pool, { ...other, ...member }, adapter)))).toEqual([true, false]);
    await expect(send(randomUUID())).rejects.toMatchObject({ code: 'no_credit' });
    await sendWithCredit(pool, unit, 'email', randomUUID(), () => email.send({ to: 'x', text: 'y' }));
    expect(await balance(other)).toBe(3);
  });

  it('gasta primeiro o que vence antes, e o vencido não vale mais', async () => {
    const courtesy = await give(3, new Date(Date.now() - 9 * DAY));
    const late = await give(2);
    const soon = await give(1);
    const gone = await give(7);
    const expire = (id: string, days: number) => pool.execute('UPDATE law_message_credit_grants SET expires_at = ? WHERE grant_id = ?', [new Date(Date.now() + days * DAY), id]);
    await Promise.all([expire(late, 60), expire(soon, 5), expire(gone, -1)]);
    const before = await readMessageCredits(pool, unit, zone);
    expect([before.balance, before.nextExpiry?.amount]).toEqual([6, 1]);
    expect(before.entries.find((entry) => entry.kind === 'expired')?.amount).toBe(7);
    for (let index = 0; index < 4; index += 1) await send(randomUUID());
    expect(await Promise.all([soon, late, courtesy, gone].map(remaining))).toEqual([0, 0, 2, 7]);
    expect((await readMessageCredits(pool, unit, zone)).nextExpiry).toBeNull();
    await send(randomUUID());
    await send(randomUUID());
    await expect(send(randomUUID())).rejects.toMatchObject({ code: 'no_credit' });
    expect(await canSendNow(pool, { ...unit, ...member }, whatsapp)).toBe(false);
  });

  it('a compra devolvida perde só o que restava, uma vez, e só na unidade dela', async () => {
    const secret = 'segredo-de-teste-com-mais-de-trinta-e-dois-bytes';
    const issuer = 'https://cloud.synthetic.test';
    const app = Fastify();
    registerMessageCreditIngestRoute(app, pool, { secret, issuer, nonces: memoryInternalNonceRegistry() });
    const call = async (content: object, to = unit) => {
      const payload = Buffer.from(JSON.stringify(content)).toString('base64');
      const body = { issuer, unit: `${to.organizationId}/${to.unitId}`, payload };
      const [timestamp, nonce] = [String(Date.now()), randomUUID()];
      const response = await app.inject({ method: 'POST', url: MESSAGE_CREDITS_PATH, payload: body, headers: { 'x-fokus-timestamp': timestamp, 'x-fokus-nonce': nonce, 'x-fokus-signature': messageCreditsSignature(secret, timestamp, nonce, body) } });
      return response.json() as { balance: number; granted: number; revoked: Record<string, number> };
    };
    const id = 'LMC-01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const grants = [{ id, amount: 5, origin: 'top_up', granted_at: Date.now(), expires_at: Date.now() + 365 * DAY }];
    expect(await call({ grants })).toEqual({ balance: 5, granted: 5, revoked: {} });
    const delivery = randomUUID();
    await send(delivery);
    await send(randomUUID());
    expect((await call({ grants: [], revocations: [id] }, other)).revoked).toEqual({});
    // Dois pedidos ao mesmo tempo e um envio no meio: a soma do que saiu com o que voltou é sempre o comprado.
    const [first, second, sending] = await Promise.all([call({ grants: [], revocations: [id] }), call({ grants, revocations: [id] }), send(randomUUID()).then(() => 1, () => 0)]);
    expect(first.revoked).toEqual(second.revoked);
    expect(first.revoked[id]! + 2 + sending).toBe(5);
    expect([await balance(), (await readMessageCredits(pool, unit, zone)).entries.find((entry) => entry.kind === 'refund')?.amount]).toEqual([0, first.revoked[id]]);
    // A mensagem que falha depois devolve o crédito dela, que não foi devolvido em dinheiro; a resposta ao Cloud não muda.
    await refundCredit(pool, unit, delivery);
    expect(await call({ grants: [], revocations: [id] })).toMatchObject({ balance: 1, revoked: first.revoked });
    await app.close();
  });

  it('o resumo do dia só sai pelo WhatsApp com saldo, e sem saldo não gasta tentativa', async () => {
    const person = ['https://cloud.synthetic.test', 'server-synthetic'];
    await pool.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, enabled, verified_at)
      VALUES ('synthetic-org', 'synthetic-unit', ?, ?, 'whatsapp', '5573900000000', TRUE, CURRENT_TIMESTAMP(3))`, person);
    for (const type of ['test', 'tasks']) await pool.execute(`INSERT INTO law_notice_preferences (issuer, subject, organization_id, unit_id, notice_type, channel, frequency)
      VALUES (?, ?, 'synthetic-org', 'synthetic-unit', ?, 'whatsapp', ?) ON DUPLICATE KEY UPDATE frequency = VALUES(frequency)`, [...person, type, type === 'tasks' ? 'off' : 'digest']);
    const authorization = { resolve: async () => ({ role: 'server', roles: ['server'], moduleEnabled: true, permissions: [], policies: {}, substitute: false }) } as unknown as AuthorizationService;
    await new NoticeService(pool, authorization).sendTest({ issuer: person[0]!, subject: person[1]!, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(),
      mfaVerifiedAt: Date.now(), mfaMethods: ['totp'], tenant: unit });
    const [[row]] = await pool.execute<Array<RowDataPacket & { zone: string }>>(`SELECT time_zone AS zone FROM law_units WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit'`);
    const run = () => new NoticeDispatcher(pool, authorization, { whatsapp }).runDigest(row!.zone);
    const deliveries = async () => (await pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_message_deliveries WHERE channel = 'whatsapp' AND subject = 'server-synthetic'`))[0].length;
    expect(await run()).toEqual({ sent: 0, simulated: 0, failed: 0, skipped: 1 });
    expect(await deliveries()).toBe(0);
    await give(1);
    expect(await run()).toMatchObject({ sent: 1, failed: 0 });
    expect([sent, await balance()]).toEqual([['5573900000000'], 0]);
  });

  it('devolve o crédito da entrega que falhou sem devolução ou ficou pelo meio, e só dela', async () => {
    await give(4);
    const states: Array<[string, string]> = [['failed', 'CURRENT_TIMESTAMP(3)'], ['queued', 'CURRENT_TIMESTAMP(3) - INTERVAL 25 HOUR'], ['queued', 'CURRENT_TIMESTAMP(3)'], ['sent', 'CURRENT_TIMESTAMP(3) - INTERVAL 25 HOUR']];
    for (const [index, [status, claimed]] of states.entries()) {
      const delivery = randomUUID();
      await pool.execute(`INSERT INTO law_message_deliveries (delivery_id, organization_id, unit_id, space_id, issuer, subject, channel, notification_key, status, claimed_at)
        VALUES (?, 'synthetic-org', 'synthetic-unit', '', 'https://cloud.synthetic.test', 'server-synthetic', 'whatsapp', ?, ?, ${claimed})`, [delivery, `credito-${index}`, status]);
      await send(delivery);
    }
    expect(await balance()).toBe(0);
    expect(await refundUnsent(pool)).toBe(2);
    expect([await balance(), await refundUnsent(pool)]).toEqual([2, 0]);
  });
});
