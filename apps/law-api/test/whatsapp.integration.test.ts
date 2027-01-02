import type { LawSession } from '@fokus/auth';
import Fastify, { type FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthorizationService, AuthorizationSnapshot } from '../src/authorization.js';
import { ChannelError, type ChannelAdapter, type OutgoingMessage } from '../src/channels.js';
import { createLawDatabase } from '../src/database.js';
import { canSendNow, readMessageCredits, refundUnsent, sendWithCredit } from '../src/message-credits.js';
import { claimDelivery, channelStates, recordDelivery } from '../src/messages.js';
import { registerErrorBoundary } from '../src/observability.js';
import { FixedWindowLimiter } from '../src/rate-limit.js';
import { NoticeDispatcher, NoticeService } from '../src/system-notices.js';
import { zonedDay, zonedWallInstant } from '../src/unit-time-zone.js';
import { checkWhatsAppTemplate, deleteExpiredWhatsAppLinks, deleteFormerMemberNumbers, noticeLowCredits, WhatsAppService, type WhatsAppConfig } from '../src/whatsapp.js';
import { registerWhatsAppWebhook, whatsAppSignature } from '../src/whatsapp-webhook.js';

const enabled = process.env.LAW_MYSQL_INTEGRATION === '1';
if (enabled && (process.env.LAW_DATABASE_HOST !== '127.0.0.1'
  || process.env.LAW_DATABASE_NAME !== 'fokus_law_test' || process.env.LAW_DATABASE_USER !== 'fokus_law_test'
  || !process.env.LAW_TEST_RUN_ID?.startsWith('rei517-'))) {
  throw new Error('WhatsApp integration requires the isolated official MySQL runner.');
}
const integration = enabled ? describe : describe.skip;
const config: WhatsAppConfig = { number: '557300000000', phoneNumberId: '111', accountId: '222', accessToken: 'token-ficticio', templateName: 'aviso', appSecret: 'segredo-do-app-ficticio', verifyToken: 'codigo-de-verificacao' };
const sessionFor = (subject: string, unitId = 'synthetic-unit'): LawSession => ({
  issuer: 'https://cloud.synthetic.test', subject, cpfHash: 'a'.repeat(64), issuedAt: Date.now(), authenticatedAt: Date.now(), mfaVerifiedAt: Date.now(),
  mfaMethods: ['totp'], tenant: { organizationId: 'synthetic-org', unitId },
});
const snapshot = (permissions: string[]) => ({ role: 'lead', roles: ['lead'], moduleEnabled: true, permissions, policies: {}, substitute: false }) as unknown as AuthorizationSnapshot;
const chief = snapshot(['process.alerts.manage']);
const server = snapshot([]);
const unit = { organizationId: 'synthetic-org', unitId: 'synthetic-unit' };
const PHONE = '5573911112222';

