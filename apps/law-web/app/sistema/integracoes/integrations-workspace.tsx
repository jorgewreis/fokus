'use client';

import type { LawIntegrationStatus } from '@fokus/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, DataTable, LoadingState, PageHeading, PageShell } from '@fokus/ui';
import { formatCourtMoment } from '../../../lib/dates';
import { lawSend } from '../../../lib/law-api';
import { lawQuery } from '../../../lib/law-query';
import { FAILURE_NAMES, SOURCE_NAMES, TPU_NAMES, queueRows, refreshText, totalFailed, tpuState } from './integrations-model';
import '../sistema.css';
import './integracoes.css';

/**
 * Sistema › Integrações (REI-843): a fila de consultas externas da unidade, as falhas, a política de nova consulta e o
 * estado das tabelas da TPU, com o reprocessamento em lote das consultas esgotadas.
 */
export function IntegrationsWorkspace() {
  const status = useQuery({ ...lawQuery<LawIntegrationStatus>('/unit/integrations'), refetchInterval: 60_000 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const heading = <PageHeading title="Integrações" description="Consultas ao DataJud e ao DJEN e as tabelas processuais unificadas (TPU) do CNJ." />;

  async function retry() {
    setBusy(true);
    setNotice('');
    try {
      const response = await lawSend('POST', '/unit/integrations/consultations/retry');
      const { retried } = (await response.json()) as { retried: number };
      setNotice(retried ? `${retried} consulta${retried === 1 ? '' : 's'} voltou à fila. O reprocessamento foi registrado na auditoria.` : 'Nenhuma consulta esgotada para reprocessar.');
      await status.refetch();
    } catch {
      setNotice('Não foi possível reprocessar agora. Tente de novo em instantes.');
    } finally {
      setBusy(false);
    }
  }

  if (status.isPending) return <PageShell className="permissions-page perm-page">{heading}<LoadingState variant="lines" label="Carregando…" /></PageShell>;
  if (status.isError) {
    return <PageShell className="permissions-page perm-page">{heading}
      <p className="permissions-live-notice" role="alert">Não foi possível carregar o estado das integrações.</p>
      <button className="fs-btn act-retry" type="button" onClick={() => void status.refetch()}>Tentar novamente</button>
    </PageShell>;
  }
  const { consultations, tpu } = status.data;
  const failed = totalFailed(consultations);

  return (
    <PageShell className="permissions-page perm-page int-page">
      {heading}
      {notice && <p className="permissions-live-notice" role="status">{notice}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}>×</button></p>}
      <section className="perm-card int-card" aria-labelledby="int-queue-title">
        <div className="int-head">
          <h2 id="int-queue-title">Consultas aos tribunais</h2>
          {consultations.available && <Button action="retry" onClick={() => void retry()} isDisabled={busy || failed === 0}>Reprocessar esgotadas ({failed})</Button>}
        </div>
        <p className="int-sub">{refreshText(consultations.refresh, consultations.available)}</p>
        <DataTable className="task-table int-table" rows={queueRows(consultations)} getRowId={(row) => row.source}
          columns={[
            { id: 'source', header: 'Fonte', cell: (row) => row.name },
            { id: 'pending', header: 'Na fila', cell: (row) => row.pending },
            { id: 'running', header: 'Em execução', cell: (row) => row.running },
            { id: 'done', header: 'Concluídas', cell: (row) => row.done },
            { id: 'failed', header: 'Esgotadas', cell: (row) => row.failed },
          ]} />
        {consultations.oldestPendingAt && <p className="int-sub">Próxima da fila: {formatCourtMoment(consultations.oldestPendingAt)}.</p>}
        {consultations.failures.length > 0 && (
          <p className="int-sub">Causas das falhas: {consultations.failures.map((failure) => `${FAILURE_NAMES[failure.reason] ?? failure.reason} (${failure.total})`).join(' · ')}.</p>
        )}
        {consultations.failed.length > 0 && (
          <DataTable className="task-table int-table" rows={consultations.failed} getRowId={(row) => `${row.cnj}-${row.source}`}
            columns={[
              { id: 'cnj', header: 'Processo', cell: (row) => row.cnj },
              { id: 'source', header: 'Fonte', cell: (row) => SOURCE_NAMES[row.source] ?? row.source },
              { id: 'reason', header: 'Causa', cell: (row) => (row.reason ? FAILURE_NAMES[row.reason] ?? row.reason : '—') },
              { id: 'attempts', header: 'Tentativas', cell: (row) => row.attempts },
              { id: 'requested', header: 'Pedida em', cell: (row) => (row.requestedAt ? formatCourtMoment(row.requestedAt) : '—') },
            ]} />
        )}
        <p className="int-sub">
          {consultations.restrictedProcesses} processo{consultations.restrictedProcesses === 1 ? '' : 's'} com sigilo não {consultations.restrictedProcesses === 1 ? 'é enviado' : 'são enviados'} às fontes externas, por decisão da unidade.
        </p>
      </section>
      <section className="perm-card int-card" aria-labelledby="int-tpu-title">
        <h2 id="int-tpu-title">Tabelas processuais unificadas (TPU)</h2>
        <p className="int-sub">{tpu.configured ? 'Renovadas do CNJ a cada 30 dias; uma falha é tentada de novo a cada 6 horas.' : 'A sincronização com o CNJ está desligada neste ambiente.'}</p>
        <ul className="int-tpu">
          {tpu.tables.map((table) => {
            const state = tpuState(table);
            return (
              <li key={table.kind}>
                <strong>{TPU_NAMES[table.kind] ?? table.kind}</strong>
                <span> · {table.active} ativos{table.removed ? `, ${table.removed} retirados pela fonte` : ''}</span>
                <p className={state.tone === 'error' ? 'panel-error' : 'int-sub'} role={state.tone === 'error' ? 'alert' : undefined}>{state.text}</p>
                {table.lastSuccessAt && <p className="int-sub">Última sincronização concluída em {formatCourtMoment(table.lastSuccessAt)}.</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </PageShell>
  );
}
