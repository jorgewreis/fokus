import { describe, expect, it } from 'vitest';
import { ChannelError, createEmailAdapter, createSimulatedAdapter, createTelegramAdapter, createWhatsAppAdapter,
  readMessagingConfig } from '../src/channels.js';

// Destinos fictícios e transporte falso: nenhum teste toca a rede nem envia mensagem real.
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

describe('messaging adapters', () => {
  it('sends Telegram text to the registered chat and keeps the token out of errors', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const ok = createTelegramAdapter('TOKEN-FICTICIO', async (url, init) => {
      calls.push({ url, body: init.body });
      return reply(200, { ok: true, result: { message_id: 42 } });
    });
    await expect(ok.send({ to: '-100123', text: 'Fokus Law · teste' })).resolves.toEqual({ providerMessageId: '42' });
    expect(calls[0].url).toBe('https://api.telegram.org/botTOKEN-FICTICIO/sendMessage');
    expect(JSON.parse(calls[0].body)).toMatchObject({ chat_id: '-100123', text: 'Fokus Law · teste' });

    const failing = createTelegramAdapter('TOKEN-FICTICIO', async () => reply(401, { description: 'secret detail' }));
    const error = await failing.send({ to: '1', text: 'x' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChannelError);
    expect((error as ChannelError).code).toBe('http_401');
    expect((error as Error).message).not.toContain('TOKEN-FICTICIO');
  });

  it('sends WhatsApp text, or the text as the single parameter of an approved template', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return reply(200, { messages: [{ id: 'wamid.FICTICIO' }] });
    };
    const plain = createWhatsAppAdapter({ phoneNumberId: '1', accessToken: 't' }, fetchImpl);
    await expect(plain.send({ to: '5573900000000', text: 'linha 1\nlinha 2' })).resolves.toEqual({ providerMessageId: 'wamid.FICTICIO' });
    expect(bodies[0]).toEqual({ messaging_product: 'whatsapp', to: '5573900000000', type: 'text',
      text: { body: 'linha 1\nlinha 2', preview_url: false } });

    const template = createWhatsAppAdapter({ phoneNumberId: '1', accessToken: 't', templateName: 'aviso_fokus' }, fetchImpl);
    await template.send({ to: '5573900000000', text: 'linha 1\nlinha 2' });
    expect(bodies[1]).toMatchObject({ type: 'template', template: { name: 'aviso_fokus',
      components: [{ type: 'body', parameters: [{ type: 'text', text: 'linha 1 · linha 2' }] }] } });
  });

  it('sends to the WhatsApp user id when the phone is hidden, with the delivery reference, and tells only the number of a refusal', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    let status = 200;
    const adapter = createWhatsAppAdapter({ phoneNumberId: '1', accessToken: 'TOKEN-FICTICIO', templateName: 'aviso' }, async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return reply(status, status === 200 ? { messages: [{ id: 'wamid.1' }] } : { error: { code: 131026, message: 'Falha para 5573900000000' } });
    });
    await adapter.send({ to: 'BR.1349120865530274', text: `A\n\tB     C${'x'.repeat(700)}`, reference: 'entrega-1' });
    expect(bodies[0]).toMatchObject({ recipient: 'BR.1349120865530274', biz_opaque_callback_data: 'entrega-1' });
    expect(bodies[0]).not.toHaveProperty('to');
    const text = (bodies[0]!.template as { components: Array<{ parameters: Array<{ text: string }> }> }).components[0]!.parameters[0]!.text;
    expect(text).toMatch(/^A · B C/);
    expect(text).toHaveLength(600);
    status = 400;
    const error = await adapter.send({ to: '5573900000000', text: 'x' }).catch((caught: unknown) => caught) as ChannelError;
    expect(error.code).toBe('wa_131026');
    expect(error.message).not.toContain('5573900000000');
    await expect(createWhatsAppAdapter({ phoneNumberId: '1', accessToken: 't', templateName: 'aviso' }, async () => reply(502, {})).send({ to: '1', text: 'x' })).rejects.toMatchObject({ code: 'uncertain' });
    // Sem resposta, não se sabe se saiu; sem conexão, com certeza não.
    for (const [cause, code] of [[new DOMException('tempo', 'TimeoutError'), 'uncertain'], [new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }), 'uncertain'], [new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }), 'connection']] as const) {
      await expect(createWhatsAppAdapter({ phoneNumberId: '1', accessToken: 't', templateName: 'aviso' }, async () => { throw cause; }).send({ to: '1', text: 'x' })).rejects.toMatchObject({ code });
    }
  });

  it('reports e-mail transport failures as a stable code only', async () => {
    const adapter = createEmailAdapter(async () => { throw new Error('535 credenciais FICTÍCIAS'); });
    const error = await adapter.send({ to: 'a@example.test', text: 'x' }).catch((caught: unknown) => caught);
    expect((error as ChannelError).code).toBe('transport');
    expect((error as Error).message).not.toContain('FICTÍCIAS');
  });

  it('tells why an SMTP send failed with a stable code and no server text', async () => {
    const failWith = (props: Record<string, unknown>) => createEmailAdapter(async () => {
      throw Object.assign(new Error('detalhe FICTÍCIO do servidor'), props);
    }).send({ to: 'a@example.test', text: 'x' }).catch((caught: unknown) => caught as ChannelError);
    expect((await failWith({ code: 'EAUTH', responseCode: 535 })).code).toBe('smtp_auth');
    expect((await failWith({ code: 'ETIMEDOUT' })).code).toBe('smtp_timeout');
    expect((await failWith({ code: 'ECONNREFUSED' })).code).toBe('smtp_connection');
    expect((await failWith({ code: 'ESOCKET' })).code).toBe('smtp_connection');
    expect((await failWith({ code: 'EENVELOPE', responseCode: 550 })).code).toBe('smtp_recipient_rejected');
    expect((await failWith({ responseCode: 550 })).code).toBe('smtp_rejected');
    expect((await failWith({ responseCode: 452 })).code).toBe('smtp_452');
    const error = await failWith({ code: 'EAUTH' });
    expect(error.message).not.toContain('FICTÍCIO');
  });

  it('marks simulated deliveries as simulated', async () => {
    const adapter = createSimulatedAdapter('email');
    expect(adapter.simulated).toBe(true);
    expect((await adapter.send({ to: 'a@example.test', text: 'x' })).providerMessageId).toMatch(/^simulated:/);
  });
});

