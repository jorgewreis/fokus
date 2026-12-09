import type { LawTaskModelInput, LawTaskModelStageNotify, LawTaskModelRule, LawTaskModelVersion, LawTaskPriority } from '@fokus/contracts';

export const PRIORITY_NAMES: Record<LawTaskPriority, string> = {
  low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente', critical: 'Crítica',
};
export const PRIORITIES = Object.keys(PRIORITY_NAMES) as LawTaskPriority[];

/** Regra em edição: os campos são texto para o formulário e só viram números e listas ao montar o corpo da API. */
export interface RuleDraft {
  criterion: LawTaskModelRule['criterion'];
  assigneeSubject: string;
  role: 'lead' | 'server';
  actClasses: string;
  priorities: LawTaskPriority[];
  maxOpenTasks: string;
}
/** Etapa em edição. Concluída e Cancelada são fixas e não aparecem aqui. */
export interface StageDraft { name: string; maximumDays: string; notify: LawTaskModelStageNotify }
export interface ModelDraft {
  name: string; points: string; minimumPriority: LawTaskPriority; maximumDays: string; overdueDaysPerLevel: string; rules: RuleDraft[];
  stages: StageDraft[];
}
export const NOTIFY_NAMES: Record<LawTaskModelStageNotify, string> = {
  assignee: 'Responsável', lead: 'Chefia', both: 'Chefia e responsável', nobody: 'Ninguém',
};
export const NOTIFY_OPTIONS = Object.keys(NOTIFY_NAMES) as LawTaskModelStageNotify[];
export const emptyStage = (): StageDraft => ({ name: '', maximumDays: '2', notify: 'assignee' });

export const emptyRule = (): RuleDraft => ({ criterion: 'least_loaded', assigneeSubject: '', role: 'server', actClasses: '', priorities: [], maxOpenTasks: '' });
export const emptyDraft = (): ModelDraft => ({ name: '', points: '1', minimumPriority: 'low', maximumDays: '10', overdueDaysPerLevel: '5', rules: [emptyRule()], stages: [] });

export const draftFromVersion = (name: string, version: LawTaskModelVersion): ModelDraft => ({
  name, points: String(version.points), minimumPriority: version.minimumPriority, maximumDays: String(version.maximumDays),
  overdueDaysPerLevel: String(version.overdueDaysPerLevel),
  stages: (version.stages ?? []).map((stage) => ({ name: stage.name, maximumDays: String(stage.maximumDays), notify: stage.notify })),
  rules: version.rules.map((rule) => ({
    criterion: rule.criterion, assigneeSubject: rule.assigneeSubject ?? '', role: rule.role ?? 'server',
    actClasses: (rule.conditions?.actClasses ?? []).join(', '), priorities: [...(rule.conditions?.priorities ?? [])],
    maxOpenTasks: rule.conditions?.maxOpenTasks === undefined ? '' : String(rule.conditions.maxOpenTasks),
  })),
});

/** Soma dos prazos das etapas; campo vazio ou inválido conta como zero. */
export const stagesTotal = (stages: readonly StageDraft[]): number =>
  stages.reduce((total, stage) => total + (Number.isInteger(Number(stage.maximumDays)) ? Number(stage.maximumDays) : 0), 0);

export type DraftProblem = string | null;

export function validateModelDraft(draft: ModelDraft): DraftProblem {
  if (!draft.name.trim()) return 'Informe o nome do modelo.';
  const points = Number(draft.points);
  if (!Number.isInteger(points) || points < 1 || points > 5) return 'A pontuação vai de 1 a 5.';
  const days = Number(draft.maximumDays);
  if (!Number.isInteger(days) || days < 1 || days > 3650) return 'O prazo máximo vai de 1 a 3650 dias.';
  const step = Number(draft.overdueDaysPerLevel);
  if (!Number.isInteger(step) || step < 1 || step > 365) return 'Os dias vencidos por nível vão de 1 a 365.';
  if (draft.rules.length === 0) return 'Inclua ao menos uma regra de alocação.';
  for (const [index, rule] of draft.rules.entries()) {
    if (rule.criterion === 'user' && !rule.assigneeSubject) return `Escolha o servidor da regra ${index + 1}.`;
    if (rule.maxOpenTasks !== '' && (!Number.isInteger(Number(rule.maxOpenTasks)) || Number(rule.maxOpenTasks) < 0)) return `A carga aberta da regra ${index + 1} deve ser um número inteiro.`;
  }
  const names = new Set<string>();
  for (const [index, stage] of draft.stages.entries()) {
    const name = stage.name.trim();
    if (!name) return `Dê um nome à etapa ${index + 1}.`;
    if (name.length > 80) return `O nome da etapa ${index + 1} pode ter até 80 caracteres.`;
    if (names.has(name.toLowerCase())) return `Há duas etapas chamadas "${name}".`;
    names.add(name.toLowerCase());
    const stageDays = Number(stage.maximumDays);
    if (stage.maximumDays.trim() === '' || !Number.isInteger(stageDays) || stageDays < 1 || stageDays > 90) return `Informe o prazo da etapa ${index + 1}, de 1 a 90 dias.`;
  }
  const total = stagesTotal(draft.stages);
  if (draft.stages.length > 0 && total > days) return `O prazo máximo de execução (${days} dias) não pode ser menor que a soma dos prazos das etapas (${total} dias).`;
  return null;
}

export function inputFromDraft(draft: ModelDraft): LawTaskModelInput {
  return {
    name: draft.name.trim(), points: Number(draft.points), minimumPriority: draft.minimumPriority,
    maximumDays: Number(draft.maximumDays), overdueDaysPerLevel: Number(draft.overdueDaysPerLevel),
    stages: draft.stages.map((stage) => ({ name: stage.name.trim(), maximumDays: Number(stage.maximumDays), notify: stage.notify })),
    rules: draft.rules.map((rule) => {
      const actClasses = rule.actClasses.split(',').map((entry) => entry.trim()).filter(Boolean);
      const conditions = {
        ...(actClasses.length ? { actClasses } : {}),
        ...(rule.priorities.length ? { priorities: rule.priorities } : {}),
        ...(rule.maxOpenTasks !== '' ? { maxOpenTasks: Number(rule.maxOpenTasks) } : {}),
      };
      return {
        criterion: rule.criterion,
        ...(rule.criterion === 'user' ? { assigneeSubject: rule.assigneeSubject } : {}),
        ...(rule.criterion !== 'user' ? { role: rule.role } : {}),
        ...(Object.keys(conditions).length ? { conditions } : {}),
      };
    }),
  };
}

/** Frase curta da regra, para a lista e para o aviso de ordem. */
export function describeRule(rule: RuleDraft, memberName: (subject: string) => string): { when: string; who: string } {
  const parts: string[] = [];
  if (rule.actClasses.trim()) parts.push(`Classe do ato: ${rule.actClasses.trim()}`);
  if (rule.priorities.length) parts.push(`prioridade ${rule.priorities.map((p) => PRIORITY_NAMES[p]).join(' ou ')}`);
  if (rule.maxOpenTasks !== '') parts.push(`carga aberta até ${rule.maxOpenTasks}`);
  const roleName = rule.role === 'lead' ? 'chefia' : 'servidores';
  const who = rule.criterion === 'user' ? `Servidor: ${memberName(rule.assigneeSubject)}`
    : rule.criterion === 'role' ? `Papel: ${roleName}` : `Menor carga aberta entre ${roleName}`;
  return { when: parts.length ? parts.join(' · ').replace(/^./, (c) => c.toUpperCase()) : 'Sempre que nenhuma regra anterior servir', who };
}
