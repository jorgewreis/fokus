import type { ProcessPanel } from '../../processes/process-panel-registry';

/** Linha da tabela de painéis da ficha (REI-864). */
export type ProcessPanelRow = {
  id: string;
  label: string;
  order: number;
  permission: string;
  minConfidentiality: string;
};

export function panelPermissionLabel(permission: string | null | undefined): string {
  return permission ? permission : 'Nenhuma (visível a quem abre a ficha)';
}

export function panelConfidentialityLabel(minConfidentiality: number | undefined): string {
  const level = minConfidentiality ?? 0;
  return level > 0 ? `Grau ${level}+` : 'Qualquer grau';
}

/** Converte o registro em linhas estáveis para a tabela administrativa. */
export function processPanelRows(panels: readonly ProcessPanel[]): ProcessPanelRow[] {
  return panels.map((panel) => ({
    id: panel.id,
    label: panel.label,
    order: panel.order,
    permission: panelPermissionLabel(panel.permission),
    minConfidentiality: panelConfidentialityLabel(panel.minConfidentiality),
  }));
}
