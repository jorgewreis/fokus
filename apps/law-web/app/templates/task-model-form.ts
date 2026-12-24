import type { LawDeadlineRule, LawTaskModelInput, LawTaskModelStageNature, LawTaskModelStageNotify, LawTaskModelRule, LawTaskModelVersion, LawTaskPriority } from '@fokus/contracts';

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
export interface StageDraft {
  /** Identifica a etapa nos destinos, para que subir, descer ou remover não bagunce o fluxo. */
  key: string; name: string; maximumDays: string; notify: LawTaskModelStageNotify;
  nature: LawTaskModelStageNature;
  /** Chaves das etapas de destino; 'done' é Concluída. Nulo mantém o fluxo linear (volta uma, avança uma). */
  to: string[] | null;
}
export const DONE_KEY = 'done';
export const NATURE_NAMES: Record<LawTaskModelStageNature, string> = { common: 'Comum', signature: 'Assinatura', dispatch: 'Envio' };
export const NATURE_OPTIONS = Object.keys(NATURE_NAMES) as LawTaskModelStageNature[];
export interface ModelDraft {
  name: string; points: string; minimumPriority: LawTaskPriority; maximumDays: string; overdueDaysPerLevel: string; rules: RuleDraft[];
  stages: StageDraft[];
  /** Como o prazo máximo é contado (REI-841). Ausente vale dias corridos (CPP_798). */
  deadlineRule?: LawDeadlineRule;
  /** Tipo de documento que a tarefa numera ao ser concluída. */
  numberTypeId?: string;
}
export const NOTIFY_NAMES: Record<LawTaskModelStageNotify, string> = {
  assignee: 'Responsável', lead: 'Chefia', both: 'Chefia e responsável', nobody: 'Ninguém',
};
export const NOTIFY_OPTIONS = Object.keys(NOTIFY_NAMES) as LawTaskModelStageNotify[];
let stageCounter = 0;
export const newStageKey = (): string => `stage-${++stageCounter}`;
export const emptyStage = (): StageDraft => ({ key: newStageKey(), name: '', maximumDays: '2', notify: 'assignee', nature: 'common', to: null });

/** Destinos da etapa: os escolhidos ou, sem escolha, voltar uma etapa e avançar uma (a última avança para Concluída). */
export function stageTargets(stages: readonly StageDraft[], index: number): string[] {
  const stage = stages[index];
  if (stage?.to) return stage.to;
  const targets: string[] = [];
  if (index > 0) targets.push(stages[index - 1].key);
  targets.push(index < stages.length - 1 ? stages[index + 1].key : DONE_KEY);
  return targets;
}

/** Liga ou desliga um destino da etapa e passa o fluxo da etapa a explícito. */
export function toggleStageTarget(stages: readonly StageDraft[], index: number, key: string): StageDraft[] {
  const current = stageTargets(stages, index);
  const to = current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key];
  return stages.map((stage, position) => (position === index ? { ...stage, to } : stage));
}

/** Remove a etapa e os destinos que apontavam para ela. */
export function removeStage(stages: readonly StageDraft[], index: number): StageDraft[] {
  const key = stages[index]?.key;
  return stages.filter((_, position) => position !== index).map((stage) => (stage.to ? { ...stage, to: stage.to.filter((entry) => entry !== key) } : stage));
}

export const withNature = (stage: StageDraft, nature: LawTaskModelStageNature): StageDraft => ({ ...stage, nature });

export const emptyRule = (): RuleDraft => ({ criterion: 'least_loaded', assigneeSubject: '', role: 'server', actClasses: '', priorities: [], maxOpenTasks: '' });
export const emptyDraft = (): ModelDraft => ({ name: '', points: '1', minimumPriority: 'low', maximumDays: '10', overdueDaysPerLevel: '5', rules: [emptyRule()], stages: [] });

/** Etapas gravadas para o rascunho. Destinos iguais ao fluxo linear voltam a ser nulos. */
export function draftStages(stored: LawTaskModelVersion['stages']): StageDraft[] {
  const drafts: StageDraft[] = stored.map((stage) => ({
    key: newStageKey(), name: stage.name, maximumDays: String(stage.maximumDays), notify: stage.notify,
    nature: stage.nature ?? 'common', to: null,
  }));
  return drafts.map((draft, index) => {
    const transitions = stored[index].transitions;
    if (!transitions) return draft;
    const to = transitions.map((position) => (position === 0 ? DONE_KEY : drafts[position - 1]?.key)).filter((key): key is string => Boolean(key));
    const linear = stageTargets(drafts, index);
    return to.length === linear.length && to.every((key) => linear.includes(key)) ? draft : { ...draft, to };
  });
}

export const draftFromVersion = (name: string, version: LawTaskModelVersion): ModelDraft => ({
  name, points: String(version.points), minimumPriority: version.minimumPriority, maximumDays: String(version.maximumDays),
  overdueDaysPerLevel: String(version.overdueDaysPerLevel),
  ...(version.deadlineRule && version.deadlineRule !== 'CPP_798' ? { deadlineRule: version.deadlineRule } : {}),
  ...(version.numberTypeId ? { numberTypeId: version.numberTypeId } : {}),
  stages: draftStages(version.stages ?? []),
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
    if (stage.to && stage.to.length === 0) return `Escolha ao menos uma etapa de destino para a etapa ${index + 1}.`;
  }
  const total = stagesTotal(draft.stages);
  if (draft.stages.length > 0 && total > days) return `O prazo máximo de execução (${days} dias) não pode ser menor que a soma dos prazos das etapas (${total} dias).`;
  return null;
}

export function inputFromDraft(draft: ModelDraft): LawTaskModelInput {
  return {
    name: draft.name.trim(), points: Number(draft.points), minimumPriority: draft.minimumPriority,
    maximumDays: Number(draft.maximumDays), overdueDaysPerLevel: Number(draft.overdueDaysPerLevel),
    ...(draft.deadlineRule ? { deadlineRule: draft.deadlineRule } : {}),
    ...(draft.numberTypeId ? { numberTypeId: draft.numberTypeId } : {}),
    stages: draft.stages.map((stage) => ({
      name: stage.name.trim(), maximumDays: Number(stage.maximumDays), notify: stage.notify,
      nature: stage.nature,
      ...(stage.to ? { transitions: stage.to.map((key) => (key === DONE_KEY ? 0 : draft.stages.findIndex((other) => other.key === key) + 1)) } : {}),
    })),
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
