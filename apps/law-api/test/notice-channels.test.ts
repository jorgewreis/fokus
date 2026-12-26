import { describe, expect, it } from 'vitest';
import { createSimulatedAdapter, createWhatsAppAdapter, deliversNotices } from '../src/channels.js';
import { describeChannels } from '../src/messages.js';

const contacts = [{ channel: 'email', address: 'pessoa@example.test', enabled: 1, verified: 1 }, { channel: 'whatsapp', address: '5573900000000', enabled: 1, verified: 1 }] as const;
const stateOf = (adapters: Parameters<typeof describeChannels>[0]) => Object.fromEntries(describeChannels(adapters, [...contacts], {}).map((item) => [item.channel, item.state]));

describe('canais que conseguem mandar aviso', () => {
  it('mostra como não configurado o canal sem serviço', () => {
    expect(stateOf({})).toEqual({ email: 'not_configured', telegram: 'not_configured', whatsapp: 'not_configured' });
    expect(stateOf({ email: createSimulatedAdapter('email'), telegram: createSimulatedAdapter('telegram') }))
      .toEqual({ email: 'ready', telegram: 'no_contact', whatsapp: 'not_configured' });
  });
  it('só libera o WhatsApp quando há modelo de mensagem aprovado', () => {
    const credentials = { phoneNumberId: '1', accessToken: 'sintetico' };
    expect(deliversNotices({ whatsapp: createWhatsAppAdapter(credentials) }, 'whatsapp')).toBe(false);
    expect(deliversNotices({ whatsapp: createWhatsAppAdapter({ ...credentials, templateName: 'aviso' }) }, 'whatsapp')).toBe(true);
    expect(stateOf({ whatsapp: createWhatsAppAdapter(credentials) }).whatsapp).toBe('not_configured');
  });
});
