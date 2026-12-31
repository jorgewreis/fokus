import { LAW_PERMISSION_CATALOG } from '@fokus/contracts';
import type { ProcessPanel } from '../../processes/process-panel-registry';

/** Linha da tabela de painéis da ficha (REI-864). */
export type ProcessPanelRow = {
  id: string;
  label: string;
  permission: string;
  minConfidentiality: string;
};

export function panelPermissionLabel(permission: string | null | undefined): string {
  if (!permission) return 'Todos que abrem a ficha';
  const label = LAW_PERMISSION_CATALOG.find((entry) => entry.id === permission)?.label;
  return label ? `Quem pode ${label.charAt(0).toLocaleLowerCase('pt-BR')}${label.slice(1)}` : 'Quem tem a permissão do módulo';
}

export function panelConfidentialityLabel(minConfidentiality: number | undefined): string {
  const level = minConfidentiality ?? 0;
  return level > 0 ? `A partir do grau ${level}` : 'Qualquer grau';
}

/** Converte o registro em linhas estáveis para a tabela administrativa. */
export function processPanelRows(panels: readonly ProcessPanel[]): ProcessPanelRow[] {
  return panels.map((panel) => ({
    id: panel.id,
    label: panel.label,
    permission: panelPermissionLabel(panel.permission),
    minConfidentiality: panelConfidentialityLabel(panel.minConfidentiality),
  }));
}
