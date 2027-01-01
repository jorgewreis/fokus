import type { LawProcessIdle } from '@fokus/contracts';
import { describe, expect, it } from 'vitest';
import { idleFilterLabels, idleOrigin, idleTag, idleText, movementText, pauseBreakdown, waitingText } from './idle-model';

const idle = (more: Partial<LawProcessIdle> = {}): LawProcessIdle => ({
  state: 'counted', days: 72, since: '2026-10-17', act: 'Mero expediente', basis: 'datajud', level: 'attention', mark: 60, pause: null, movementOn: null, movementDays: null, ...more,
});

describe('etiqueta do processo parado', () => {
  it('diz só há quantos dias, sem repetir o limite que o número já mostra', () => {
    expect(idleTag(idle({ next: 100 }))).toEqual({ tone: 'warn', count: '72 dias', fact: 'Parado há 72 dias', mark: null });
    expect(idleTag(idle({ days: 108, level: 'over', mark: 100, next: 120 }))).toMatchObject({ tone: 'late', mark: null });
    expect(idleTag(idle({ days: 131, level: 'official', mark: 120, next: null }))).toEqual({ tone: 'critical', count: '131 dias', fact: 'Parado há 131 dias', mark: null });
    // Servidor anterior, que ainda não informa o próximo limite.
    expect(idleTag(idle({ days: 94, level: 'near', mark: 100 }))?.mark).toBeNull();
  });
  it('nos últimos dez dias antes do próximo limite, diz quanto falta', () => {
    const mark = (count: number, next: number) => idleTag(idle({ days: count, level: 'over', mark: 100, next }))?.mark;
    expect([109, 110, 112, 119, 120].map((count) => mark(count, 120))).toEqual([null, 'faltam 10 para 120', 'faltam 8 para 120', 'falta 1 para 120', 'hoje chega a 120']);
    expect(idleTag(idle({ days: 94, level: 'near', mark: 100, next: 100 }))).toMatchObject({ tone: 'warn', mark: 'faltam 6 para 100' });
  });
  it('não aparece dentro do prazo, pausado, sem informação nem com servidor antigo', () => {
    for (const none of [idle({ level: null, mark: null }), idle({ state: 'paused', level: null, mark: null, pause: 'suspended' }), undefined, null]) expect(idleTag(none)).toBeNull();
  });
  it('a falta de informação nunca parece em dia', () => {
    expect(idleText(idle({ state: 'unknown', days: null, since: null, act: null, basis: null, level: null }))).toBe('Sem informação');
    expect(idleText(idle({ state: 'paused', pause: 'archived' }))).toBe('Pausado: arquivado');
    expect([0, 1, 20].map((count) => idleText(idle({ days: count, level: null })))).toEqual(['Hoje', 'Há 1 dia', 'Há 20 dias']);
  });
  it('diz se há expedição em espera, só para o processo em alerta e para quem lê expedições', () => {
    const expedition = { title: 'Carta precatória', since: '2026-11-12', days: 46, overdue: false, others: 0 };
    expect(waitingText(idle({ expedition }))).toEqual({ short: 'Expedição em espera há 46 dias', full: 'Expedição em espera: Carta precatória, aberta em 12/11/2026.', none: false });
    expect(waitingText(idle({ expedition: { ...expedition, days: 0, overdue: true, others: 2 } }))).toMatchObject({ short: 'Expedição em espera desde hoje', full: 'Expedição em espera: Carta precatória, aberta em 12/11/2026, com prazo vencido, e mais 2.' });
    expect(waitingText(idle({ expedition: null }))).toMatchObject({ short: 'Sem expedição em espera', none: true });
    for (const none of [idle(), idle({ level: null, expedition }), null, undefined]) expect(waitingText(none)).toBeNull();
  });
  it('explica de onde saiu a data', () => {
    expect(idleOrigin(idle())).toBe('Mero expediente em 17/10/2026, pelo DataJud.');
    expect(idleOrigin(idle({ basis: 'manual', act: 'Decisão' }))).toBe('Decisão em 17/10/2026, registrado pela unidade.');
    expect(idleOrigin(idle({ basis: 'first_movement', act: null }))).toContain('Contado do andamento mais antigo, de 17/10/2026');
    expect(idleOrigin(idle({ since: null }))).toContain('Registre a data');
  });
  it('mostra o último andamento quando ele não é o próprio ato do juiz', () => {
    expect(movementText(idle({ movementOn: '2026-12-25', movementDays: 3 }))).toBe('Último andamento em 25/12/2026, há 3 dias.');
    expect(movementText(idle({ movementOn: '2026-12-28', movementDays: 0 }))).toBe('Último andamento em 28/12/2026, hoje.');
    expect(movementText(idle({ movementOn: '2026-10-17', movementDays: 72 }))).toBeNull(); expect(movementText(idle())).toBeNull();
  });
  it('diz os pausados pelo motivo', () => {
    expect(pauseBreakdown({ suspended: 2, appeal: 0, archived: 1 })).toBe('suspensos: 2; em grau de recurso: 0; arquivados: 1');
    expect(pauseBreakdown(undefined)).toBe('suspensos, arquivados ou em recurso');
  });
  it('os filtros trazem os prazos da unidade', () => {
    expect(idleFilterLabels({ idle_attention: 45, idle_over: 80, idle_official: 120 })).toMatchObject({ attention: 'Mais de 45 dias', near: 'Perto de 80 dias', over: 'Mais de 80 dias' });
    expect(idleFilterLabels(undefined).over).toBe('Acima do limite');
  });
});