integration('avisos pelo WhatsApp no MySQL isolado (Jorge, 01/01/2027)', { timeout: 30_000 }, () => {
  let pool: Pool;
  let app: FastifyInstance;
  let now = Date.now();
  let grants = 0;
  const service = (own: WhatsAppConfig | null = config) => new WhatsAppService(pool, { config: own, perMember: new FixedWindowLimiter({ max: 3, windowMs: 86_400_000 }, () => now), now: () => now });
  const person = sessionFor('server-synthetic');
  const lead = sessionFor('lead-synthetic');
  const post = (body: unknown, signature?: string) => {
    const payload = JSON.stringify(body);
    return app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload, headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature ?? whatsAppSignature(config.appSecret, Buffer.from(payload)) } });
  };
  const event = (value: object, field = 'messages') => ({ object: 'whatsapp_business_account', entry: [{ id: '222', changes: [{ field, value: { metadata: { phone_number_id: '111' }, ...value } }] }] });
  const says = (body: string, sender: object = { from: PHONE, from_user_id: 'BR.123' }) => event({ messages: [{ ...sender, type: 'text', text: { body } }] });
  const textOf = (link: string | null) => new URL(link!).searchParams.get('text')!;
  const give = (amount: number) => pool.execute(`INSERT INTO law_message_credit_grants (grant_id, organization_id, unit_id, origin, granted, remaining, granted_at) VALUES (?, 'synthetic-org', 'synthetic-unit', 'courtesy', ?, ?, CURRENT_TIMESTAMP(3))`,
    [`LMC-9${String(grants += 1).padStart(25, '0')}`, amount, amount]);
  const approve = () => pool.query('REPLACE INTO law_whatsapp_state (state_id, approved_at) VALUES (1, CURRENT_TIMESTAMP(3))');
  const adapter = (sent: OutgoingMessage[]): ChannelAdapter => ({ channel: 'whatsapp', simulated: false, async send(message) { sent.push(message); return { providerMessageId: 'wamid.1' }; } });
  const member = { ...unit, issuer: person.issuer, subject: person.subject };
  const may = () => canSendNow(pool, member, adapter([]));

  beforeAll(async () => {
    pool = createLawDatabase({ host: process.env.LAW_DATABASE_HOST!, port: Number(process.env.LAW_DATABASE_PORT),
      database: process.env.LAW_DATABASE_NAME!, user: process.env.LAW_DATABASE_USER!, password: process.env.LAW_DATABASE_PASSWORD! });
    app = Fastify();
    registerErrorBoundary(app);
    registerWhatsAppWebhook(app, pool, config, () => now);
    await app.ready();
  }, 60_000);
  beforeEach(async () => {
    now = Date.now();
    for (const table of ['law_message_credit_uses', 'law_message_credit_grants', 'law_whatsapp_links', 'law_whatsapp_members', 'law_whatsapp_settings', 'law_whatsapp_state']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM law_message_contacts WHERE channel = 'whatsapp'");
    await pool.query("DELETE FROM law_message_deliveries WHERE channel = 'whatsapp'");
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('a pessoa conecta o número com a mensagem pronta, e SAIR para o envio', async () => {
    await expect(service().connect(person, server)).rejects.toMatchObject({ code: 'whatsapp_disabled' });
    await service().configure(lead, chief, { enabled: true, dailyLimit: 5 });
    const asked = await service().connect(person, server);
    expect(asked).toMatchObject({ available: true, connected: null, unit: { enabled: true, canManage: false } });
    expect(asked.link).toMatch(/^https:\/\/wa\.me\/557300000000\?text=/);
    const [stored] = await pool.query<RowDataPacket[]>('SELECT * FROM law_whatsapp_links');
    expect(JSON.stringify(stored)).not.toContain(/FOKUS-(\w+)/.exec(textOf(asked.link))![1]);

    expect((await post(says(textOf(asked.link)))).json()).toEqual({ received: true });
    expect(await service().view(person, server)).toMatchObject({ connected: '***2222', pending: null, link: null });
    // O código vale uma vez: repetido por outro número, nada muda.
    await post(says(textOf(asked.link), { from: '5573933334444' }));
    expect((await service().view(person, server)).connected).toBe('***2222');
    expect((await service().view(lead, chief)).connected).toBeNull();

    await post(says('Sair, obrigado'));
    // Um pedido antigo, que a Meta repetiu depois da conexão, não vale.
    await post(says('SAIR', { from: PHONE, timestamp: String(Math.floor(Date.now() / 1000) - 600) }));
    expect((await service().view(person, server)).connected).toBe('***2222');
    // Passou a esconder o telefone: o pedido chega só com o identificador da Meta. O número é apagado, e não só desligado.
    await post(says(' sair. ', { from_user_id: 'BR.123' }));
    expect((await service().view(person, server)).connected).toBeNull();
    const [kept] = await pool.query<RowDataPacket[]>("SELECT 1 FROM law_message_contacts WHERE channel = 'whatsapp'");
    expect(kept).toHaveLength(0);
    const [audits] = await pool.execute<Array<RowDataPacket & { data: unknown }>>("SELECT event_data AS data FROM law_audit_events WHERE action_code = 'message.whatsapp.connected' AND actor_subject = 'server-synthetic'");
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain('2222');
  });

  it('código vencido ou errado não conecta, e quem esconde o telefone é reconhecido pelo identificador da Meta', async () => {
    await service().configure(lead, chief, { enabled: true, dailyLimit: 5 });
    const first = await service().connect(person, server);
    now += 15 * 60_000 + 1;
    await post(says(textOf(first.link)));
    expect((await service().view(person, server)).connected).toBeNull();
    expect(await deleteExpiredWhatsAppLinks(pool, now)).toBe(1);
    const second = await service().connect(person, server);
    await post(says('Código: FOKUS-AAAAAAAAAA'));
    expect((await service().view(person, server)).connected).toBeNull();
    await post(says(textOf(second.link).toLowerCase(), { from_user_id: 'BR.1349120865530274' }));
    expect((await service().view(person, server)).connected).toBe('***0274');
    expect(await service().disconnect(person, server)).toMatchObject({ connected: null });
    const [left] = await pool.query<RowDataPacket[]>("SELECT 1 FROM law_message_contacts WHERE channel = 'whatsapp'");
    expect(left).toHaveLength(0);
    await service().connect(person, server);
    const limited = service();
    for (let attempt = 0; attempt < 3; attempt += 1) await limited.connect(person, server);
    await expect(limited.connect(person, server)).rejects.toMatchObject({ code: 'whatsapp_link_limit' });
    expect(await limited.cancel(person, server)).toMatchObject({ pending: null });
  });

  it('só quem gerencia liga o canal; o suporte não conecta nem muda, e sem a conta da Meta nada existe', async () => {
    await expect(service().configure(person, server, { enabled: true, dailyLimit: 5 })).rejects.toThrow();
    await expect(service().configure({ ...lead, support: {} } as unknown as LawSession, chief, { enabled: true, dailyLimit: 5 })).rejects.toThrow();
    await expect(service(null).configure(lead, chief, { enabled: true, dailyLimit: 5 })).rejects.toMatchObject({ code: 'channel_unavailable' });
    expect(await service(null).view(lead, chief)).toMatchObject({ available: false, unit: { enabled: false } });
    await give(7);
    expect([(await service().view(lead, chief)).unit.balance, (await service().view(person, server)).unit.balance]).toEqual([7, 0]);
  });

  it('quem gerencia escolhe quem recebe, e quem fica de fora não conecta nem gasta crédito', async () => {
    const manage = (next: object) => service().configure(lead, chief, { enabled: true, dailyLimit: 5, ...next });
    await pool.query('REPLACE INTO law_whatsapp_state (state_id, approved_at) VALUES (1, CURRENT_TIMESTAMP(3))');
    await give(10);
    expect((await manage({})).unit.audience).toBe('all');
    const adapter = { channel: 'whatsapp', simulated: false, send: async () => ({ providerMessageId: 'm' }) } as never;
    const can = (session: LawSession) => canSendNow(pool, { ...unit, issuer: session.issuer, subject: session.subject }, adapter);
    expect([await can(person), await can(lead)]).toEqual([true, true]);

    await expect(manage({ audience: 'chosen' })).rejects.toMatchObject({ code: 'whatsapp_members_required' });
    await expect(manage({ audience: 'chosen', members: ['conta-de-outra-unidade'] })).rejects.toMatchObject({ code: 'whatsapp_member_unknown' });
    expect(await manage({ audience: 'chosen', members: [lead.subject] })).toMatchObject({ allowed: true, unit: { audience: 'chosen' } });
    expect([await can(person), await can(lead)]).toEqual([false, true]);
    expect((await service().view(person, server)).allowed).toBe(false);
    await expect(service().connect(person, server)).rejects.toMatchObject({ code: 'whatsapp_not_chosen' });
    expect((await channelStates(pool, person, { whatsapp: adapter })).find((state) => state.channel === 'whatsapp')?.state).toBe('not_configured');
    const people = await service().members(lead, chief);
    expect(people.filter((row) => row.chosen).map((row) => row.subject)).toEqual([lead.subject]);
    await expect(service().members(person, server)).rejects.toThrow();

    // Mudar só o limite não mexe na escolha; a volta para a equipe toda guarda a lista.
    expect((await manage({ dailyLimit: 2 })).unit).toMatchObject({ audience: 'chosen', dailyLimit: 2 });
    expect((await service().members(lead, chief)).filter((row) => row.chosen)).toHaveLength(1);
    await manage({ audience: 'all' });
    expect(await can(person)).toBe(true);
    await manage({ audience: 'chosen', members: [person.subject] });
    expect([await can(person), await can(lead)]).toEqual([true, false]);
    const [audits] = await pool.query<Array<RowDataPacket & { data: { added?: string[]; removed?: string[] } }>>("SELECT event_data AS data FROM law_audit_events WHERE action_code = 'unit.policy.whatsapp_changed' ORDER BY occurred_at DESC LIMIT 1");
    expect(audits[0]!.data).toMatchObject({ added: [person.subject], removed: [lead.subject] });
    // Pediu o código antes de ficar de fora: a mensagem chega e o número não é guardado.
    const asked = await service().connect(person, server);
    await manage({ audience: 'chosen', members: [lead.subject] });
    await post(says(textOf(asked.link)));
    expect((await service().view(person, server)).connected).toBeNull();
    await manage({ audience: 'chosen', members: [person.subject] });
    // Acesso suspenso: some da lista de quem pode ser escolhido.
    await pool.execute("UPDATE law_user_unit_roles SET status = 'suspended' WHERE organization_id = ? AND unit_id = ? AND subject = ?", [unit.organizationId, unit.unitId, person.subject]);
    expect((await service().members(lead, chief)).some((row) => row.subject === person.subject)).toBe(false);
    await pool.execute("UPDATE law_user_unit_roles SET status = 'active' WHERE organization_id = ? AND unit_id = ? AND subject = ?", [unit.organizationId, unit.unitId, person.subject]);
    // Quem perde o acesso à unidade sai da lista.
    await pool.execute("UPDATE law_user_unit_assignments SET access_ends_at_ms = 1 WHERE organization_id = ? AND unit_id = ? AND subject = ?", [unit.organizationId, unit.unitId, person.subject]);
    await deleteFormerMemberNumbers(pool, Date.now());
    await pool.execute("UPDATE law_user_unit_assignments SET access_ends_at_ms = NULL WHERE organization_id = ? AND unit_id = ? AND subject = ?", [unit.organizationId, unit.unitId, person.subject]);
    expect((await service().members(lead, chief)).some((row) => row.chosen)).toBe(false);
  });

  it('a entrada da Meta exige a assinatura sobre os bytes recebidos e o número desta conta', async () => {
    await service().configure(lead, chief, { enabled: true, dailyLimit: 5 });
    const { link } = await service().connect(person, server);
    const body = says(textOf(link));
    expect((await post(body, 'sha256=' + '0'.repeat(64))).statusCode).toBe(401);
    expect((await post(body, '')).statusCode).toBe(401);
    expect((await post(body, whatsAppSignature('outro-segredo', Buffer.from(JSON.stringify(body))))).statusCode).toBe(401);
    const other = says(textOf(link));
    other.entry[0]!.changes[0]!.value.metadata.phone_number_id = '999';
    expect((await post(other)).statusCode).toBe(200);
    for (const odd of [null, {}, { entry: 'x' }, { entry: [null, { changes: [null, { field: 'messages' }] }] }, event({ messages: [null, { type: 'image' }], statuses: [null, {}] })]) expect((await post(odd)).statusCode).toBe(200);
    expect((await service().view(person, server)).connected).toBeNull();
    const verify = (query: string) => app.inject({ url: `/webhooks/whatsapp?${query}` });
    expect((await verify('hub.mode=subscribe&hub.verify_token=codigo-de-verificacao&hub.challenge=12345')).body).toBe('12345');
    expect((await verify('hub.mode=subscribe&hub.verify_token=errado&hub.challenge=12345')).statusCode).toBe(403);
    expect((await verify('hub.mode=subscribe&hub.verify_token=codigo-de-verificacao&hub.challenge=%3Cscript%3E')).statusCode).toBe(403);
  });

  it('só envia com canal ligado, saldo, modelo aprovado e dentro do limite da pessoa', async () => {
    expect(await may()).toBe(false);
    await service().configure(lead, chief, { enabled: true, dailyLimit: 2 });
    await give(10);
    expect(await may()).toBe(false);
    await approve();
    expect(await may()).toBe(true);
    for (let index = 0; index < 2; index += 1) await pool.execute(`INSERT INTO law_message_deliveries (delivery_id, organization_id, unit_id, space_id, issuer, subject, channel, notification_key, status, claimed_at)
      VALUES (?, 'synthetic-org', 'synthetic-unit', '', ?, ?, 'whatsapp', ?, 'sent', CURRENT_TIMESTAMP(3))`, [randomUUID(), person.issuer, person.subject, `limite-${index}`]);
    expect(await may()).toBe(false);
    expect(await canSendNow(pool, { ...member, subject: lead.subject }, adapter([]))).toBe(true);
    // O resumo diário tem lugar próprio: não conta no limite, e quem o recebe guarda a vaga dele.
    await pool.query("UPDATE law_message_deliveries SET notification_key = 'notice-digest:2027-01-01' WHERE notification_key = 'limite-0'");
    expect([await may(), await canSendNow(pool, member, adapter([]), 1)]).toEqual([true, false]);
    await pool.query("UPDATE law_message_deliveries SET created_at = CURRENT_TIMESTAMP(3) - INTERVAL 25 HOUR WHERE channel = 'whatsapp'");
    expect(await may()).toBe(true);
    await pool.query('UPDATE law_whatsapp_state SET approved_at = CURRENT_TIMESTAMP(3) - INTERVAL 25 HOUR');
    expect(await may()).toBe(false);
  });

  it('a falha informada depois devolve o crédito uma vez, mesmo que chegue antes do registro do envio', async () => {
    await give(3);
    const delivery = randomUUID();
    await pool.execute(`INSERT INTO law_message_deliveries (delivery_id, organization_id, unit_id, space_id, issuer, subject, channel, notification_key, status, claimed_at)
      VALUES (?, 'synthetic-org', 'synthetic-unit', '', ?, ?, 'whatsapp', 'falha', 'queued', CURRENT_TIMESTAMP(3))`, [delivery, person.issuer, person.subject]);
    await sendWithCredit(pool, unit, 'whatsapp', delivery, () => adapter([]).send({ to: PHONE, text: 'x', reference: delivery }));
    const failed = event({ statuses: [{ status: 'failed', biz_opaque_callback_data: delivery, errors: [{ code: 131026, message: `Falha para ${PHONE}` }] }] });
    await post(failed);
    await recordDelivery(pool, { ...member, spaceId: '' }, delivery, 'sent', 'wamid.1', null);
    await post(failed);
    const [[row]] = await pool.execute<Array<RowDataPacket & { status: string; code: string; attempts: number }>>('SELECT status, failure_code AS code, attempts FROM law_message_deliveries WHERE delivery_id = ?', [delivery]);
    expect(row).toMatchObject({ status: 'failed', code: 'wa_131026', attempts: 5 });
    expect((await readMessageCredits(pool, unit, 'America/Bahia')).balance).toBe(3);
  });

  it('sem resposta da Meta, não manda de novo nem devolve: espera a situação dela, ou 24 horas', async () => {
    await give(3);
    const balance = async () => (await readMessageCredits(pool, unit, 'America/Bahia')).balance;
    const lost = async (key: string) => {
      const scope = { ...member, spaceId: '' };
      const id = (await claimDelivery(pool, scope, 'whatsapp', key))!;
      await expect(sendWithCredit(pool, unit, 'whatsapp', id, async () => { throw new ChannelError('whatsapp', 'uncertain'); })).rejects.toThrow();
      await recordDelivery(pool, scope, id, 'failed', null, 'uncertain');
      expect(await claimDelivery(pool, scope, 'whatsapp', key)).toBeNull();
      return id;
    };
    const [arrived, refused, silent] = [await lost('chegou'), await lost('recusada'), await lost('sem-noticia')];
    await refundUnsent(pool);
    expect(await balance()).toBe(0);
    // A confirmação pode chegar antes de o envio terminar por falta de resposta: vale ela.
    await give(1);
    const early = (await claimDelivery(pool, { ...member, spaceId: '' }, 'whatsapp', 'confirmada-antes'))!;
    await expect(sendWithCredit(pool, unit, 'whatsapp', early, async () => { await post(event({ statuses: [{ status: 'sent', biz_opaque_callback_data: early }] })); throw new ChannelError('whatsapp', 'uncertain'); })).rejects.toThrow();
    await recordDelivery(pool, { ...member, spaceId: '' }, early, 'failed', null, 'uncertain');
    const [first] = await pool.execute<Array<RowDataPacket & { status: string }>>('SELECT status FROM law_message_deliveries WHERE delivery_id = ?', [early]);
    expect(first[0]!.status).toBe('sent');
    await post(event({ statuses: [{ status: 'delivered', biz_opaque_callback_data: arrived }, { status: 'failed', biz_opaque_callback_data: refused, errors: [{ code: 131049 }] }] }));
    expect(await balance()).toBe(1);
    await pool.execute('UPDATE law_message_deliveries SET finished_at = CURRENT_TIMESTAMP(3) - INTERVAL 25 HOUR WHERE delivery_id IN (?, ?)', [arrived, silent]);
    await refundUnsent(pool);
    expect(await balance()).toBe(2);
    const [rows] = await pool.execute<Array<RowDataPacket & { status: string }>>('SELECT status FROM law_message_deliveries WHERE delivery_id = ?', [arrived]);
    expect(rows[0]!.status).toBe('sent');
  });

  it('apaga o número de quem perdeu o acesso à unidade', async () => {
    const contact = (subject: string) => pool.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, enabled, verified_at) VALUES ('synthetic-org', 'synthetic-unit', ?, ?, 'whatsapp', ?, TRUE, CURRENT_TIMESTAMP(3))`, [person.issuer, subject, PHONE]);
    await contact(person.subject);
    await contact('saiu-da-unidade');
    expect(await deleteFormerMemberNumbers(pool, Date.now())).toBe(1);
    expect((await service().view(person, server)).connected).toBe('***2222');
  });

  it('suspende o envio quando a Meta cobra como propaganda ou muda o modelo, e volta sozinho quando ele está certo', async () => {
    await service().configure(lead, chief, { enabled: true, dailyLimit: 5 });
    await give(5);
    const answer = (status: string, category: string, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ data: [{ name: 'aviso', language: 'en_US', status: 'APPROVED', category: 'UTILITY' }, { name: 'aviso', language: 'pt_BR', status, category }] }) });
    expect(await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'))).toBe('ready');
    expect(await may()).toBe(true);
    expect(await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'MARKETING'))).toBe('paused');
    expect(await may()).toBe(false);
    expect(await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY', false))).toBe('unknown');
    expect(await may()).toBe(false);
    expect(await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'))).toBe('ready');
    expect(await may()).toBe(true);
    expect(await checkWhatsAppTemplate(pool, config, answer('PAUSED', 'UTILITY'))).toBe('paused');
    // A cobrança como propaganda vale mais que a pausa em curso: a aprovação seguinte não a desfaz.
    await post(event({ statuses: [{ status: 'sent', pricing: { category: 'marketing' } }] }));
    await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'));
    expect(await may()).toBe(false);
    await pool.query('UPDATE law_whatsapp_state SET paused_at = paused_at - INTERVAL 25 HOUR');
    await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'));

    await post(event({ statuses: [{ status: 'sent', pricing: { category: 'utility' } }, { status: 'sent', timestamp: String(Math.floor(Date.now() / 1000) - 90_000), pricing: { category: 'marketing' } }] }));
    expect(await may()).toBe(true);
    await post(event({ statuses: [{ status: 'sent', pricing: { category: 'marketing' } }] }));
    await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'));
    expect(await may()).toBe(false);
    await pool.query('UPDATE law_whatsapp_state SET paused_at = paused_at - INTERVAL 25 HOUR');
    await checkWhatsAppTemplate(pool, config, answer('APPROVED', 'UTILITY'));
    expect(await may()).toBe(true);
  });

  it('manda um resumo só por dia, e avisa a chefia quando o saldo está no fim e quando acaba', async () => {
    await service().configure(lead, chief, { enabled: true, dailyLimit: 5 });
    await approve();
    await give(10);
    await pool.execute(`INSERT INTO law_message_contacts (organization_id, unit_id, issuer, subject, channel, address, enabled, verified_at) VALUES ('synthetic-org', 'synthetic-unit', ?, ?, 'whatsapp', ?, TRUE, CURRENT_TIMESTAMP(3))`, [person.issuer, person.subject, PHONE]);
    await pool.query("DELETE FROM law_notice_preferences WHERE channel = 'whatsapp'");
    const authorization = { resolve: async (session: LawSession) => (session.subject === 'lead-synthetic' ? chief : server) } as unknown as AuthorizationService;
    await new NoticeService(pool, authorization).sendTest(person);
    const [[zone]] = await pool.execute<Array<RowDataPacket & { zone: string }>>("SELECT time_zone AS zone FROM law_units WHERE organization_id = 'synthetic-org' AND unit_id = 'synthetic-unit'");
    const sent: OutgoingMessage[] = [];
    const dispatcher = new NoticeDispatcher(pool, authorization, { whatsapp: adapter(sent) });
    // Às 07:00 o modelo estava suspenso. O resumo sai na tentativa seguinte, uma vez, e nada é tentado depois do meio-dia.
    const at = (hour: number) => new Date(zonedWallInstant(zonedDay(new Date(Date.now() + 86_400_000), zone!.zone), hour, 0, zone!.zone));
    await pool.query("UPDATE law_system_notices SET created_at = ? WHERE recipient_subject = 'server-synthetic' AND notice_type = 'test'", [at(6)]);
    await pool.query('UPDATE law_whatsapp_state SET paused_at = CURRENT_TIMESTAMP(3)');
    await dispatcher.runDigest(zone!.zone, at(7));
    expect(sent).toHaveLength(0);
    await approve();
    await dispatcher.retryWhatsAppDigest(zone!.zone, at(13));
    expect(sent).toHaveLength(0);
    await dispatcher.retryWhatsAppDigest(zone!.zone, at(8));
    await dispatcher.retryWhatsAppDigest(zone!.zone, at(9));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: PHONE });
    expect(sent[0]!.reference).toMatch(/^[0-9a-f-]{36}$/);

    // Sem nada a dizer, a pessoa não é lida de novo nas tentativas seguintes.
    await pool.query("UPDATE law_system_notices SET read_at = CURRENT_TIMESTAMP(3) WHERE recipient_subject = 'server-synthetic'");
    await pool.query("DELETE FROM law_message_deliveries WHERE channel = 'whatsapp'");
    await dispatcher.retryWhatsAppDigest(zone!.zone, at(8));
    await pool.query("UPDATE law_system_notices SET read_at = NULL WHERE recipient_subject = 'server-synthetic' AND notice_type = 'test'");
    await dispatcher.retryWhatsAppDigest(zone!.zone, at(9));
    expect(sent).toHaveLength(1);

    expect(await noticeLowCredits(pool, authorization)).toBe(0);
    await pool.query('UPDATE law_message_credit_grants SET remaining = 2');
    expect([await noticeLowCredits(pool, authorization), await noticeLowCredits(pool, authorization)]).toEqual([1, 0]);
    await pool.query('UPDATE law_message_credit_grants SET remaining = 0');
    expect(await noticeLowCredits(pool, authorization)).toBe(1);
    const [empty] = await pool.query<Array<RowDataPacket & { title: string }>>("SELECT title FROM law_system_notices WHERE dedupe_key LIKE 'credits:empty:%'");
    expect(empty.map((row) => row.title)).toEqual(['Os créditos do WhatsApp da unidade acabaram. Os avisos continuam no sino e no e-mail.']);
    // Só crédito vencido é saldo zero; a compra devolvida não serve de medida para o aviso.
    await pool.query('UPDATE law_message_credit_grants SET remaining = granted, expires_at = CURRENT_TIMESTAMP(3) - INTERVAL 1 DAY');
    expect([await noticeLowCredits(pool, authorization), (await service().view(lead, chief)).unit.balance]).toEqual([0, 0]);
    await pool.query('UPDATE law_message_credit_grants SET revoked = 0, revoked_at = CURRENT_TIMESTAMP(3)');
    await pool.query("DELETE FROM law_system_notices WHERE notice_type = 'message_credits' AND dedupe_key LIKE 'credits:empty:%'");
    expect(await noticeLowCredits(pool, authorization)).toBe(0);
    const [titles] = await pool.query<Array<RowDataPacket & { title: string; who: string }>>("SELECT title, recipient_subject AS who FROM law_system_notices WHERE notice_type = 'message_credits' ORDER BY title");
    expect(titles.map((row) => [row.who, row.title])).toEqual([['lead-synthetic', 'Restam 2 créditos do WhatsApp da unidade.']]);
  });
});
