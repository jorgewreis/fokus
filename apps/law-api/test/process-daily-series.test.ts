import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { activeByLevel, InvalidDailySeriesError, movementsByDay, ProcessDailySeriesService, seriesLevelFor } from '../src/process-daily-series.js';
import { registerProcessRoutes } from '../src/process-routes.js';
import { buildRouteTestApp, syntheticAuthorization, syntheticSession } from './helpers/route-app.js';

const row = (level: number, manualSituation: string | null, datajudEntries: unknown = null) => ({ level, manualSituation, datajudEntries });

describe('registro diário de processos (REI-895)', () => {
  it('conta como ativo tudo que não está arquivado, pela situação da unidade ou do DataJud', () => {
    const counts = activeByLevel([
      row(0, 'Em andamento'), row(0, null), row(0, 'Arquivado Definitivamente'), row(0, 'Arquivado Provisoriamente'),
      row(0, null, [{ date: '2026-12-01', title: 'Baixa Definitiva' }]),
      // A situação da unidade vence a do DataJud.
      row(1, 'Suspenso', [{ date: '2026-12-01', title: 'Baixa Definitiva' }]),
    ]);
    expect([...counts]).toEqual([[0, 2], [1, 1]]);
  });

  it('soma andamentos por dia e nível dentro da janela e ignora os sem data ou ilegíveis', () => {
    const entries = [
      { date: '2026-12-10', title: 'Conclusão' }, { date: '2026-12-10', title: 'Despacho' }, { date: '2026-12-09', title: 'Fora' },
      { date: null, title: 'Sem data' }, { date: '2026-12-12', title: 'Depois' }, { date: '2026-12-11', title: ' ' },
    ];
    const counts = movementsByDay([row(0, null, entries), row(2, null, JSON.stringify([entries[0]])), row(0, null, '{quebrado')], '2026-12-10', '2026-12-11', 'America/Bahia');
    expect([...counts]).toEqual([['2026-12-10|0', 2], ['2026-12-10|2', 1]]);
  });

  it('corta o dia do andamento no fuso da unidade quando a fonte informa a hora', () => {
    const rows = [row(0, null, [{ date: '2026-12-15', at: '2026-12-15T01:00:00.000Z', title: 'Despacho' }, { date: '2026-12-15', at: 'ilegível', title: 'Conclusão' }])];
    expect([...movementsByDay(rows, '2026-12-01', '2026-12-31', 'America/Bahia')]).toEqual([['2026-12-14|0', 1], ['2026-12-15|0', 1]]);
  });

  it('limita os níveis de sigilo pelo papel', () => {
    expect([seriesLevelFor('judge'), seriesLevelFor('lead'), seriesLevelFor('server'), seriesLevelFor('administrator')]).toEqual([5, 5, 1, 0]);
  });

  it('recusa período fora do limite antes de consultar o banco', async () => {
    const execute = vi.fn();
    const service = new ProcessDailySeriesService({ execute } as unknown as Pool);
    for (const days of [0, 92, 1.5, Number.NaN]) {
      await expect(service.series(syntheticSession, 'server', days, true)).rejects.toBeInstanceOf(InvalidDailySeriesError);
    }
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('GET /processes/daily-series', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());
  const payload = { timeZone: 'America/Bahia', from: '2026-12-15', to: '2026-12-15', days: [{ day: '2026-12-15', activeProcesses: 3, dueSoonTasks: null, movements: null }] };
  const build = (permissions: Parameters<typeof syntheticAuthorization>[0], series = vi.fn().mockResolvedValue(payload)) => {
    app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerProcessRoutes(app, {} as Pool, 'segredo-sintetico', undefined, { series });
    return series;
  };

  it('exige process.read', async () => {
    const series = build(['work.read']);
    expect((await app.inject('/processes/daily-series')).statusCode).toBe(403);
    expect(series).not.toHaveBeenCalled();
  });

  it('avisa o serviço de que a pessoa não lê tarefas e usa o período inteiro por padrão', async () => {
    const series = build(['process.read']);
    const response = await app.inject('/processes/daily-series');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(payload);
    expect(series).toHaveBeenCalledWith(expect.anything(), 'server', 91, false);
  });

  it('repassa o período e devolve 400 quando ele é inválido', async () => {
    const series = build(['process.read', 'work.read']);
    await app.inject('/processes/daily-series?days=30');
    expect(series).toHaveBeenCalledWith(expect.anything(), 'server', 30, true);
    series.mockRejectedValue(new InvalidDailySeriesError());
    const response = await app.inject('/processes/daily-series?days=92');
    expect([response.statusCode, response.json()]).toEqual([400, { error: 'invalid_days' }]);
  });
});
