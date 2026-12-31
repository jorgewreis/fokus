import type { LawIntegrationStatus } from '@fokus/contracts';
import { formatInCourt } from '../../../lib/dates';

/** Sistema › Integrações (REI-843): textos e contas da tela, sem React, para os testes. */

export const SOURCE_NAMES: Record<string, string> = { datajud: 'DataJud', djen: 'DJEN' };
export const TPU_NAMES: Record<string, string> = { class: 'Classes', subject: 'Assuntos', movement: 'Movimentos' };
export const FAILURE_NAMES: Record<string, string> = {
  rate_limited: 'Limite de uso da fonte', timeout: 'Tempo esgotado', upstream_error: 'Fonte indisponível',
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

/** Situação manual/derivada que tira o processo da reconsulta periódica (ACTIVE_FOR_REFRESH na API). */
export function situationBlocksRefresh(situationText: string | null | undefined): boolean {
  const text = (situationText ?? '').toLowerCase();
  return text.includes('arquiv') || text.includes('baixad');
}

type ProcessRefreshContext = {
  confidentialityLevel: number;
  situationText: string | null | undefined;
  lastConsultedAt: string | null;
  waitingWorker: boolean;
};

/**
 * Política de reconsulta na ficha do processo (REI-861): espelha `refreshText` e explica por que este processo
 * fica de fora (sigilo ≥ 1 ou arquivado/baixado), ou a próxima janela / fila aguardando worker.
 */
export function processRefreshText(
  refresh: LawIntegrationStatus['consultations']['refresh'],
  sourcesAvailable: boolean,
  process: ProcessRefreshContext,
): string {
  // Restrições do processo vêm antes do ambiente: a ficha já mostra o aviso de sigilo, e a política explica a reconsulta.
  if (process.confidentialityLevel >= 1) {
    return 'A reconsulta periódica está desligada neste processo porque o sigilo é grau 1 ou superior.';
  }
  if (situationBlocksRefresh(process.situationText)) {
    return 'A reconsulta periódica está desligada neste processo porque a situação é arquivada ou baixada.';
  }
  if (!sourcesAvailable) return refreshText(refresh, false);
  if (refresh.workerIntervalMs === 0) {
    return 'O processamento da fila está desligado neste ambiente: os pedidos ficam aguardando o worker.';
  }
  if (process.waitingWorker) {
    return 'Consulta na fila, aguardando o worker.';
  }
  if (!refresh.enabled) {
    return 'A fila é processada, mas a nova consulta periódica está desligada: só há consulta quando alguém pede.';
  }
  if (process.lastConsultedAt) {
    const nextMs = new Date(process.lastConsultedAt).getTime() + refresh.maxAgeHours * 60 * 60 * 1000;
    if (Number.isFinite(nextMs) && nextMs <= Date.now()) {
      return `Consulta automática devida: a última resposta tem mais de ${refresh.maxAgeHours} horas.`;
    }
    if (Number.isFinite(nextMs)) {
      const when = formatInCourt(new Date(nextMs).toISOString(), { dateStyle: 'short', timeStyle: 'short' });
      return `Próxima consulta automática a partir de ${when}.`;
    }
  }
  return refreshText(refresh, true);
}

/** O CNJ identifica a versão pela data em que a publicou ("2026-04-09 14:49:21"); a hora não interessa à unidade. */
export const versionDay = (version: string): string => version.replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, '$3/$2/$1');

/** Situação de uma tabela da TPU: o erro da última execução aparece mesmo com uma cópia anterior em uso. */
export function tpuState(table: LawIntegrationStatus['tpu']['tables'][number]): { tone: 'ok' | 'error' | 'note'; text: string } {
  const run = table.lastRun;
  if (!run) return { tone: 'note', text: 'Ainda não sincronizada.' };
  if (run.status === 'failed') return { tone: 'error', text: `A última sincronização falhou: ${run.error ?? 'causa não informada'}. A cópia anterior continua valendo.` };
  if (run.status === 'running') return { tone: 'note', text: 'Sincronização em andamento.' };
  const parts = [`${(run.items ?? 0).toLocaleString('pt-BR')} itens ao todo`];
  if (run.version) parts.push(`versão do CNJ de ${versionDay(run.version)}`);
  if (run.deactivated) parts.push(`${run.deactivated} desativado${run.deactivated === 1 ? '' : 's'} por saírem da fonte`);
  return { tone: 'ok', text: parts.join(' · ') };
}
