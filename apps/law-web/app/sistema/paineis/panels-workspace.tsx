'use client';

import { DataTable, PageHeading, PageShell, StateCard } from '@fokus/ui';
import { useLawSession } from '../../session-context';
import { registeredProcessPanels } from '../../processes/process-panel-registry';
import { processPanelRows } from './panels-model';
// Carrega o mesmo registro da ficha: núcleo e módulos (REI-843 / REI-864).
import '../../processes/process-panels';
import '../../expedicoes/process-expeditions-panel';
import '../sistema.css';

/**
 * Sistema › Painéis da ficha (REI-864): lista os painéis registrados e a permissão
 * que cada um exige, sem filtrar pelo perfil de quem está olhando.
 */
export function PanelsWorkspace() {
  const { authorization } = useLawSession();
  const allowed = Boolean(authorization?.permissions.includes('profiles.read'));
  const heading = (
    <PageHeading
      title="Painéis da ficha"
      description="Painéis registrados na ficha do processo e a permissão exigida para cada aba aparecer."
    />
  );

  if (!allowed) {
    return (
      <PageShell className="permissions-page perm-page">
        {heading}
        <StateCard title="Sem permissão para ver os painéis da ficha">
          <p>Só quem lê os perfis da unidade vê esta lista. Fale com a chefia.</p>
        </StateCard>
      </PageShell>
    );
  }

  const rows = processPanelRows(registeredProcessPanels());

  return (
    <PageShell className="permissions-page perm-page">
      {heading}
      <section className="perm-card" aria-labelledby="panels-title">
        <h2 id="panels-title">Painéis registrados</h2>
        <p className="permissions-live-notice" role="note">
          A lista é o registro da interface, não um filtro do seu perfil: painéis com permissão
          que você não tem também aparecem aqui.
        </p>
        <DataTable
          className="permissions-table" scroll={{ className: 'permissions-table-scroll', label: 'Painéis registrados; role para ver as colunas' }}
          rows={rows}
          getRowId={(row) => row.id}
          columns={[
            { id: 'label', header: 'Painel', cell: (row) => row.label },
            { id: 'id', header: 'Identificador', cell: (row) => row.id },
            { id: 'order', header: 'Ordem', cell: (row) => row.order },
            { id: 'permission', header: 'Permissão', cell: (row) => row.permission },
            { id: 'sigilo', header: 'Sigilo mínimo', cell: (row) => row.minConfidentiality },
          ]}
        />
      </section>
    </PageShell>
  );
}
