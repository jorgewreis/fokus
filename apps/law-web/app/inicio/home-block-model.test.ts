import { describe, expect, it } from 'vitest';
import { axisTop, deadlineTone, dueText, situationSlices, spread, wholePercents } from './home-block-model';

describe('blocos centrais do Início (REI-893)', () => {
  it('muda a situação do prazo em 3 e em 7 dias', () => {
    expect([0, 3, 4, 7, 8].map(deadlineTone)).toEqual(['urgent', 'urgent', 'ongoing', 'ongoing', 'ontime']);
  });

  it('escreve o vencimento com o dia que a API contou e só mostra a hora que alguém marcou', () => {
    expect(dueText({ dueAt: '2026-12-21T20:00:00Z', daysUntilDue: 0 })).toBe('Hoje, 17:00');
    expect(dueText({ dueAt: '2026-12-22T15:00:00Z', daysUntilDue: 1 })).toBe('Amanhã');
    expect(dueText({ dueAt: '2026-12-24T01:00:00Z', daysUntilDue: 2 })).toBe('23 dez, 22:00');
    expect(dueText({ dueAt: null, daysUntilDue: null })).toBe('Sem prazo');
  });

  it('reparte percentuais que somam sempre 100', () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(wholePercents([1248, 40, 12]).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(wholePercents([0, 0])).toEqual([0, 0]);
  });

  it('mostra só as situações com processos, cada uma sempre com a mesma cor', () => {
    const slices = situationSlices([{ label: 'Suspenso', value: 3 }, { label: 'Em andamento', value: 1 }, { label: null, value: 0 }]);
    expect(slices).toEqual([{ label: 'Suspenso', value: 3, percent: 75, tone: 'suspended' }, { label: 'Em andamento', value: 1, percent: 25, tone: 'ongoing' }]);
    expect(situationSlices([{ label: null, value: 2 }])[0]).toMatchObject({ label: 'Sem situação', tone: 'none' });
  });

  it('escolhe cinco divisões de número redondo que cobrem o maior valor', () => {
    expect([0, 3, 5, 6, 12, 214, 260, 1001].map(axisTop)).toEqual([5, 5, 5, 10, 25, 250, 500, 1250]);
  });

  it('espalha as datas do eixo com a primeira e a última', () => {
    expect(spread(7, 5)).toEqual([0, 2, 3, 5, 6]);
    expect(spread(30, 5)).toEqual([0, 7, 15, 22, 29]);
    expect(spread(1, 5)).toEqual([0]);
  });
});
