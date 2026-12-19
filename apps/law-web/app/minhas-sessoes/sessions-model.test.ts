import { describe, expect, it } from 'vitest';
import { deviceLabel, orderSessions, revokedText, type SessionItem } from './sessions-model';

const item = (id: string, startedAt: string, current = false): SessionItem => ({
  id, current, unitName: 'Unidade', client: null, ip: '203.0.x.x', startedAt, lastSeenAt: startedAt, expiresAt: null,
});

describe('Minhas sessões (REI-845)', () => {
  it('põe a atual primeiro e as demais da mais nova para a mais antiga', () => {
    const ordered = orderSessions([item('a', '2026-12-10T10:00:00Z'), item('b', '2026-12-16T10:00:00Z'), item('c', '2026-12-01T10:00:00Z', true)]);
    expect(ordered.map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
  });

  it('não mostra cliente vazio e conta as encerradas', () => {
    expect(deviceLabel(item('a', '2026-12-10T10:00:00Z'))).toBe('Navegador não identificado');
    expect(revokedText(0)).toBe('Não havia outras sessões abertas.');
    expect(revokedText(1)).toBe('A outra sessão foi encerrada.');
    expect(revokedText(3)).toBe('3 sessões foram encerradas.');
  });
});
