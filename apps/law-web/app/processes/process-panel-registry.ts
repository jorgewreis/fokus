import type { LawCompetenceUse, LawProcess, LawProcessListItem } from '@fokus/contracts';
import type { ComponentType } from 'react';

/**
 * Registro de painéis da ficha do processo (REI-843). Cada módulo registra o seu painel e a ficha só lê o registro: ela
 * não conhece Pessoas, Tarefas nem painel novo. Sem JSX aqui, para os testes importarem o registro sem a interface.
 */

/** O que todo painel recebe da ficha. `onCount` mostra um contador na aba. */
export type ProcessPanelProps = {
  item: LawProcessListItem;
  canCreate: boolean;
  canRegisterPeople: boolean;
  canManageInclusions: boolean;
  onMetadataSaved: (process: LawProcess) => void;
  onSituationSaved: (situation: LawProcessListItem['situation']) => void;
  onCount: (count: number) => void;
  /** Abre outra aba da ficha, pelo identificador. */
  onOpenPanel: (id: string) => void;
};

export type ProcessPanel = {
  /** Identificador estável, também usado no id da aba. */
  id: string;
  label: string;
  /** Ordem das abas: menor primeiro. Os do núcleo usam 10, 20, 30; os módulos, a partir de 100. */
  order: number;
  /** Permissão que a pessoa precisa ter; sem ela a aba não aparece. */
  permission?: string | null;
  /** Grau de sigilo mínimo do processo para a aba aparecer (por exemplo, inclusões só a partir do grau 2). */
  minConfidentiality?: number;
  /** Aba da prescrição: some na unidade que não usa competência com esse controle nem tem imputação registrada. */
  prescription?: boolean;
  /** Aviso no contador quando a contagem é zero e isso é uma falta no cadastro. */
  emptyNote?: string;
  /** A aba carrega ao abrir a ficha, para o contador aparecer antes do clique. */
  preload?: boolean;
  Component: ComponentType<ProcessPanelProps>;
};

const registry = new Map<string, ProcessPanel>();

/** Registra (ou troca, pelo mesmo id) um painel. Devolve a função que o retira. */
export function registerProcessPanel(panel: ProcessPanel): () => void {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(panel.id)) throw new Error(`process panel id inválido: ${panel.id}`);
  registry.set(panel.id, panel);
  return () => { if (registry.get(panel.id) === panel) registry.delete(panel.id); };
}

/** Painéis que esta pessoa vê neste processo, na ordem das abas. */
export function processPanelsFor(item: Pick<LawProcessListItem, 'confidentialityLevel'>, permissions: readonly string[], prescription?: LawCompetenceUse): ProcessPanel[] {
  return [...registry.values()]
    .filter((panel) => !panel.prescription || prescription !== 'none')
    .filter((panel) => !panel.permission || permissions.includes(panel.permission))
    .filter((panel) => item.confidentialityLevel >= (panel.minConfidentiality ?? 0))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * Todos os painéis registrados, sem filtrar por permissão nem sigilo (REI-864).
 * Serve à tela de Sistema que mostra o que cada perfil precisa para ver cada aba.
 */
export function registeredProcessPanels(): ProcessPanel[] {
  return [...registry.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
