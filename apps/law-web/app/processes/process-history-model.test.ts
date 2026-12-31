import { describe, expect, it } from 'vitest';
import { historyChangeLine, historyCountText } from './process-history-model';

describe('textos do histórico do processo (REI-858)', () => {
  it('conta eventos no plural', () => {
    expect(historyCountText(0)).toBe('0 eventos');
    expect(historyCountText(1)).toBe('1 evento');
    expect(historyCountText(3)).toBe('3 eventos');
  });

  it('formata antes e depois', () => {
    expect(historyChangeLine({ label: 'Classe', before: 'A', after: 'B' })).toBe('Classe: A → B');
    expect(historyChangeLine({ label: 'Situação', before: '—', after: 'Suspenso' })).toBe('Situação: Suspenso');
    expect(historyChangeLine({ label: 'Situação', before: 'Suspenso', after: '—' })).toBe('Situação: Suspenso → sem valor');
  });
});
