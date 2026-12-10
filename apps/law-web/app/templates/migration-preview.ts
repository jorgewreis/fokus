import type { LawOpenTemplateExpedition } from '@fokus/contracts';

export type MigrationTask = { position: number; title: string; dueInDays: number; entry?: string };
export type MigrationChange =
  | { kind: 'preserved'; position: number; title: string; dueInDays: number }
  | { kind: 'unchanged'; position: number; title: string }
  | { kind: 'updated'; position: number; from: { title: string; dueInDays: number }; to: { title: string; dueInDays: number } }
  | { kind: 'added'; position: number; title: string; dueInDays: number }
  | { kind: 'skipped'; position: number; title: string }
  | { kind: 'kept'; position: number; title: string };

/**
 * Efeito da migração, na mesma regra do servidor: a tarefa que já existe na posição é concluída (fica como está, com prazo e produção)
 * ou aberta (recebe o título e o prazo da versão atual). Posição sem tarefa vira tarefa nova se o modelo a exige sempre; opcional ou
 * condicional não entra. Tarefa além das posições do modelo continua na expedição, sem mudar.
 */
export function previewMigration(expedition: LawOpenTemplateExpedition, current: readonly MigrationTask[]): MigrationChange[] {
  const byPosition = new Map(expedition.tasks.map((task) => [task.position, task]));
  const changes: MigrationChange[] = [];
  for (const definition of current) {
    const existing = byPosition.get(definition.position);
    if (existing?.done) changes.push({ kind: 'preserved', position: definition.position, title: existing.title, dueInDays: existing.dueInDays });
    else if (existing) {
      if (existing.title === definition.title && existing.dueInDays === definition.dueInDays) changes.push({ kind: 'unchanged', position: definition.position, title: existing.title });
      else changes.push({ kind: 'updated', position: definition.position, from: { title: existing.title, dueInDays: existing.dueInDays }, to: { title: definition.title, dueInDays: definition.dueInDays } });
    } else if ((definition.entry ?? 'always') !== 'always') changes.push({ kind: 'skipped', position: definition.position, title: definition.title });
    else changes.push({ kind: 'added', position: definition.position, title: definition.title, dueInDays: definition.dueInDays });
  }
  const positions = new Set(current.map((definition) => definition.position));
  for (const task of expedition.tasks) if (!positions.has(task.position)) changes.push({ kind: 'kept', position: task.position, title: task.title });
  return changes.sort((a, b) => a.position - b.position);
}

/** Verdadeiro quando a migração mudaria alguma coisa. */
export const migrationChangesAnything = (changes: readonly MigrationChange[]): boolean =>
  changes.some((change) => change.kind === 'updated' || change.kind === 'added');

const days = (value: number) => `${value} ${value === 1 ? 'dia' : 'dias'}`;
export function describeMigration(change: MigrationChange): { label: string; text: string } {
  switch (change.kind) {
    case 'preserved': return { label: 'Preservada', text: `${change.title} (concluída): mantém ${days(change.dueInDays)} e a produção registrada` };
    case 'unchanged': return { label: 'Igual', text: `${change.title}: já está como na versão atual` };
    case 'updated': return { label: 'Atualizada', text: change.from.title === change.to.title
      ? `${change.to.title}: prazo de ${days(change.from.dueInDays)} para ${days(change.to.dueInDays)}`
      : `${change.from.title} passa a ${change.to.title}, com prazo de ${days(change.to.dueInDays)}` };
    case 'added': return { label: 'Incluída', text: `${change.title}: nasce com prazo de ${days(change.dueInDays)} e segue a regra de alocação do modelo` };
    case 'skipped': return { label: 'Não incluída', text: `${change.title}: é opcional ou condicional e não entra por migração` };
    case 'kept': return { label: 'Mantida', text: `${change.title}: não está mais no modelo e continua na expedição, sem mudar` };
  }
}
