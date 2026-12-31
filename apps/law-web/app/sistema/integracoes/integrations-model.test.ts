import { describe, expect, it } from 'vitest';
import type { LawIntegrationStatus } from '@fokus/contracts';
import { consultationHealthOf, processRefreshText, queueRows, refreshText, situationBlocksRefresh, totalFailed, tpuState, versionDay } from './integrations-model';

const consultations: LawIntegrationStatus['consultations'] = {
  available: true, sources: ['datajud', 'djen'],
  counts: [{ source: 'datajud', status: 'done', total: 40 }, { source: 'datajud', status: 'failed', total: 2 }, { source: 'djen', status: 'pending', total: 3 }],
  failures: [{ reason: 'timeout', total: 2 }], failed: [], oldestPendingAt: null, restrictedProcesses: 5,
  refresh: { enabled: true, maxAgeHours: 24, workerIntervalMs: 60_000 },
};

describe('Sistema › Integrações (REI-843)', () => {
  it('monta a fila por fonte e soma as que falharam', () => {
    expect(queueRows(consultations)).toEqual([
      { source: 'datajud', name: 'DataJud', pending: 0, running: 0, done: 40, failed: 2 },
      { source: 'djen', name: 'DJEN', pending: 3, running: 0, done: 0, failed: 0 },
    ]);
    expect(totalFailed(consultations)).toBe(2);
    expect(consultationHealthOf(consultations)).toEqual({
      available: true, pending: 3, running: 0, failed: 2, oldestPendingAt: null,
    });
  });

  it('explica a política de nova consulta em cada situação do ambiente', () => {
    expect(refreshText(consultations.refresh, true)).toContain('mais de 24 horas');
    expect(refreshText(consultations.refresh, false)).toContain('Nenhuma fonte');
    expect(refreshText({ enabled: false, maxAgeHours: 24, workerIntervalMs: 0 }, true)).toContain('desligado');
    expect(refreshText({ enabled: false, maxAgeHours: 0, workerIntervalMs: 60_000 }, true)).toContain('só há consulta quando alguém pede');
  });

  it('na ficha explica reconsulta por sigilo, arquivamento, fila e próxima janela (REI-861)', () => {
    expect(situationBlocksRefresh('Arquivado Definitivamente')).toBe(true);
    expect(situationBlocksRefresh('Em andamento')).toBe(false);
    const base = { confidentialityLevel: 0, situationText: 'Em andamento', lastConsultedAt: null as string | null, waitingWorker: false };
    expect(processRefreshText(consultations.refresh, true, { ...base, confidentialityLevel: 1 })).toMatch(/sigilo é grau 1/i);
    expect(processRefreshText(consultations.refresh, true, { ...base, situationText: 'Arquivado Provisoriamente' })).toMatch(/arquivada ou baixada/i);
    expect(processRefreshText(consultations.refresh, true, { ...base, waitingWorker: true })).toMatch(/aguardando o worker/i);
    expect(processRefreshText(consultations.refresh, true, {
      ...base, lastConsultedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    })).toMatch(/Consulta automática devida/i);
    expect(processRefreshText(consultations.refresh, true, {
      ...base, lastConsultedAt: new Date().toISOString(),
    })).toMatch(/Próxima consulta automática/i);
  });

  it('mostra a falha da TPU na tela, com a cópia anterior valendo', () => {
    const failed = tpuState({ kind: 'class', active: 10, removed: 0, lastSuccessAt: '2026-11-16T03:00:00.000Z',
      lastRun: { status: 'failed', startedAt: '2026-12-16T03:00:00.000Z', finishedAt: null, items: null, deactivated: null, version: null, error: 'tabela do CNJ: HTTP 503' } });
    expect(versionDay('2026-04-09 14:49:21')).toBe('09/04/2026');
    expect(failed).toEqual({ tone: 'error', text: 'A última sincronização falhou: tabela do CNJ: HTTP 503. A cópia anterior continua valendo.' });
    expect(tpuState({ kind: 'subject', active: 0, removed: 0, lastSuccessAt: null, lastRun: null }).tone).toBe('note');
    expect(tpuState({ kind: 'subject', active: 9, removed: 1, lastSuccessAt: null,
      lastRun: { status: 'ok', startedAt: '2026-12-16T03:00:00.000Z', finishedAt: '2026-12-16T03:00:05.000Z', items: 9, deactivated: 1, version: '2026-11-01', error: null } }).text)
      .toBe('9 itens ao todo · versão do CNJ de 01/11/2026 · 1 desativado por saírem da fonte');
  });
});
