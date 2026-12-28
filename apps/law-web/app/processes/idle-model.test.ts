import type { LawProcessIdle } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { idleFilterLabels, idleOrigin, idleTag, idleText } from './idle-model';

const idle = (more: Partial<LawProcessIdle> = {}): LawProcessIdle => ({
  state: 'counted', days: 72, since: '2026-10-17', act: 'Mero expediente', basis: 'datajud', level: 'attention', mark: 60, pause: null, ...more,
});

describe('etiqueta do processo parado', () => {
  it('diz há quantos dias e qual prazo passou ou está perto', () => {
    expect(idleTag(idle())).toEqual({ tone: 'warn', count: '72 dias', fact: 'Parado há 72 dias', mark: 'passou de 60' });
    expect(idleTag(idle({ days: 94, level: 'near', mark: 100 }))).toEqual({ tone: 'warn', count: '94 dias', fact: 'Parado há 94 dias', mark: 'perto de 100' });
    expect(idleTag(idle({ days: 108, level: 'over', mark: 100 }))?.tone).toBe('late');
    expect(idleTag(idle({ days: 131, level: 'official', mark: 120 }))).toEqual({ tone: 'critical', count: '131 dias', fact: 'Parado há 131 dias', mark: 'passou de 120' });
  });
  it('não aparece dentro do prazo, pausado, sem informação nem com servidor antigo', () => {
    for (const none of [idle({ level: null, mark: null }), idle({ state: 'paused', level: null, mark: null, pause: 'suspended' }), undefined, null]) expect(idleTag(none)).toBeNull();
  });
  it('a falta de informação nunca parece em dia', () => {
    expect(idleText(idle({ state: 'unknown', days: null, since: null, act: null, basis: null, level: null }))).toBe('Sem informação');
    expect(idleText(idle({ state: 'paused', pause: 'archived' }))).toBe('Pausado: arquivado');
    expect([0, 1, 20].map((count) => idleText(idle({ days: count, level: null })))).toEqual(['Hoje', 'Há 1 dia', 'Há 20 dias']);
  });
  it('explica de onde saiu a data', () => {
    expect(idleOrigin(idle())).toBe('Mero expediente em 17/10/2026, pelo DataJud.');
    expect(idleOrigin(idle({ basis: 'manual', act: 'Decisão' }))).toBe('Decisão em 17/10/2026, registrado pela unidade.');
    expect(idleOrigin(idle({ basis: 'first_movement', act: null }))).toContain('Contado do andamento mais antigo, de 17/10/2026');
    expect(idleOrigin(idle({ since: null }))).toContain('Registre a data');
  });
  it('os filtros trazem os prazos da unidade', () => {
    expect(idleFilterLabels({ idle_attention: 45, idle_over: 80, idle_official: 120 })).toMatchObject({ attention: 'Mais de 45 dias', near: 'Perto de 80 dias', over: 'Mais de 80 dias' });
    expect(idleFilterLabels(undefined).over).toBe('Acima do limite');
  });
});
