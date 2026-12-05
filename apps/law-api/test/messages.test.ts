import { describe, expect, it } from 'vitest';
import { composeEmailSummary, composeMessage } from '../src/messages.js';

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
