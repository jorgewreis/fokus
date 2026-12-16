import { describe, expect, it } from 'vitest';
import { consultationHealthInsight } from './consultation-health-model';

describe('texto do card de consultas externas (REI-853)', () => {
  it('explica fila vazia, pendências e ambiente sem fonte', () => {
    expect(consultationHealthInsight({
      available: true, pending: 0, running: 0, failed: 0, oldestPendingAt: null,
    })).toContain('em dia');
    expect(consultationHealthInsight({
      available: true, pending: 1, running: 2, failed: 3, oldestPendingAt: null,
    })).toBe('1 consulta na fila; 2 em execução; 3 consultas esgotadas.');
    expect(consultationHealthInsight({
      available: false, pending: 0, running: 0, failed: 0, oldestPendingAt: null,
    })).toContain('Nenhuma fonte externa');
  });
});
