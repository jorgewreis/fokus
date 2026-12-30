import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';

// REI-539. Adaptadores de envio. Nenhum adaptador grava texto em disco; o conteúdo segue só para o provedor.

export const MESSAGE_CHANNELS = ['email', 'telegram', 'whatsapp'] as const;
export type MessageChannel = typeof MESSAGE_CHANNELS[number];

export type OutgoingMessage = { to: string; subject?: string; text: string };
export type SendResult = { providerMessageId: string | null };

export interface ChannelAdapter {
  readonly channel: MessageChannel;
  /** True when nothing leaves the system: the delivery is recorded as simulated. */
  readonly simulated: boolean;
  /** Falso quando falta algo no provedor para o sistema iniciar a conversa (modelo aprovado do WhatsApp). */
  readonly noticeReady?: boolean;
  send(message: OutgoingMessage): Promise<SendResult>;
}

/** Failure without the provider's body or the credentials: only a short, stable code leaves the adapter. */
export class ChannelError extends Error {
  constructor(readonly channel: MessageChannel, readonly code: string) {
    super(`channel_${channel}_${code}`);
  }
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const TELEGRAM_API = 'https://api.telegram.org';
const WHATSAPP_API = 'https://graph.facebook.com/v21.0';

export function createSimulatedAdapter(channel: MessageChannel): ChannelAdapter {
  return { channel, simulated: true, async send() { return { providerMessageId: `simulated:${randomUUID()}` }; } };
}

/** `to` is the chat id the person registered; the bot token is in the URL path and never in an error. */
export function createTelegramAdapter(botToken: string, fetchImpl: Fetch = fetch as unknown as Fetch): ChannelAdapter {
  return {
    channel: 'telegram',
    simulated: false,
    async send({ to, text }) {
      const response = await fetchImpl(`${TELEGRAM_API}/bot${botToken}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: to, text, disable_web_page_preview: true }),
      });
      if (!response.ok) throw new ChannelError('telegram', `http_${response.status}`);
      const body = await response.json() as { ok?: boolean; result?: { message_id?: number } };
      if (!body.ok) throw new ChannelError('telegram', 'rejected');
      return { providerMessageId: body.result?.message_id === undefined ? null : String(body.result.message_id) };
    },
  };
}

/**
 * WhatsApp Cloud API. Mensagens iniciadas pelo sistema, fora da janela de conversa de 24 horas, exigem modelo
 * aprovado pela Meta: quando `templateName` é informado, o texto vai como único parâmetro desse modelo.
 */
export function createWhatsAppAdapter(options: { phoneNumberId: string; accessToken: string; templateName?: string },
  fetchImpl: Fetch = fetch as unknown as Fetch): ChannelAdapter {
  return {
    channel: 'whatsapp',
    simulated: false,
    noticeReady: Boolean(options.templateName),
    async send({ to, text }) {
      const message = options.templateName
        ? { type: 'template', template: { name: options.templateName, language: { code: 'pt_BR' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s*\n\s*/g, ' · ') }] }] } }
        : { type: 'text', text: { body: text, preview_url: false } };
      const response = await fetchImpl(`${WHATSAPP_API}/${options.phoneNumberId}/messages`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${options.accessToken}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', to, ...message }),
      });
      if (!response.ok) throw new ChannelError('whatsapp', `http_${response.status}`);
      const body = await response.json() as { messages?: { id?: string }[] };
      return { providerMessageId: body.messages?.[0]?.id ?? null };
    },
  };
}

/**
 * REI-692. Reduz a falha do transporte a um código curto e estável (nunca a mensagem do servidor, que pode trazer
 * endereço ou credencial). É o motivo que fica em `failure_code` e aparece ao usuário e à auditoria.
 */
export function classifyEmailFailure(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  const response = typeof error === 'object' && error !== null && 'responseCode' in error
    ? Number((error as { responseCode: unknown }).responseCode) : 0;
  if (code === 'EAUTH' || response === 535 || response === 534) return 'smtp_auth';
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') return 'smtp_timeout';
  if (code === 'ECONNREFUSED' || code === 'ECONNECTION' || code === 'ECONNRESET' || code === 'EDNS'
    || code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ESOCKET') return 'smtp_connection';
  if (code === 'ETLS' || code.startsWith('ERR_SSL') || code.startsWith('ERR_TLS') || code === 'DEPTH_ZERO_SELF_SIGNED_CERT') return 'smtp_tls';
  if (code === 'EENVELOPE') return 'smtp_recipient_rejected';
  if (response === 550 || response === 553 || response === 554) return 'smtp_rejected';
  if (response >= 400) return `smtp_${response}`;
  return 'transport';
}

/** E-mail depends on a transport (SMTP or API) that is still to be chosen: the caller supplies it. */
export function createEmailAdapter(transport: (message: { to: string; subject: string; text: string }) =>
  Promise<{ messageId?: string | null }>): ChannelAdapter {
  return {
    channel: 'email',
    simulated: false,
    async send({ to, subject, text }) {
      try {
        const result = await transport({ to, subject: subject ?? 'Fokus Law', text });
        return { providerMessageId: result.messageId ?? null };
      } catch (error) {
        throw new ChannelError('email', classifyEmailFailure(error));
      }
    },
  };
}

/** SMTP: servidor, porta, usuário e remetente vêm do ambiente; a senha só do ambiente, nunca do repositório. */
export function createSmtpTransport(options: { host: string; port: number; user?: string; password?: string }) {
  const transport = nodemailer.createTransport({
    host: options.host, port: options.port, secure: options.port === 465, requireTLS: options.port !== 465,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    auth: options.user ? { user: options.user, pass: options.password ?? '' } : undefined,
  });
  return async (message: { to: string; subject: string; text: string; from: string; replyTo?: string }) => {
    const info = await transport.sendMail(message);
    return { messageId: info.messageId ?? null };
  };
}

/**
 * O canal consegue mandar um aviso iniciado pelo sistema. O WhatsApp só aceita esse envio com modelo aprovado pela Meta: sem
 * ele, a mensagem fora da janela de 24 horas é recusada, então o canal conta como ainda inexistente.
 */
export const deliversNotices = (adapters: Partial<Record<MessageChannel, ChannelAdapter>>, channel: MessageChannel): boolean =>
  Boolean(adapters[channel]) && adapters[channel]!.noticeReady !== false;

export type MessagingMode = 'off' | 'simulated' | 'live';
export type MessagingConfig = { mode: MessagingMode; adapters: Partial<Record<MessageChannel, ChannelAdapter>>; blockedReason: string | null };

/**
 * Off by default. `simulated` records everything without network access, so tests can run with test destinations.
 * `live` needs the court's confirmation that its authorization covers messenger transmission (REI-539).
 */
export function readMessagingConfig(env: NodeJS.ProcessEnv, fetchImpl?: Fetch): MessagingConfig {
  const mode = (env.LAW_MESSAGING_MODE ?? 'off') as MessagingMode;
  if (mode === 'off') return { mode, adapters: {}, blockedReason: null };
  if (mode === 'simulated') {
    return { mode, blockedReason: null, adapters: Object.fromEntries(MESSAGE_CHANNELS.map((channel) =>
      [channel, createSimulatedAdapter(channel)])) };
  }
  if (mode !== 'live') return { mode: 'off', adapters: {}, blockedReason: 'unknown_mode' };
  if (env.LAW_MESSAGING_COURT_AUTHORIZATION !== 'confirmed') {
    return { mode: 'off', adapters: {}, blockedReason: 'court_authorization_unconfirmed' };
  }
  const adapters: Partial<Record<MessageChannel, ChannelAdapter>> = {};
  if (env.SMTP_HOST && env.SMTP_FROM) {
    const send = createSmtpTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT ?? 465),
      user: env.SMTP_USER, password: env.SMTP_PASSWORD });
    const from = env.SMTP_FROM;
    const replyTo = env.SMTP_REPLY_TO || undefined;
    adapters.email = createEmailAdapter((message) => send({ ...message, from, replyTo }));
  }
  if (env.TELEGRAM_BOT_TOKEN) adapters.telegram = createTelegramAdapter(env.TELEGRAM_BOT_TOKEN, fetchImpl);
  if (env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN) {
    adapters.whatsapp = createWhatsAppAdapter({
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, accessToken: env.WHATSAPP_ACCESS_TOKEN,
      templateName: env.WHATSAPP_TEMPLATE_NAME || undefined,
    }, fetchImpl);
  }
  return { mode, adapters, blockedReason: null };
}
