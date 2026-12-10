import { describe, expect, it } from 'vitest';
import type { LawTaskModelStageState } from '@fokus/contracts';
import { canGoBack, canGoForward, modelStageDelay, modelStageRows } from './model-stage-model';

const state = (current: number, overrides: Partial<LawTaskModelStageState> = {}): LawTaskModelStageState => ({
  stages: [
    { position: 1, name: 'Redigir', maximumDays: 3, notify: 'assignee', nature: 'common', requiresProof: false, transitions: [2] },
    { position: 2, name: 'Revisar', maximumDays: 2, notify: 'both', nature: 'common', requiresProof: false, transitions: [1, 3] },
    { position: 3, name: 'Assinar', maximumDays: 1, notify: 'lead', nature: 'signature', requiresProof: true, transitions: [0, 2] },
  ],
  current, enteredAt: '2026-12-07T15:00:00.000Z', dueAt: '2026-12-09T15:00:00.000Z', overdue: false, ...overrides,
});
const now = new Date('2026-12-10T15:00:00.000Z');

describe('etapas do modelo na tela da tarefa', () => {
  it('marca as anteriores como concluídas, a atual com datas e as seguintes com o tempo máximo', () => {
    const rows = modelStageRows(state(2), now);
    expect(rows.map((row) => row.status)).toEqual(['done', 'current', 'next']);
    expect(rows[1]!.detail).toBe('2 dias · entrou em 07/12 · venceu em 09/12');
    expect(rows[2]).toMatchObject({ detail: '1 dia', notice: 'avisa a chefia' });
    expect(modelStageRows(state(2), new Date('2026-12-08T15:00:00.000Z'))[1]!.detail).toContain('vence em 09/12');
  });
  it('avisa o atraso da etapa atual só quando passou do máximo', () => {
    expect(modelStageDelay(state(2), now)).toBeNull();
    expect(modelStageDelay(state(2, { overdue: true }), now)).toBe('Revisar passou 1 dia do máximo');
  });
  it('não oferece voltar na primeira etapa nem avançar na última', () => {
    expect([canGoBack(state(1)), canGoForward(state(1))]).toEqual([false, true]);
    expect([canGoBack(state(3)), canGoForward(state(3))]).toEqual([true, false]);
  });
});