describe('messaging configuration', () => {
  it('is off by default and never builds adapters', () => {
    expect(readMessagingConfig({})).toMatchObject({ mode: 'off', adapters: {}, blockedReason: null });
  });

  it('simulated mode builds every channel without network', () => {
    const config = readMessagingConfig({ LAW_MESSAGING_MODE: 'simulated' });
    expect(Object.keys(config.adapters).sort()).toEqual(['email', 'telegram', 'whatsapp']);
    expect(Object.values(config.adapters).every((adapter) => adapter?.simulated)).toBe(true);
  });

  it('live mode builds the e-mail adapter from SMTP variables, without contacting the server', () => {
    const live = readMessagingConfig({ LAW_MESSAGING_MODE: 'live', LAW_MESSAGING_COURT_AUTHORIZATION: 'confirmed',
      SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'remetente@example.test', SMTP_PASSWORD: 'SENHA-FICTICIA',
      SMTP_FROM: 'Fokus Law <remetente@example.test>' });
    expect(Object.keys(live.adapters)).toEqual(['email']);
    expect(live.adapters.email?.simulated).toBe(false);
  });

  it('live mode accepts an optional Reply-To for the e-mail adapter', () => {
    const live = readMessagingConfig({ LAW_MESSAGING_MODE: 'live', LAW_MESSAGING_COURT_AUTHORIZATION: 'confirmed',
      SMTP_HOST: 'smtp.example.test', SMTP_PORT: '465', SMTP_PASSWORD: 'SENHA-FICTICIA',
      SMTP_FROM: 'Fokus Law <nao-responda@example.test>', SMTP_REPLY_TO: 'suporte@example.test' });
    expect(Object.keys(live.adapters)).toEqual(['email']);
    expect(live.adapters.email?.simulated).toBe(false);
  });

  it('live mode waits for the court authorization before any provider is used', () => {
    const blocked = readMessagingConfig({ LAW_MESSAGING_MODE: 'live', TELEGRAM_BOT_TOKEN: 'TOKEN-FICTICIO' });
    expect(blocked).toMatchObject({ mode: 'off', adapters: {}, blockedReason: 'court_authorization_unconfirmed' });
    const live = readMessagingConfig({ LAW_MESSAGING_MODE: 'live', LAW_MESSAGING_COURT_AUTHORIZATION: 'confirmed',
      TELEGRAM_BOT_TOKEN: 'TOKEN-FICTICIO' });
    expect(Object.keys(live.adapters)).toEqual(['telegram']);
    // O WhatsApp pede declaração própria: passa por outra empresa.
    const account = { LAW_MESSAGING_MODE: 'live', LAW_MESSAGING_COURT_AUTHORIZATION: 'confirmed', LAW_WHATSAPP_PHONE_NUMBER_ID: '1', LAW_WHATSAPP_ACCESS_TOKEN: 'TOKEN-FICTICIO' };
    expect(Object.keys(readMessagingConfig(account).adapters)).toEqual([]);
    expect(Object.keys(readMessagingConfig({ ...account, LAW_WHATSAPP_COURT_AUTHORIZATION: 'confirmed', LAW_WHATSAPP_ACCESS_TOKEN: '', WHATSAPP_ACCESS_TOKEN: 'TOKEN-FICTICIO' }).adapters)).toEqual([]);
    expect(Object.keys(readMessagingConfig({ ...account, LAW_WHATSAPP_COURT_AUTHORIZATION: 'confirmed' }).adapters)).toEqual(['whatsapp']);
  });

  it('refuses unknown modes', () => {
    expect(readMessagingConfig({ LAW_MESSAGING_MODE: 'yolo' })).toMatchObject({ mode: 'off', blockedReason: 'unknown_mode' });
  });
});
