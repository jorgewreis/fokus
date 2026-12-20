import { describe, expect, it } from 'vitest';
import { bondLabel, revokeReasonProblem, validityLabel } from './access-lifecycle-model';

describe('ciclo de vida do acesso na tela de Usuários (REI-845)', () => {
  it('mostra o tipo de vínculo e a validade, destacando os próximos 30 dias', () => {
    expect(bondLabel('intern')).toBe('Estagiário');
    expect(bondLabel(null)).toBe('Não informado');
    expect(validityLabel(null, '2026-12-16')).toEqual({ text: 'Sem data de término', soon: false });
    expect(validityLabel('2027-06-30', '2026-12-16')).toEqual({ text: 'Até 30/06/2027', soon: false });
    expect(validityLabel('2026-12-23', '2026-12-16')).toEqual({ text: 'Até 23/12/2026 (faltam 7 dias)', soon: true });
    expect(validityLabel('2026-12-17', '2026-12-16').text).toBe('Até 17/12/2026 (falta 1 dia)');
    expect(validityLabel('2026-12-16', '2026-12-16').text).toBe('Vence hoje (16/12/2026)');
    expect(validityLabel('2026-12-10', '2026-12-16')).toEqual({ text: 'Venceu em 10/12/2026', soon: true });
  });

  it('exige motivo para encerrar as sessões de alguém', () => {
    expect(revokeReasonProblem('curto')).not.toBeNull();
    expect(revokeReasonProblem('Notebook do setor extraviado')).toBeNull();
  });
});
