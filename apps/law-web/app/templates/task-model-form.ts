import type { LawTaskDeadlineRule, LawTaskModelInput, LawTaskModelRule, LawTaskModelVersion, LawTaskPriority } from '@fokus/contracts';

export const PRIORITY_NAMES: Record<LawTaskPriority, string> = {
  low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente', critical: 'Crítica',
};
export const PRIORITIES = Object.keys(PRIORITY_NAMES) as LawTaskPriority[];

/** Quem faz a tarefa: um setor, que distribui entre as pessoas dele, ou uma pessoa. */
export type Performer = { kind: 'sector' | 'person'; id: string };
export const noPerformer: Performer = { kind: 'sector', id: '' };

/** De quem é o prazo: da defesa ou do ente público e do Ministério Público, que podem contar em dobro. Sem marca, é das partes em geral. */
export interface TermOwnerMarks { defenseTerm?: boolean; publicTerm?: boolean }

export interface ModelDraft extends TermOwnerMarks {
  name: string; points: string; minimumPriority: LawTaskPriority; maximumDays: string; overdueDaysPerLevel: string;
  performer: Performer; isSignature: boolean;
  /** Como o prazo máximo é contado (REI-841). Ausente vale dias corridos (CPP_798); o modelo novo nasce com a contagem da competência do processo. */
  deadlineRule?: LawTaskDeadlineRule;
  /** Tipo de documento que a tarefa numera ao ser concluída. */
  numberTypeId?: string;
  /** Lista de controle que a conclusão alimenta. */
  controlListId?: string;
}

export const emptyDraft = (): ModelDraft => ({ name: '', points: '1', minimumPriority: 'low', maximumDays: '10', overdueDaysPerLevel: '5', performer: noPerformer, isSignature: false, deadlineRule: 'COMPETENCE' });

/** Quem o modelo gravado aponta. Nulo: ele ainda usa as regras de alocação antigas, ou nenhuma. */
export function performerOf(version: Pick<LawTaskModelVersion, 'sectorId' | 'rules'>): Performer | null {
  if (version.sectorId) return { kind: 'sector', id: version.sectorId };
  const [rule, other] = version.rules;
  return rule && !other && rule.criterion === 'user' && rule.assigneeSubject && !Object.keys(rule.conditions ?? {}).length ? { kind: 'person', id: rule.assigneeSubject } : null;
}

export const draftFromVersion = (name: string, version: LawTaskModelVersion): ModelDraft => ({
  name, points: String(version.points), minimumPriority: version.minimumPriority, maximumDays: String(version.maximumDays),
  overdueDaysPerLevel: String(version.overdueDaysPerLevel), performer: performerOf(version) ?? noPerformer, isSignature: Boolean(version.isSignature),
  ...(version.deadlineRule && version.deadlineRule !== 'CPP_798' ? { deadlineRule: version.deadlineRule } : {}),
  ...(version.defenseTerm ? { defenseTerm: true } : {}),
  ...(version.publicTerm ? { publicTerm: true } : {}),
  ...(version.numberTypeId ? { numberTypeId: version.numberTypeId } : {}),
  ...(version.controlListId ? { controlListId: version.controlListId } : {}),
});

export type DraftProblem = string | null;

export const performerProblem = (performer: Performer): DraftProblem =>
  (performer.id ? null : performer.kind === 'sector' ? 'Escolha o setor que faz a tarefa.' : 'Escolha a pessoa que faz a tarefa.');

export function validateModelDraft(draft: ModelDraft): DraftProblem {
  if (!draft.name.trim()) return 'Informe o nome do modelo.';
  const points = Number(draft.points);
  if (!Number.isInteger(points) || points < 1 || points > 5) return 'A pontuação vai de 1 a 5.';
  const days = Number(draft.maximumDays);
  if (!Number.isInteger(days) || days < 1 || days > 3650) return 'O prazo máximo vai de 1 a 3650 dias.';
  const step = Number(draft.overdueDaysPerLevel);
  if (!Number.isInteger(step) || step < 1 || step > 90) return 'Os dias vencidos por nível vão de 1 a 90.';
  return performerProblem(draft.performer);
}

/** Setor ou pessoa no corpo da API: a pessoa é a única regra; o setor dispensa regras. */
export const performerInput = (performer: Performer): Pick<LawTaskModelInput, 'sectorId' | 'rules'> =>
  (performer.kind === 'sector' ? { sectorId: performer.id, rules: [] } : { rules: [{ criterion: 'user', assigneeSubject: performer.id }] });

export function inputFromDraft(draft: ModelDraft): LawTaskModelInput {
  return {
    name: draft.name.trim(), points: Number(draft.points), minimumPriority: draft.minimumPriority,
    maximumDays: Number(draft.maximumDays), overdueDaysPerLevel: Number(draft.overdueDaysPerLevel), isSignature: draft.isSignature,
    ...(draft.deadlineRule ? { deadlineRule: draft.deadlineRule } : {}),
    ...(draft.defenseTerm ? { defenseTerm: true } : {}),
    ...(draft.publicTerm ? { publicTerm: true } : {}),
    ...(draft.numberTypeId ? { numberTypeId: draft.numberTypeId } : {}),
    ...(draft.controlListId ? { controlListId: draft.controlListId } : {}),
    ...performerInput(draft.performer),
  };
}

/** Frase curta de uma regra antiga, para quem vai trocá-la por um setor ou uma pessoa. */
export function describeRule(rule: LawTaskModelRule, memberName: (subject: string) => string): string {
  const { actClasses = [], priorities = [], maxOpenTasks } = rule.conditions ?? {};
  const roleName = rule.role === 'lead' ? 'chefia' : 'servidores';
  const who = rule.criterion === 'user' ? memberName(rule.assigneeSubject ?? '') : rule.criterion === 'role' ? `papel ${roleName}` : `menor carga aberta entre ${roleName}`;
  const when = [actClasses.length ? `atos ${actClasses.join(', ')}` : '', priorities.length ? `prioridade ${priorities.map((item) => PRIORITY_NAMES[item]).join(' ou ')}` : '',
    maxOpenTasks === undefined ? '' : `até ${maxOpenTasks} tarefas abertas`].filter(Boolean);
  return when.length ? `${who} (${when.join(', ')})` : who;
}

/**
 * De quem o nome da tarefa diz que é o prazo: a marca já vem escolhida no cadastro, e quem cadastra pode trocá-la. O ente público vem antes, porque
 * "contestação do ente público" também é contestação. A espera pelo Ministério Público não marca nada: os 30 dias do art. 178 do CPC são próprios.
 */
export function termOwnerOf(name: string): Required<TermOwnerMarks> {
  const publicTerm = /^aguardar .+ d[eo] ente p[úu]blico$/i.test(name.trim());
  const defenseTerm = !publicTerm
    && /^aguardar (a |o )?(resposta|contesta|defesa|alega|contrarraz|embargos|rol de testemunhas|manifesta[çc][ãa]o d[ao] (defesa|r[ée]u)|prazo d[eo] (recurso|apela|agravo|embargos))/i.test(name.trim());
  return { defenseTerm, publicTerm };
}
