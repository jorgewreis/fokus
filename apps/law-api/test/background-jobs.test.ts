import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { BackgroundJobs } from '../src/background-jobs.js';

const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

describe('agendador de trabalhos em segundo plano', () => {
  const errors: unknown[] = [];
  const log = { info: () => undefined, warn: () => undefined, error: (payload: unknown) => { errors.push(payload); } };
  let jobs: BackgroundJobs;

  beforeEach(() => { vi.useFakeTimers(); errors.length = 0; jobs = new BackgroundJobs(log); });
  afterEach(() => { jobs.stop(); vi.useRealTimers(); });

  it('repete um trabalho no intervalo e respeita o primeiro atraso', async () => {
    let runs = 0;
    jobs.every('tick', 1000, async () => { runs += 1; }, 100);
    await vi.advanceTimersByTimeAsync(99);
    assert.equal(runs, 0);
    await vi.advanceTimersByTimeAsync(1);
    assert.equal(runs, 1);
    await vi.advanceTimersByTimeAsync(2000);
    assert.equal(runs, 3);
  });

  it('registra a falha de uma execução e continua agendando', async () => {
    let runs = 0;
    jobs.every('flaky', 1000, async () => { runs += 1; if (runs === 1) throw new Error('boom'); });
    await vi.advanceTimersByTimeAsync(2000);
    assert.equal(runs, 2);
    assert.equal(errors.length, 1);
    assert.equal((errors[0] as { job: string }).job, 'flaky');
  });

  it('executa uma vez com after e todo dia no horário de cada fuso das unidades (REI-836)', async () => {
    const calls: string[] = [];
    // 02:59:30 UTC = 23:59:30 em Salvador (UTC-3) e 22:59:30 em Manaus (UTC-4).
    vi.setSystemTime(new Date('2026-12-15T02:59:30Z'));
    jobs.after('once', 500, async () => { calls.push('once'); });
    jobs.dailyInZones('daily', 0, 5, async () => ['America/Bahia', 'America/Manaus'], async (zone) => { calls.push(zone); });
    await vi.advanceTimersByTimeAsync(1000);
    assert.deepEqual(calls, ['once']);
    // 00:05 de Salvador: só a Bahia roda.
    await vi.advanceTimersByTimeAsync(7 * 60_000);
    assert.deepEqual(calls, ['once', 'America/Bahia']);
    // Uma hora depois, 00:05 de Manaus.
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    assert.deepEqual(calls, ['once', 'America/Bahia', 'America/Manaus']);
    // No dia seguinte, de novo uma vez em cada zona.
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    assert.deepEqual(calls, ['once', 'America/Bahia', 'America/Manaus', 'America/Bahia', 'America/Manaus']);
  });

  it('não recupera ao subir: a zona cujo horário já passou hoje só roda amanhã', async () => {
    const calls: string[] = [];
    // 12:00 UTC = 09:00 em Salvador, depois da 00:05.
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    jobs.dailyInZones('daily', 0, 5, async () => ['America/Bahia'], async (zone) => { calls.push(zone); });
    await vi.advanceTimersByTimeAsync(10 * 60 * 60_000);
    assert.deepEqual(calls, []);
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    assert.deepEqual(calls, ['America/Bahia']);
  });

  it('stop cancela tudo o que estava agendado e nada mais dispara', async () => {
    let runs = 0;
    jobs.every('tick', 1000, async () => { runs += 1; });
    jobs.after('once', 500, async () => { runs += 1; });
    jobs.dailyInZones('daily', 0, 5, async () => ['America/Bahia'], async () => { runs += 1; });
    assert.equal(jobs.pending, 3);
    jobs.stop();
    assert.equal(jobs.pending, 0);
    await vi.advanceTimersByTimeAsync(48 * 60 * 60_000);
    assert.equal(runs, 0);
  });

  it('drain espera o trabalho em execução terminar', async () => {
    let finished = false;
    let release!: () => void;
    jobs.after('slow', 10, () => new Promise<void>((resolve) => { release = () => { finished = true; resolve(); }; }));
    await vi.advanceTimersByTimeAsync(10);
    jobs.stop();
    const drained = jobs.drain();
    await flush();
    assert.equal(finished, false);
    release();
    await drained;
    assert.equal(finished, true);
  });
});
