'use client';

import { DataTable, PageHeading, PageShell, StateCard } from '@fokus/ui';
import { useLawSession } from '../../session-context';
import { registeredProcessPanels } from '../../processes/process-panel-registry';
import { processPanelRows } from './panels-model';
// Carrega o mesmo registro da ficha: núcleo e módulos (REI-843 / REI-864).
import '../../processes/process-panels';
import '../../expedicoes/process-expeditions-panel';
import '../sistema.css';
import './paineis.css';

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
      description="Quais abas a ficha do processo tem e quem vê cada uma."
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
      <section className="perm-card panels-card" aria-labelledby="panels-title">
        <h2 id="panels-title">Abas da ficha do processo</h2>
        <p className="task-muted">A lista não depende do seu perfil: mostra também as abas que você não vê. Para mudar quem vê, altere as permissões em Perfis.</p>
        <DataTable
          className="permissions-table panels-table"
          rows={rows}
          getRowId={(row) => row.id}
          columns={[
            { id: 'label', header: 'Aba', cell: (row) => row.label },
            { id: 'permission', header: 'Quem vê', cell: (row) => row.permission },
            { id: 'sigilo', header: 'Sigilo do processo', cell: (row) => row.minConfidentiality },
          ]}
        />
      </section>
    </PageShell>
  );
}
