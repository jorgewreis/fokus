import { describe, expect, it } from 'vitest';
import { composeEmailSummary, composeMessage, describeChannels, maskAddress, planMessages } from '../src/messages.js';

describe('external message texts', () => {
  it('names process, defendant, pending document and system', () => {
    expect(composeMessage({ type: 'signature', title: 'Minutar ofício', cnj: '0000004-44.2099.8.00.0001' },
      'Pessoa\nInventada', 'Sistema externo X')).toBe(['Fokus Law · aguardando assinatura', 'Processo: 0000004-44.2099.8.00.0001',
      'Réu: Pessoa Inventada', 'Documento pendente: Minutar ofício', 'Sistema: Sistema externo X'].join('\n'));
  });

  it('keeps the e-mail summary to counts', () => {
    const summary = composeEmailSummary([{ type: 'overdue' }, { type: 'signature' }, { type: 'signature' }])!;
    expect(summary.body).toBe('1 tarefa vencida\n2 aguardam assinatura\n\nAbra o sistema para ver os itens.');
    expect(composeEmailSummary([])).toBeNull();
  });
});

describe('planned deliveries', () => {
  const preview = {
    email: { subject: 'Fokus Law · resumo do dia', body: '1 tarefa vencida' },
    messages: [{ key: 'overdue:t1:x', text: 'Fokus Law · tarefa vencida' }, { key: 'signature:s1', text: 'texto' }],
  };

  it('sends one summary per distinct content and one text per notice on messengers', () => {
    const planned = planMessages(['email', 'telegram'], preview, '2026-12-06');
    expect(planned.filter((item) => item.channel === 'email')).toHaveLength(1);
    expect(planned.find((item) => item.channel === 'email')?.key).toMatch(/^summary:2026-12-06:[0-9a-f]{16}$/);
    expect(planned.filter((item) => item.channel === 'telegram').map((item) => item.key)).toEqual(['overdue:t1:x', 'signature:s1']);
  });

  it('changes the summary key when the counts change, so the same day gets a new summary', () => {
    const first = planMessages(['email'], preview, '2026-12-06')[0].key;
    const second = planMessages(['email'], { ...preview, email: { subject: preview.email.subject, body: '2 tarefas vencidas' } }, '2026-12-06')[0].key;
    expect(second).not.toBe(first);
  });

  it('sends one WhatsApp summary with the counts only, never a name or a process number', () => {
    const planned = planMessages(['whatsapp'], { email: { subject: 'x', body: '1 tarefa vencida\n2 prazos próximos\n\nAbra o sistema para ver os itens.' },
      messages: [{ key: 'k', text: 'Processo: 0000001-00.2026.8.05.0001\nRéu: Pessoa Sintética' }] }, '2027-01-02');
    expect(planned.map((message) => message.text)).toEqual(['1 tarefa vencida\n2 prazos próximos']);
  });

  it('plans nothing without unread notices', () => {
    expect(planMessages(['email', 'whatsapp'], { email: null, messages: [] }, '2026-12-06')).toEqual([]);
  });
});

describe('channel states', () => {
  const adapter = (channel: 'email' | 'telegram' | 'whatsapp') => ({ channel, simulated: false, async send() { return { providerMessageId: null }; } });
  it('masks the address', () => {
    expect(maskAddress('pessoa@exemplo.invalid')).toBe('p***@exemplo.invalid');
    expect(maskAddress('+5573900000000')).toBe('***0000');
  });
  it('tells which channels are off, lack a contact, are ready or failed', () => {
    const states = describeChannels({ email: adapter('email'), telegram: adapter('telegram') }, [
      { channel: 'email', address: 'pessoa@exemplo.invalid', enabled: 1, verified: 1 },
      { channel: 'telegram', address: '@pessoa', enabled: 1, verified: 0 },
    ], { email: 'provider_error' });
    expect(states.map((state) => [state.channel, state.state])).toEqual([['email', 'failed'], ['telegram', 'unverified'], ['whatsapp', 'not_configured']]);
    expect(states[0]).toMatchObject({ recipient: 'p***@exemplo.invalid', lastFailure: 'provider_error' });
    expect(describeChannels({ email: adapter('email') }, [], {})[0]).toMatchObject({ state: 'no_contact', recipient: null });
  });
});
