import type { FastifyBaseLogger } from 'fastify';
import { zonedDay, zonedDayStart } from './unit-time-zone.js';

type Job = () => Promise<unknown>;
type ZoneJob = (zone: string) => Promise<unknown>;
const MINUTE_MS = 60_000;

/**
 * Agenda os trabalhos em segundo plano da API num só lugar e guarda cada temporizador, para que `stop()` os cancele
 * no encerramento (SIGTERM do PM2, `app.close()` nos testes). Antes, cada `setInterval` solto em server.ts seguia
 * vivo até o processo morrer, e um job no meio do caminho era cortado sem registro.
 *
 * Uma execução que falha é registrada e não derruba o agendamento; a próxima acontece normalmente. Depois de `stop()`
 * nada novo é disparado, e `drain()` espera o que já estava rodando.
 */
export class BackgroundJobs {
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly running = new Set<Promise<unknown>>();
  private stopped = false;

  constructor(private readonly log: Pick<FastifyBaseLogger, 'info' | 'error' | 'warn'>, private readonly now: () => Date = () => new Date()) {}

  /** Executa `job` a cada `intervalMs`, a partir de `intervalMs` (ou de `firstDelayMs`) depois de agendar. */
  every(name: string, intervalMs: number, job: Job, firstDelayMs = intervalMs): void {
    if (!Number.isFinite(intervalMs) || intervalMs < 1000) throw new Error(`Intervalo inválido para o job ${name}: ${intervalMs}`);
    const tick = (): void => {
      if (this.stopped) return;
      void this.run(name, job);
      this.schedule(tick, intervalMs);
    };
    this.schedule(tick, firstDelayMs);
  }

  /** Executa `job` uma vez, depois de `delayMs`. */
  after(name: string, delayMs: number, job: Job): void {
    this.schedule(() => { void this.run(name, job); }, delayMs);
  }

  /**
   * Executa `job(zona)` uma vez por dia em cada fuso em uso pelas unidades (REI-836), quando o relógio daquela zona
   * passa da hora e minuto pedidos: uma vara em Manaus roda à 00:05 de Manaus, e não à de Salvador. A lista de zonas é
   * relida a cada verificação, então uma unidade nova entra sem reiniciar o servidor.
   *
   * Sem recuperação ao subir: uma zona cujo horário de hoje já passou na primeira verificação só roda amanhã. Os jobs que
   * precisam rodar ao subir têm a própria execução inicial (`after`), e o retrato diário não deve ser regravado no meio do dia.
   */
  dailyInZones(name: string, hour: number, minute: number, zones: () => Promise<readonly string[]>, job: ZoneJob, checkEveryMs = MINUTE_MS): void {
    const lastDay = new Map<string, string>();
    const check = async (): Promise<void> => {
      const now = this.now();
      for (const zone of new Set(await zones())) {
        const today = zonedDay(now, zone);
        const due = zonedDayStart(today, zone).getTime() + (hour * 60 + minute) * MINUTE_MS;
        const seen = lastDay.get(zone);
        if (seen === today) continue;
        if (now.getTime() < due) { if (seen === undefined) lastDay.set(zone, ''); continue; }
        lastDay.set(zone, today);
        // Primeira vez que a zona aparece, já depois do horário: espera o dia seguinte.
        if (seen === undefined) continue;
        await this.run(`${name}:${zone}`, () => job(zone));
      }
    };
    this.every(name, checkEveryMs, check, Math.min(checkEveryMs, 1000));
  }

  /** Cancela todos os temporizadores. Jobs já em execução terminam; nada novo começa. */
  stop(): void {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  /** Espera os jobs em execução terminarem (depois de `stop()`), para o encerramento não cortar uma gravação ao meio. */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.running]);
  }

  get pending(): number {
    return this.timers.size;
  }

  private schedule(callback: () => void, delayMs: number): void {
    if (this.stopped) return;
    const timer = setTimeout(() => { this.timers.delete(timer); callback(); }, Math.max(0, delayMs));
    this.timers.add(timer);
  }

  private run(name: string, job: Job): Promise<void> {
    const execution = job()
      .then(() => undefined)
      .catch((error: unknown) => { this.log.error({ err: error, job: name }, 'background job failed'); })
      .finally(() => { this.running.delete(execution); });
    this.running.add(execution);
    return execution;
  }
}
