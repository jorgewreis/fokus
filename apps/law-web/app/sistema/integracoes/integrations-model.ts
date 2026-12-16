import type { LawIntegrationStatus } from '@fokus/contracts';

/** Sistema › Integrações (REI-843): textos e contas da tela, sem React, para os testes. */

export const SOURCE_NAMES: Record<string, string> = { datajud: 'DataJud', djen: 'DJEN' };
export const TPU_NAMES: Record<string, string> = { class: 'Classes', subject: 'Assuntos', movement: 'Movimentos' };
export const FAILURE_NAMES: Record<string, string> = {
  rate_limited: 'Limite de uso da fonte (HTTP 429)', timeout: 'Tempo esgotado', upstream_error: 'Fonte indisponível',
  invalid_response: 'Resposta em formato inesperado', network: 'Fonte inalcançável',
};
type QueueState = 'pending' | 'running' | 'done' | 'failed';

/** Uma linha por fonte, com as quatro situações da fila. */
export function queueRows(status: LawIntegrationStatus['consultations']) {
  const sources = [...new Set([...status.sources, ...status.counts.map((count) => count.source)])];
  return sources.map((source) => {
    const of = (state: QueueState) => status.counts.find((count) => count.source === source && count.status === state)?.total ?? 0;
    return { source, name: SOURCE_NAMES[source] ?? source, pending: of('pending'), running: of('running'), done: of('done'), failed: of('failed') };
  });
}

export const totalFailed = (status: LawIntegrationStatus['consultations']): number =>
  status.counts.filter((count) => count.status === 'failed').reduce((sum, count) => sum + count.total, 0);

const totalOf = (status: LawIntegrationStatus['consultations'], state: QueueState): number =>
  status.counts.filter((count) => count.status === state).reduce((sum, count) => sum + count.total, 0);

/** Resumo da fila para o card do painel de Processos (REI-853). */
export function consultationHealthOf(status: LawIntegrationStatus['consultations']): {
  available: boolean; pending: number; running: number; failed: number; oldestPendingAt: string | null;
} {
  return {
    available: status.available,
    pending: totalOf(status, 'pending'),
    running: totalOf(status, 'running'),
    failed: totalOf(status, 'failed'),
    oldestPendingAt: status.oldestPendingAt,
  };
}

/** Texto da política de nova consulta, como a unidade a vê. */
export function refreshText(refresh: LawIntegrationStatus['consultations']['refresh'], available: boolean): string {
  if (!available) return 'Nenhuma fonte externa está configurada neste ambiente: as consultas ficam desligadas.';
  if (refresh.workerIntervalMs === 0) return 'O processamento da fila está desligado neste ambiente: os pedidos ficam aguardando.';
  if (!refresh.enabled) return 'A fila é processada, mas a nova consulta periódica está desligada: só há consulta quando alguém pede.';
  return `Processos ativos sem sigilo são consultados de novo quando a última resposta tem mais de ${refresh.maxAgeHours} horas.`;
}

/** Situação de uma tabela da TPU: o erro da última execução aparece mesmo com uma cópia anterior em uso. */
export function tpuState(table: LawIntegrationStatus['tpu']['tables'][number]): { tone: 'ok' | 'error' | 'note'; text: string } {
  const run = table.lastRun;
  if (!run) return { tone: 'note', text: 'Ainda não sincronizada.' };
  if (run.status === 'failed') return { tone: 'error', text: `A última sincronização falhou: ${run.error ?? 'causa não informada'}. A cópia anterior continua valendo.` };
  if (run.status === 'running') return { tone: 'note', text: 'Sincronização em andamento.' };
  const parts = [`${run.items ?? 0} itens`];
  if (run.version) parts.push(`versão ${run.version}`);
  if (run.deactivated) parts.push(`${run.deactivated} desativado${run.deactivated === 1 ? '' : 's'} por saírem da fonte`);
  return { tone: 'ok', text: parts.join(' · ') };
}
