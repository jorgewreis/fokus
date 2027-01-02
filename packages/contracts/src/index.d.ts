export interface HealthResponse {
  status: 'ok' | 'unavailable';
  service: 'law-api';
  /** Presente em `/health/ready`: estado de cada dependência consultada. */
  checks?: { database?: 'up' | 'down' };
}

export declare const healthResponseSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['status', 'service'];
  properties: {
    status: { type: 'string'; enum: readonly ['ok', 'unavailable'] };
    service: { type: 'string'; const: 'law-api' };
    checks: {
      type: 'object';
      additionalProperties: false;
      properties: { database: { type: 'string'; enum: readonly ['up', 'down'] } };
    };
  };
};

export type WorkItemConfidentialityLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type WorkflowStageCategory = 'open' | 'active' | 'completed' | 'cancelled';
export type TaskAssignmentMode = 'manual' | 'rule' | 'lottery' | 'self_claim';
export type ExpeditionPriority = 'low' | 'medium' | 'high' | 'urgent' | 'critical';

export declare const EXPEDITION_PRIORITIES: readonly ExpeditionPriority[];
export declare const lawExpeditionRegistrationSchema: Record<string, unknown>;
export declare const lawExpeditionSchema: Record<string, unknown>;
export declare const lawExpeditionTemplateRegistrationSchema: Record<string, unknown>;
export declare const lawExpeditionTemplateSchema: Record<string, unknown>;
export declare const lawStandaloneTaskRegistrationSchema: Record<string, unknown>;

export interface LawExpeditionRegistration {
  processCnj: string;
  origin: string;
  priority: ExpeditionPriority;
  determinationTitle: string;
  /** Without an assignee, the task type's rule indicates one, pending the lead's confirmation. */
  tasks: readonly { title: string; assigneeSubject?: string; allocation?: LawAllocationCreationMode; dueAt: string }[];
}

export interface LawExpedition {
  id: string;
  spaceId: string;
  processId: string;
  origin: string;
  priority: ExpeditionPriority;
  stage: string;
  confidentialityLevel: WorkItemConfidentialityLevel;
  createdAt: string;
  determination: { id: string; title: string; stage: string };
  document: LawExpeditionDocumentView | null;
  tasks: readonly { id: string; title: string; type: string; stage: string; assigneeSubject: string | null; dueAt: string;
    /** Número que a tarefa gerou. */ document?: Omit<LawTaskDocument, 'own'> | null }[];
  /** Tarefas da sequência que ainda não foram liberadas. Vazio nas expedições anteriores à sequência. */
  upcoming?: readonly { position: number; step: number; title: string; dueInDays: number; deadlineRule: LawDeadlineRule | null }[];
  /** Perguntas do modelo com a resposta dada. A resposta trava quando a sequência chega à primeira tarefa que depende dela. */
  questions?: readonly (LawTemplateQuestion & { position: number; answer: number | null; changeable: boolean })[];
  /** Movimentação do DataJud que deu origem à expedição. */
  originMovement?: LawExpeditionMovement | null;
}

/** `courtId`: identificador no sistema do tribunal, digitado por quem cria; o DataJud não o informa. */
export interface LawExpeditionMovement { key: string; code: number; at: string | null; title: string; courtId: string | null }
export interface LawExpeditionMovementInput { key: string; courtId?: string }
/** Movimentação do processo que corresponde a um ato da unidade. `expeditions`: quantas ela já gerou, fora as canceladas. */
export interface LawActMovement { key: string; code: number; at: string | null; title: string; act: string; expeditions: number }
/** `consultedAt` nulo: o DataJud ainda não respondeu para este processo. */
export interface LawActMovements { consultedAt: string | null; movements: LawActMovement[] }
/** Despachos, decisões e sentenças do processo no DataJud, e as movimentações que citam um ato da unidade (`act`). */
export interface LawProcessActs { consultedAt: string | null; acts: Array<{ key: string; at: string | null; title: string; act: string | null }> }
export declare const lawProcessActsSchema: Record<string, unknown>;

/** Expedição aberta em versão anterior do modelo, com as tarefas que tem hoje (REI-677). */
export interface LawOpenTemplateExpedition {
  id: string; processCnj: string; version: number;
  tasks: readonly { position: number; title: string; dueInDays: number; done: boolean }[];
}

export type LawTaskPriority = 'low' | 'medium' | 'high' | 'urgent' | 'critical';
export interface LawTaskModelRuleConditions { actClasses?: readonly string[]; priorities?: readonly LawTaskPriority[]; maxOpenTasks?: number }
export interface LawTaskModelRule {
  criterion: 'user' | 'role' | 'least_loaded';
  assigneeSubject?: string;
  role?: 'lead' | 'server';
  conditions?: LawTaskModelRuleConditions;
}
/** O que concluir a tarefa vai numerar. `choices` nulo: o setor é o da pessoa; lista: quem conclui escolhe, e `sector` é a sugestão. */
export interface LawDocumentNumberPreview {
  type: string; issued: string | null; sector: { id: string; name: string } | null; choices: readonly { id: string; name: string }[] | null;
}
export interface LawDocumentNumberList {
  types: readonly { id: string; name: string }[]; typeId: string; year: number; years: readonly number[];
  /** `last` 0: nenhum número no ano. `editable`: ainda dá para informar o último já usado. */
  counters: readonly { sectorId: string; sector: string; last: number; editable: boolean }[];
  numbers: readonly { number: number; sector: string; /** Nulo quando o perfil não vê o processo. */ cnj: string | null; expeditionId: string | null;
    issuedBy: string | null; issuedAt: string; status: 'issued' | 'cancelled' }[];
}
export interface LawTaskModelInput {
  /** Tipo de documento que a tarefa numera ao ser concluída. */
  numberTypeId?: string | null;
  /** Setor que recebe a tarefa; com ele, `rules` fica vazio. */
  sectorId?: string | null;
  /** A tarefa é a assinatura, e quem assina é o responsável por ela. */
  isSignature?: boolean;
  /** Lista de controle que recebe as pessoas indicadas ao concluir a tarefa. */
  controlListId?: string | null;
  name: string; points: number; minimumPriority: LawTaskPriority; maximumDays: number;
  /** Como o prazo máximo é contado (REI-841). Padrão CPP_798. */
  deadlineRule?: LawTaskDeadlineRule;
  /** Prazo da defesa: conta em dobro no processo com Defensor público (CPC, art. 186; LC 80/1994, art. 128, I). */
  defenseTerm?: boolean;
  /** Prazo do ente público ou do Ministério Público: conta em dobro nas competências que seguem o CPC (arts. 180 e 183). Não se soma ao da defesa. */
  publicTerm?: boolean;
  overdueDaysPerLevel?: number; rules: readonly LawTaskModelRule[]; stages?: readonly LawTaskModelStage[];
}
/** Por que um prazo conta em dobro: a Defensoria Pública atua no processo, ou o prazo é do ente público ou do Ministério Público no cível. */
export type LawDoubledTerm = 'public_defender' | 'public_entity';
export type LawTaskModelStageNotify = 'assignee' | 'lead' | 'both' | 'nobody';
export type LawTaskModelStageNature = 'common' | 'signature' | 'dispatch';
/** `transitions` are 1-based target positions; 0 is Concluída. Omitted keeps the linear flow. */
export interface LawTaskModelStage {
  name: string; maximumDays: number; notify: LawTaskModelStageNotify;
  nature?: LawTaskModelStageNature; transitions?: readonly number[];
}
export interface LawTaskModelVersion {
  number: number; publishedAt: string; points: number; minimumPriority: LawTaskPriority; maximumDays: number;
  deadlineRule: LawTaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; numberTypeId?: string | null; sectorId?: string | null; isSignature?: boolean; controlListId?: string | null;
  overdueDaysPerLevel: number; rules: readonly (LawTaskModelRule & { position: number })[];
  stages: readonly (LawTaskModelStage & { position: number; nature: LawTaskModelStageNature; transitions: readonly number[] })[];
}
export interface LawTaskModel {
  id: string; name: string; status: 'active' | 'archived' | 'pending_review'; currentVersion: number;
  versions: readonly LawTaskModelVersion[];
}

export type LawExpeditionTaskEntry = 'always' | 'optional' | 'conditional';
/** `entry` omitted means 'always'. `question` is the 1-based position of the yes/no question a conditional task depends on. */
export interface LawExpeditionCondition {
  /** Posição, a partir de 1, da pergunta do modelo. */
  question: number;
  /** Opção da pergunta, a partir de 1, que satisfaz a condição. */
  option: number;
  /** Como esta condição se liga à anterior; ausente na primeira. "e" é avaliado antes de "ou". */
  join?: 'and' | 'or';
}
/** Entra (true), não entra (false) ou falta resposta para decidir (undefined). */
export declare function evaluateTemplateConditions(conditions: readonly LawExpeditionConditionInput[], answers: readonly (LawTemplateAnswer | null | undefined)[]): boolean | undefined;
/** Na entrada, `answer` ainda vale: sim é a opção 1 e não, a 2. */
export type LawExpeditionConditionInput = LawExpeditionCondition | { question: number; answer: 'yes' | 'no'; join?: 'and' | 'or' };
/** A opção escolhida, a partir de 1. true e false valem 1 e 2, como nas perguntas de sim ou não. */
export type LawTemplateAnswer = number | boolean;
export interface LawTemplateQuestion { text: string; options: readonly string[] }
/** Só o texto: pergunta de sim ou não. */
export type LawTemplateQuestionInput = string | LawTemplateQuestion;
export declare const YES_NO_OPTIONS: readonly string[];
export declare function templateQuestion(question: LawTemplateQuestionInput): LawTemplateQuestion;
export declare function templateCondition(condition: LawExpeditionConditionInput): LawExpeditionCondition;
export declare function templateAnswer(answer: LawTemplateAnswer): number;
/** Passo de cada tarefa na sequência, a partir de 1: a que começa junto com a anterior fica no mesmo passo. */
export declare function templateSteps(tasks: readonly { startsWithPrevious?: boolean }[]): number[];
/** Prioridade mínima da expedição e em quantos dias de atraso ela sobe um nível. */
export interface LawExpeditionTemplatePriority { minimumPriority?: LawTaskPriority; overdueDaysPerLevel?: number }
/** Uma tarefa condicional traz `conditions`; `question` (primeira pergunta, resposta sim) permanece por compatibilidade. */
export interface LawExpeditionTemplateTaskInput { title: string; dueInDays: number;
  /** Modelo de tarefa que esta tarefa segue. Ausente nas tarefas antigas, ligadas pelo nome. */
  taskModelId?: string; entry?: LawExpeditionTaskEntry; question?: number; conditions?: readonly LawExpeditionConditionInput[];
  /** Começa junto com a tarefa anterior, em vez de esperar que ela termine. */
  startsWithPrevious?: boolean }
export interface LawExpeditionTemplateVersionInput extends LawExpeditionTemplatePriority {
  tasks: readonly LawExpeditionTemplateTaskInput[]; questions?: readonly LawTemplateQuestionInput[];
  /** Rascunho que esta publicação encerra. */
  draftId?: string;
  /** Nome novo do modelo; ausente, o nome fica. */
  name?: string;
}
export interface LawExpeditionTemplateRegistration extends LawExpeditionTemplateVersionInput {
  name: string;
  /** Chave da sugestão de que o modelo partiu, em `LAW_TEMPLATE_SUGGESTIONS`. */
  suggestion?: string;
}
/** Modelo em rascunho: nada é conferido além do tamanho, e nenhuma expedição nasce dele. */
export interface LawExpeditionTemplateDraftContent extends LawExpeditionTemplatePriority {
  name: string; tasks: readonly LawExpeditionTemplateTaskInput[]; questions: readonly LawTemplateQuestion[];
  /** Ato que passa a sugerir o modelo quando ele for publicado. */
  act?: string;
  /** Sugestão de que o rascunho partiu. */
  suggestion?: string;
}
export interface LawExpeditionTemplateDraft { id: string; templateId: string | null; content: LawExpeditionTemplateDraftContent; updatedAt: string }
export interface LawExpeditionTemplate {
  id: string;
  name: string;
  status: 'active' | 'archived';
  suggestion?: string;
  currentVersion: number;
  versions: readonly {
    number: number;
    publishedAt: string;
    /** Na versão atual, nome, prazo e contagem são os que o modelo de tarefa tem agora. */
    tasks: readonly (Omit<LawExpeditionTemplateTaskInput, 'conditions'> & { position: number; deadlineRule?: LawTaskDeadlineRule; defenseTerm?: boolean; publicTerm?: boolean; conditions?: readonly LawExpeditionCondition[] })[];
    questions?: readonly LawTemplateQuestion[];
    minimumPriority?: LawTaskPriority;
    overdueDaysPerLevel?: number;
  }[];
}
export interface LawStandaloneTaskRegistration {
  processCnj: string;
  /** Obrigatório sem taskModelId. Com modelo, o servidor gera "TAR000123 - nome do modelo" e ignora este campo. */
  title?: string;
  assigneeSubject?: string;
  allocation?: LawAllocationCreationMode;
  /**
   * Quando true, `self_claim` / Assumir pode trocar um responsável já atribuído (REI-671).
   * Persistido no servidor; omitido ou false = só vaga.
   */
  allowSelfClaimWhenAllocated?: boolean;
  /**
   * Pontuação própria da tarefa (1–5) para produção ponderada (REI-672).
   * Persistida em `law_work_item_production_values`; omitida = 1.
   */
  taskPoints?: number;
  /** Exactly one of dueAt and dueInDays. Days are calendar days counted from the creation. */
  dueAt?: string;
  dueInDays?: number;
  /** Initial stage; pending when absent. A finished stage is refused. */
  stage?: string;
  /** Any active type that is not an expedition or determination; the task type when absent. */
  taskTypeId?: string;
  /**
   * Modelo de tarefa ativo. O servidor aplica dele a pontuação, o piso de prioridade, a regra de alocação e o prazo máximo
   * (usado quando dueAt e dueInDays faltam); com modelo, taskPoints é ignorado.
   */
  taskModelId?: string;
}

export type LawLegalPriorityCode =
  | 'child_or_adolescent' | 'person_with_disability' | 'elderly' | 'detained_defendant' | 'domestic_violence'
  | 'detained_elsewhere';

export interface LawProcessLegalPriority {
  code: LawLegalPriorityCode;
  weight: number;
}

export interface LawProcess {
  organizationId: string;
  unitId: string;
  id: string;
  cnj: string;
  /** Opcional: os réus são cadastrados depois, cada um com nome e CPF (REI-658). */
  defendantName: string | null;
  confidentialityLevel: WorkItemConfidentialityLevel;
  className: string | null;
  subjects: string[];
  /** Código CNJ da classe; nulo quando o nome foi digitado ou o cadastro é anterior à REI-667. */
  classCode: number | null;
  /** Códigos CNJ dos assuntos, na mesma ordem de `subjects`; nulo para assunto sem código. */
  subjectCodes: Array<number | null>;
  legalPriorities: LawProcessLegalPriority[];
  /** Prioridades impostas pelo cadastro (vítima menor de 18 anos): aparecem marcadas e não podem ser removidas. */
  lockedLegalPriorities?: LawLegalPriorityCode[];
  /** Nula enquanto ninguém a definiu; ausente na resposta de uma versão anterior. */
  competence?: LawCompetenceCode | null;
  /** O juiz decidiu que o prazo corre no recesso. Ausente na resposta de uma versão anterior. */
  deadlinesRunInRecess?: boolean;
  createdAt: string;
}

export interface LawProcessRegistration {
  cnj: string;
  defendantName?: string | null;
  confidentialityLevel: WorkItemConfidentialityLevel;
  className?: string | null;
  subjects?: string[];
  /** Classe pelo número da tabela unificada do CNJ. O servidor resolve o nome. */
  classCode?: number | null;
  /** Assuntos pelo número da tabela unificada do CNJ. */
  subjectCodes?: number[];
  legalPriorities?: LawLegalPriorityCode[];
  competence?: LawCompetenceCode;
}

/** Correção pós-cadastro dos metadados permitidos (REI-665). Pelo menos um campo. */
export interface LawProcessUpdate {
  confidentialityLevel?: WorkItemConfidentialityLevel;
  className?: string | null;
  subjects?: string[];
  classCode?: number | null;
  subjectCodes?: number[];
  legalPriorities?: LawLegalPriorityCode[];
  competence?: LawCompetenceCode;
  deadlinesRunInRecess?: boolean;
}

/** Consulta prévia ao digitar o número: classe e assuntos com código, para preencher e bloquear o cadastro. */
export interface LawProcessPreview {
  /** Falso quando não há fonte configurada ou o sigilo escolhido impede a consulta. */
  available: boolean;
  /** Falso quando a fonte não respondeu ou não achou o processo. Não significa que ele não exista. */
  found: boolean;
  /** Fonte que soube descrever o processo (REI-863); nulo quando nenhuma respondeu. */
  source: 'datajud' | 'djen' | null;
  class: { code: number; name: string } | null;
  subjects: Array<{ code: number; name: string }>;
}

/** Prazos dos alertas processuais, em dias, que a chefia ou a magistrada define. */
export type LawAlertLimitCode = 'idle_attention' | 'idle_near' | 'idle_over' | 'idle_official' | 'prescription_last' | 'prescription_high' | 'prescription_medium';
export type LawAlertLimits = Record<LawAlertLimitCode, number>;
export declare const LAW_ALERT_LIMITS: readonly { code: LawAlertLimitCode; group: 'idle' | 'prescription'; label: string; description: string; defaultDays: number }[];
export declare const LAW_ALERT_LIMIT_MAX_DAYS: number;
export declare function areLawAlertLimitsOrdered(limits: LawAlertLimits): boolean;
export interface LawAlertLimitsView { limits: LawAlertLimits; canManage: boolean }
export declare const lawAlertLimitsInputSchema: Record<string, unknown>;
export declare const lawAlertLimitsSchema: Record<string, unknown>;

/** Ato do juiz registrado à mão, para o processo que a fonte externa não informa. */
export type LawJudicialActKind = 'order' | 'decision' | 'judgment';
export type LawCustodySignalKind = 'arrest' | 'release';
export declare const LAW_CUSTODY_SIGNALS: readonly LawCustodySignalKind[];
export declare const LAW_CUSTODY_SIGNAL_LABELS: Readonly<Record<LawCustodySignalKind, string>>;
/** O andamento do DataJud indica prisão ou soltura que a ficha não registra. `key` identifica o andamento conferido. */
export interface LawCustodySignal { kind: LawCustodySignalKind; on: string; act: string; key: string;
  /** Réus que seguem como presos neste processo. */
  detained: number;
  /** O andamento é de um processo ligado. */
  inherited: boolean;
  /** Soltura posterior à prisão, que pode ser de outro réu. */
  releasedOn: string | null }
export type LawCustodySignalReview = Pick<LawCustodySignal, 'kind' | 'key'>;
export declare const lawCustodySignalReviewSchema: Record<string, unknown>;
export interface LawJudicialActInput { act: { on: string; kind: LawJudicialActKind } | null }
export declare const LAW_JUDICIAL_ACT_KINDS: readonly LawJudicialActKind[];
export declare const LAW_JUDICIAL_ACT_LABELS: Readonly<Record<LawJudicialActKind, string>>;
export declare const lawJudicialActInputSchema: Record<string, unknown>;

/** Processos parados: dias desde o último despacho, decisão ou sentença. */
export type LawIdleLevel = 'attention' | 'near' | 'over' | 'official';
export type LawIdleFilter = LawIdleLevel | 'paused' | 'unknown';
export declare const LAW_IDLE_LEVELS: readonly LawIdleLevel[];
export declare const LAW_IDLE_FILTERS: readonly LawIdleFilter[];
export type LawIdleListFilter = LawIdleFilter | 'forgotten';
export declare const LAW_IDLE_LIST_FILTERS: readonly LawIdleListFilter[];
/** A expedição aberta há mais tempo no processo parado. */
export interface LawIdleExpedition { title: string; since: string; days: number; overdue: boolean; others: number }
export interface LawProcessIdle {
  state: 'counted' | 'paused' | 'unknown';
  days: number | null;
  since: string | null;
  act: string | null;
  basis: 'datajud' | 'manual' | 'first_movement' | null;
  level: LawIdleLevel | null;
  mark: number | null;
  /** O próximo limite de dias, para dizer quanto falta; nulo depois do último. */
  next?: number | null;
  pause: 'suspended' | 'archived' | 'appeal' | null;
  /** Último andamento de qualquer tipo no DataJud, e há quantos dias. */
  movementOn: string | null;
  movementDays: number | null;
  /** Nulo quando não há; ausente para quem não lê expedições. */
  expedition?: LawIdleExpedition | null;
}
export type LawIdlePause = 'suspended' | 'appeal' | 'archived';
export declare const LAW_IDLE_PAUSES: readonly LawIdlePause[];
export declare const LAW_IDLE_PAUSE_LABELS: Record<LawIdlePause, string>;
export declare const lawProcessIdleSchema: Record<string, unknown>;

/** Imputações do réu e prescrição. */
export type LawPenaltyKind = 'reclusion' | 'detention' | 'simple_prison' | 'other';
export type LawHeinousness = 'none' | 'heinous' | 'equivalent';
export type LawChargeStage = 'citation' | 'defense' | 'instruction' | 'arguments' | 'concluded';
export type LawChargeTermReason = 'attempt' | 'permanent' | 'discovered' | 'victim_adult';
export type LawChargeIncrease = '1/6' | '1/3' | '1/2' | '2/3' | '1/1' | '2/1';
export type LawChargeDecrease = '1/6' | '1/3' | '1/2' | '2/3';
export type LawSentenceKind = 'conviction' | 'acquittal' | 'other';
export type LawSentenceRegime = 'closed' | 'semi_open' | 'open';
export type LawChargeCloseReason = 'acquitted' | 'extinguished' | 'dismissed' | 'other_process' | 'mistake';
export type LawChargeSuspensionReason = 'absent_defendant' | 'conditional_suspension' | 'non_prosecution' | 'prejudicial' | 'abroad' | 'appeals' | 'other';
export type LawPrescriptionState = 'running' | 'suspended' | 'expired' | 'incomplete' | 'imprescriptible' | 'closed';
export type LawPrescriptionRisk = 'low' | 'medium' | 'high';
export type LawPrescriptionFilter = 'expired' | 'high' | 'medium' | 'low' | 'suspended' | 'incomplete';
export type LawPrescriptionMissing = 'fact_date' | 'penalty' | 'received_date' | 'applied_penalty';
export declare const LAW_PENALTY_KINDS: readonly LawPenaltyKind[];
export declare const LAW_PENALTY_KIND_LABELS: Readonly<Record<LawPenaltyKind, string>>;
export declare const LAW_HEINOUSNESS: readonly LawHeinousness[];
export declare const LAW_HEINOUSNESS_LABELS: Readonly<Record<LawHeinousness, string>>;
export declare const LAW_CHARGE_STAGES: readonly LawChargeStage[];
export declare const LAW_CHARGE_STAGE_LABELS: Readonly<Record<LawChargeStage, string>>;
export declare const LAW_CHARGE_TERM_REASONS: readonly LawChargeTermReason[];
export declare const LAW_CHARGE_TERM_REASON_LABELS: Readonly<Record<LawChargeTermReason, string>>;
export declare const LAW_CHARGE_INCREASES: readonly LawChargeIncrease[];
export declare const LAW_CHARGE_INCREASE_LABELS: Readonly<Record<LawChargeIncrease, string>>;
export declare const LAW_CHARGE_DECREASES: readonly LawChargeDecrease[];
export declare const LAW_SENTENCE_KINDS: readonly LawSentenceKind[];
export declare const LAW_SENTENCE_KIND_LABELS: Readonly<Record<LawSentenceKind, string>>;
export declare const LAW_SENTENCE_REGIMES: readonly LawSentenceRegime[];
export declare const LAW_SENTENCE_REGIME_LABELS: Readonly<Record<LawSentenceRegime, string>>;
export declare const LAW_CHARGE_CLOSE_REASONS: readonly LawChargeCloseReason[];
export declare const LAW_CHARGE_CLOSE_REASON_LABELS: Readonly<Record<LawChargeCloseReason, string>>;
export declare const LAW_CHARGE_SUSPENSION_REASONS: readonly LawChargeSuspensionReason[];
export declare const LAW_CHARGE_SUSPENSION_REASON_LABELS: Readonly<Record<LawChargeSuspensionReason, string>>;
export declare const LAW_PRESCRIPTION_STATES: readonly LawPrescriptionState[];
export declare const LAW_PRESCRIPTION_RISKS: readonly LawPrescriptionRisk[];
export declare const LAW_PRESCRIPTION_RISK_LABELS: Readonly<Record<LawPrescriptionRisk, string>>;
export declare const LAW_PRESCRIPTION_FILTERS: readonly LawPrescriptionFilter[];
export declare const LAW_PRESCRIPTION_MISSING: readonly LawPrescriptionMissing[];
export declare const LAW_PENALTY_MAX_DAYS: number;
export declare function lawPenaltyDays(parts: { years?: number; months?: number; days?: number }): number;
export declare function lawPenaltyParts(total: number): { years: number; months: number; days: number };
export declare function lawPenaltyText(total: number): string;
export interface LawPenalProvision {
  code: string; law: string; lawReference: string; device: string; name: string; sourceUrl: string; checkedOn: string; note: string | null; fixedTermYears: number | null;
  versions: { from: string; minDays: number; maxDays: number; kind: LawPenaltyKind; by: string }[];
  heinous: { from: string; level: 'heinous' | 'equivalent' } | null;
}
export interface LawPenalProvisionList {
  laws: { code: string; name: string; reference: string }[]; provisions: LawPenalProvision[]; custom: { crime: string; device: string; maxDays: number }[];
}
export type LawPenalChangeKind = 'penalty' | 'text' | 'rule' | 'new';
export declare const LAW_PENAL_CHANGE_KINDS: readonly LawPenalChangeKind[];
export declare const LAW_PENAL_CHANGE_KIND_LABELS: Readonly<Record<LawPenalChangeKind, string>>;
export interface LawPenalChangeProvision { code: string; name: string; device: string; currentMinDays: number | null; currentMaxDays: number | null; minDays: number | null; maxDays: number | null; read: boolean }
export interface LawPenalChange {
  id: string; law: string; url: string; article: string; kind: LawPenalChangeKind; before: string | null; after: string | null; detectedAt: string; decision: 'applied' | 'dismissed' | null; provisions: LawPenalChangeProvision[];
}
export interface LawPenalWatch { canDecide: boolean; sources: { code: string; name: string; url: string; checkedAt: string | null; attemptedAt: string | null; failure: string | null; failing: boolean }[]; changes: LawPenalChange[] }
export interface LawPenalDecision { decision: 'applied' | 'dismissed'; effectiveOn: string | null; by: string | null; versions: { code: string; name: string; minDays: number; maxDays: number }[] }
export declare const lawPenalWatchSchema: Record<string, unknown>;
export declare const lawPenalWatchCheckSchema: Record<string, unknown>;
export declare const lawPenalDecisionSchema: Record<string, unknown>;
export interface LawChargeInput {
  provisionCode: string | null; crime: string | null; device: string | null; manualMaxDays: number | null;
  factOn: string | null; termOn: string | null; termReason: LawChargeTermReason | null;
  attempted: boolean; increase: LawChargeIncrease | null; decrease: LawChargeDecrease | null;
  heinous: LawHeinousness | null; sexualViolenceAgainstWoman: boolean; imprescriptible: boolean;
  receivedOn: string | null; pronouncedOn: string | null; pronouncementConfirmedOn: string | null;
  stage: LawChargeStage | null; expectedSentenceOn: string | null;
  sentenceKind: LawSentenceKind | null; sentenceOn: string | null; sentencePublishedOn: string | null; appealDecisionOn: string | null;
  appliedDays: number | null; regime: LawSentenceRegime | null;
  fineOnly: boolean; fineDays: number | null; fineNumerator: number | null; fineDenominator: number | null;
  finalForProsecutionOn: string | null; finalOn: string | null; closeReason: LawChargeCloseReason | null;
}
export declare const LAW_CHARGE_FIELDS: readonly (keyof LawChargeInput)[];
export interface LawChargeUpdate { version: string; charge: LawChargeInput }
export interface LawChargeReview { fingerprint: string }
export interface LawChargeCreate { personId: string; charge: LawChargeInput }
export interface LawChargeSuspensionInput { startedOn: string; endedOn: string | null; reason: LawChargeSuspensionReason }
export interface LawChargeSuspensionCreate { personId: string; suspension: LawChargeSuspensionInput }
export interface LawPrescription {
  state: LawPrescriptionState; limitOn: string | null; risk: LawPrescriptionRisk | null; reasons: string[]; missing: LawPrescriptionMissing[]; warnings: string[];
  suspendedOn: string | null; remainingDays: number | null; steps: { label: string; value: string }[];
}
/** A imputação em pior situação no processo, sem nome de réu. */
export interface LawProcessPrescription {
  state: LawPrescriptionState; limitOn: string | null; risk: LawPrescriptionRisk | null; suspendedOn: string | null; crime: string; charges: number;
}
export interface LawChargeFine { amountCents: number | null; wageCents: number | null; wageFrom: string | null; wageBy: string | null; missing: ('fact_date' | 'fraction' | 'wage')[] }
export interface LawCharge extends LawChargeInput {
  id: string; title: string; reference: string; heinousSuggested: LawHeinousness; review: 'none' | 'current' | 'stale'; reviewedOn: string | null; version: string; fingerprint: string; prescription: LawPrescription; fine: LawChargeFine | null;
}
export interface LawProcessCharges {
  defendants: { personId: string; fullName: string; hasBirthDate: boolean; charges: LawCharge[]; suspensions: (LawChargeSuspensionInput & { id: string })[] }[];
}
export declare const lawPenalProvisionSchema: Record<string, unknown>;
export declare const lawPenalProvisionListSchema: Record<string, unknown>;
export declare const lawChargeInputSchema: Record<string, unknown>;
export declare const lawChargeCreateSchema: Record<string, unknown>;
export declare const lawChargeUpdateSchema: Record<string, unknown>;
export declare const lawChargeReviewSchema: Record<string, unknown>;
export declare const lawChargeSuspensionInputSchema: Record<string, unknown>;
export declare const lawChargeSuspensionCreateSchema: Record<string, unknown>;
export declare const lawPrescriptionSchema: Record<string, unknown>;
export declare const lawProcessPrescriptionSchema: Record<string, unknown>;
export declare const lawChargeFineSchema: Record<string, unknown>;
export declare const lawChargeSchema: Record<string, unknown>;
export declare const lawProcessChargesSchema: Record<string, unknown>;

export interface LawProcessListItem {
  id: string;
  cnj: string;
  className: string | null;
  confidentialityLevel: WorkItemConfidentialityLevel;
  lastConsultedAt: string | null;
  lastConsultedSource: 'datajud' | 'djen' | null;
  hasNews: boolean;
  /** Estado do processo: situação cadastrada pela unidade, ou, na ausência dela, o derivado do último andamento do DataJud. */
  situation: { text: string; movement: string | null; date: string | null; origin: 'datajud' | 'manual' } | null;
  /** Sempre verdadeiro: a unidade pode cadastrar e alterar a situação mesmo após consulta ao DataJud. */
  situationEditable: boolean;
  /** Setor em que o processo está agora (REI-683). Sem movimentação registrada, o processo está no Cartório (since e origin nulos). */
  sector?: { id: string; name: string; since: string | null; origin: 'manual' | 'model' | 'datajud' | null; act: string | null } | null;
  /** Tempo sem ato do juiz; ausente quando o servidor ainda não o calcula. */
  idle?: LawProcessIdle;
  /** Prescrição da imputação em pior situação; nula quando nada é acompanhado. */
  prescription?: LawProcessPrescription | null;
  /** Prisão ou soltura do andamento que a ficha não registra; nula quando não há nada a conferir. */
  custodySignal?: LawCustodySignal | null;
  /** Competência do processo; nula enquanto não definida, ausente em resposta de versão anterior. */
  competence?: LawCompetenceCode | null;
  subjects: string[];
  createdAt: string;
}

/** Uma página do Acervo (REI-924): `total` conta os processos visíveis ao perfil com os mesmos filtros. */
export interface LawProcessList {
  processes: LawProcessListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Uma contagem do painel; `label` nulo é "sem situação" ou "classe não informada". */
export interface LawProcessSummaryCount {
  label: string | null;
  value: number;
}

/** Painel de Gestão de Processos (REI-700): contagens de todos os processos visíveis ao perfil, calculadas no servidor. */
export interface LawProcessSummary {
  total: number;
  /** Com novidade não vista nas consultas externas. */
  withNews: number;
  /** Sem situação da unidade nem andamento do DataJud. */
  noSituation: number;
  /** Sigilo 2 ou mais: não recebem consulta externa. */
  restricted: number;
  /** Cadastrados nos últimos 30 dias. */
  recent: number;
  /** Todas as situações, da maior para a menor. */
  situations: LawProcessSummaryCount[];
  /** As classes mais frequentes (até 50), da maior para a menor. */
  classes: LawProcessSummaryCount[];
  /** Processos parados por faixa; `attention`, `over` e `official` são cumulativos. */
  idle?: Record<LawIdleFilter, number>;
  /** Os pausados, pelo motivo. */
  idlePauses?: Record<LawIdlePause, number>;
  /** Dos parados acima do primeiro alerta, quantos têm expedição em espera. */
  idleExpeditions?: number;
  prescription?: Record<LawPrescriptionFilter, number>;
  custodySignals?: Record<LawCustodySignalKind, number>;
  generatedAt: string;
}

/** Um dia civil da unidade na série do painel do Início (REI-895). Nulo é dia sem registro, nunca zero. */
export interface LawProcessDailySeriesDay {
  day: string;
  /** Processos não arquivados no dia. */
  activeProcesses: number | null;
  /** Tarefas abertas que venciam do dia até o quinto dia seguinte. Nulo também para quem não lê tarefas. */
  dueSoonTasks: number | null;
  /** Andamentos do DataJud com a data do dia. O dia corrente é sempre nulo, porque não terminou. */
  movements: number | null;
}
export interface LawProcessDailySeries {
  /** Fuso da unidade em que os dias foram cortados. */
  timeZone: string;
  from: string;
  to: string;
  days: LawProcessDailySeriesDay[];
}

/** Saúde da fila DataJud/DJEN no painel de Processos (REI-853). */
export interface LawConsultationHealth {
  available: boolean;
  pending: number;
  running: number;
  failed: number;
  oldestPendingAt: string | null;
}

export interface LawProcessSectorMove {
  id: string;
  fromSector: string | null;
  toSector: string;
  origin: 'manual' | 'model' | 'datajud';
  act: string | null;
  movedBy: string | null;
  movedAt: string;
}

/** Ato que move o processo (REI-932). `sectorId` é o setor de destino; nulo quando falta escolher ou o setor foi arquivado. */
/** Ato do cadastro único: o que acontece no processo, o setor para onde ele vai, o modelo sugerido e os movimentos do CNJ que valem por ele. */
export interface LawSectorMoveAct {
  act: string;
  enabled: boolean;
  /** Nulo: o ato não move o processo. */
  sectorId: string | null;
  /** O setor escolhido foi arquivado, e o ato deixou de mover o processo. */
  sectorArchived: boolean;
  templateId: string | null;
  movements: readonly { code: number; name: string | null }[];
  /** Quantas expedições nasceram deste ato. */
  uses: number;
}
/** O que faltar no pedido fica como estava. */
export interface LawSectorMoveActInput { act: string; enabled: boolean; sectorId?: string | null; templateId?: string | null; movements?: readonly number[] }

export interface LawProcessDefendant {
  id: string;
  fullName: string;
  /** Últimos quatro dígitos do CPF; null quando o réu foi cadastrado só com identificação alternativa. */
  cpfLast4: string | null;
  /** Identificação provisória explícita (REI-666); null quando há CPF. */
  alternativeId: string | null;
  createdAt: string;
}

export interface LawProcessDefendantRegistration {
  fullName: string;
  /** CPF opcional: quando informado, deve ser válido. Sem CPF, envie `alternativeId`. */
  cpf?: string;
  /** Identificação alternativa obrigatória na ausência de CPF (RG, certidão, observação provisória). */
  alternativeId?: string;
}

export interface LawTaskType {
  organizationId: string;
  unitId: string;
  spaceId: string;
  id: string;
  code: string;
  name: string;
  workflowId: string;
  defaultAssignmentMode: TaskAssignmentMode;
  /** Used by the rule allocation mode. Null when none is defined or the person is no longer active. */
  defaultAssigneeSubject: string | null;
}

export interface InitialTaskCatalogPreset {
  readonly version: 1;
  readonly workflow: {
    readonly code: string;
    readonly name: string;
    readonly stages: readonly {
      readonly code: string;
      readonly name: string;
      readonly category: WorkflowStageCategory;
      readonly terminal: boolean;
    }[];
    readonly transitions: readonly {
      readonly code: string;
      readonly fromStageCode: string;
      readonly toStageCode: string;
      readonly name: string;
    }[];
  };
  readonly types: readonly {
    readonly code: string;
    readonly name: string;
    readonly workflowCode: string;
    readonly defaultAssignmentMode: TaskAssignmentMode;
  }[];
}

export interface WorkItemAssignee {
  issuer: string;
  subject: string;
}

export interface LawWorkSpace {
  organizationId: string;
  unitId: string;
  id: string;
  code: string;
  name: string;
  status: 'active' | 'archived';
}

export interface LawWorkflowStage {
  organizationId: string;
  unitId: string;
  spaceId: string;
  workflowId: string;
  id: string;
  code: string;
  name: string;
  category: WorkflowStageCategory;
  position: number;
  terminal: boolean;
}

export interface LawWorkItemType {
  organizationId: string;
  unitId: string;
  spaceId: string;
  id: string;
  workflowId: string;
  code: string;
  name: string;
  requiresAssignee: boolean;
  requiresDueDate: boolean;
  defaultAssignmentMode: TaskAssignmentMode;
  completionPolicy: 'manual' | 'all_children_of_type_terminal';
  completionChildTypeId: string | null;
}

export interface LawWorkItemHierarchyRule {
  organizationId: string;
  unitId: string;
  spaceId: string;
  id: string;
  parentTypeId: string;
  childTypeId: string;
  relationshipCode: string;
  minChildren: number;
  maxChildren: number | null;
}

export interface LawWorkBoard {
  organizationId: string;
  unitId: string;
  spaceId: string;
  id: string;
  code: string;
  name: string;
  kind: 'kanban' | 'list' | 'backlog';
  filterDefinition: JsonValue;
}

export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** Public API representation of a tenant and unit scoped work item. */
export interface LawWorkItem {
  organizationId: string;
  unitId: string;
  spaceId: string;
  id: string;
  typeId: string;
  typeCode: string;
  workflowId: string;
  stageId: string;
  parentId?: string | null;
  title: string;
  confidentialityLevel: WorkItemConfidentialityLevel;
  assignee: WorkItemAssignee | null;
  dueAt: string | null;
}

/** Task-specific contract enforces the required assignee and deadline. */
export interface LawTaskWorkItem extends Omit<LawWorkItem, 'assignee' | 'dueAt' | 'typeCode'> {
  typeCode: 'task';
  assignee: WorkItemAssignee;
  dueAt: string;
}

export interface ExpeditionWorkspacePreset {
  readonly code: 'gestao-expedicoes';
  readonly name: string;
  readonly version: number;
  readonly workflow: {
    readonly code: string;
    readonly name: string;
    readonly stages: readonly {
      readonly code: string;
      readonly name: string;
      readonly category: WorkflowStageCategory;
      readonly terminal: boolean;
    }[];
    readonly transitions: readonly {
      readonly code: string;
      readonly fromStageCode: string;
      readonly toStageCode: string;
      readonly name: string;
    }[];
  };
  readonly itemTypes: readonly {
    readonly code: string;
    readonly name: string;
    readonly workflowCode: string;
    readonly requiresAssignee: boolean;
    readonly requiresDueDate: boolean;
    readonly defaultAssignmentMode: TaskAssignmentMode;
    readonly completionPolicy: 'manual' | 'all_children_of_type_terminal';
    readonly completionChildTypeCode?: string;
  }[];
  readonly hierarchy: readonly {
    readonly parentTypeCode: string;
    readonly childTypeCode: string;
    readonly relationshipCode: string;
    readonly minChildren: number;
    readonly maxChildren: number | null;
  }[];
  readonly boards: readonly {
    readonly code: string;
    readonly name: string;
    readonly kind: 'kanban' | 'backlog';
    readonly columns?: readonly string[];
  }[];
}

export declare const WORK_ITEM_CONFIDENTIALITY_LEVELS: readonly WorkItemConfidentialityLevel[];
export declare const WORKFLOW_STAGE_CATEGORIES: readonly WorkflowStageCategory[];
export declare const lawWorkItemSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly string[];
  properties: Record<string, unknown>;
};
export declare const lawTaskWorkItemSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly string[];
  properties: Record<string, unknown>;
};
export declare function isWorkItemConfidentialityLevel(value: unknown): value is WorkItemConfidentialityLevel;
export declare function isLawWorkItem(value: unknown): value is LawWorkItem;
export declare function isLawTaskWorkItem(value: unknown): value is LawTaskWorkItem;
export declare const expeditionWorkspacePreset: ExpeditionWorkspacePreset;

export declare const LAW_PROCESS_CONFIDENTIALITY_LEVELS: readonly WorkItemConfidentialityLevel[];
/** Rótulos 0–5 (Decreto 218/2025). Fonte única para badge e selects (REI-855). */
export declare const LAW_CONFIDENTIALITY_LABELS: readonly [
  'Público',
  'Segredo de justiça',
  'Sigilo mínimo',
  'Sigilo médio',
  'Sigilo intenso',
  'Sigilo absoluto',
];
export declare function confidentialityLabel(level: number): string;
export declare const LAW_LEGAL_PRIORITY_CODES: readonly LawLegalPriorityCode[];
export declare const LAW_AUTOMATIC_LEGAL_PRIORITY_CODES: readonly LawLegalPriorityCode[];
export declare const LAW_PROCESS_MAX_SUBJECTS: number;
export declare const TASK_ASSIGNMENT_MODES: readonly TaskAssignmentMode[];
export declare const lawProcessRegistrationSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['cnj', 'confidentialityLevel'];
  properties: Record<string, unknown>;
};
export declare const lawProcessUpdateSchema: {
  type: 'object';
  additionalProperties: false;
  minProperties: 1;
  properties: Record<string, unknown>;
};
export declare const lawProcessSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['organizationId', 'unitId', 'id', 'cnj', 'defendantName', 'confidentialityLevel', 'className', 'subjects',
    'legalPriorities', 'createdAt'];
  properties: Record<string, unknown>;
};
export declare const lawProcessListItemSchema: Record<string, unknown>;
export declare const lawProcessListSchema: Record<string, unknown>;
export declare const lawProcessSummarySchema: Record<string, unknown>;
export declare const lawProcessDailySeriesSchema: Record<string, unknown>;
export declare const lawConsultationHealthSchema: Record<string, unknown>;
export declare const LAW_PROCESS_UNIT_SITUATIONS: readonly string[];
export declare const lawProcessSituationInputSchema: Record<string, unknown>;
/** Evento do histórico de sigilo, situação, classe e inclusões (REI-858). */
export interface LawProcessHistoryChange {
  label: string;
  before: string;
  after: string;
}
export interface LawProcessHistoryEvent {
  id: string;
  occurredAt: string;
  action: string;
  text: string;
  actor: { subject: string; name: string };
  changes: LawProcessHistoryChange[];
}
export interface LawProcessHistory {
  events: LawProcessHistoryEvent[];
}
export declare const lawProcessHistoryEventSchema: Record<string, unknown>;
export declare const lawProcessHistorySchema: Record<string, unknown>;
export declare const LAW_PROCESS_PERSON_ROLES: readonly LawProcessPersonRole[];
export declare const LAW_PROCESS_PERSON_ROLE_LABELS: Readonly<Record<LawProcessPersonRole, string>>;
/** Nome de cada papel; `indicted` só existe na classe em que cabe registrar o indiciamento. */
export type LawRoleLabels = Record<LawProcessPersonRole, string> & { indicted?: string };
export declare const LAW_CLASS_ROLE_LABELS: Readonly<Record<number, Readonly<Partial<LawRoleLabels>>>>;
export declare function lawRoleLabelsForClass(chain: readonly number[], competence?: LawCompetenceCode | null): LawRoleLabels;
export declare function lawRoleLabel(labels: Readonly<LawRoleLabels>, role: LawProcessPersonRole, indicted: boolean): string;
export type LawProcessPersonRole = 'defendant' | 'victim' | 'defense_witness' | 'prosecution_witness' | 'public_defender'
  | 'defense_lawyer' | 'prosecutor' | 'private_prosecutor' | 'interested_third_party' | 'claimant';
export type LawProcessMatter = 'criminal' | 'civil' | 'youth';
export declare function lawProcessMatter(chain: readonly number[], competence: LawCompetenceCode | null): LawProcessMatter;
export declare const LAW_MATTER_ROLES: Readonly<Record<LawProcessMatter, readonly LawProcessPersonRole[]>>;
export interface LawProcessPersonLink { personId: string; role: LawProcessPersonRole; provisionalId?: string | null }
export interface LawProcessPerson {
  personId: string;
  fullName: string;
  nature: 'natural' | 'legal';
  role: LawProcessPersonRole;
  /** A pessoa tem CPF ou CNPJ no cadastro. */
  hasTaxId: boolean;
  /** Identificação provisória do vínculo (REI-666); null quando a pessoa tem CPF ou CNPJ. */
  provisionalId: string | null;
  createdAt: string;
  /** Status da pessoa: há ao menos uma prisão ativa, por este processo ou por outro. */
  detained?: boolean;
  /** Situação do réu neste processo; nula para os demais papéis. */
  custodySituation?: LawCustodySituation | null;
  /** Dia do indiciamento, quando registrado; ausente na resposta de uma versão anterior. */
  indictedOn?: string | null;
}
export interface LawProcessPeople {
  people: LawProcessPerson[];
  formerDefendants: LawProcessDefendant[];
  defendantsEnabled: boolean;
  /** Nome de cada papel neste processo, pela classe; ausente na resposta de uma versão anterior. */
  roleLabels?: LawRoleLabels;
  /** Papéis oferecidos a vínculo novo; ausente na resposta de uma versão anterior. */
  roles?: readonly LawProcessPersonRole[];
}
export declare const lawProcessPersonLinkSchema: Record<string, unknown>;
export declare const lawProcessPersonSchema: Record<string, unknown>;
export declare const lawProcessPeopleSchema: Record<string, unknown>;
export declare const lawProcessDefendantSchema: Record<string, unknown>;
export declare const lawProcessDefendantRegistrationSchema: Record<string, unknown>;
export declare const lawTaskTypeDefaultAssigneeSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['assigneeSubject'];
  properties: Record<string, unknown>;
};
export declare const lawTaskTypeSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['organizationId', 'unitId', 'spaceId', 'id', 'code', 'name', 'workflowId', 'defaultAssignmentMode',
    'defaultAssigneeSubject'];
  properties: Record<string, unknown>;
};
export declare const lawTaskCatalogSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['workflow', 'taskTypes'];
  properties: Record<string, unknown>;
};
export declare function isValidCnjNumber(value: unknown): value is string;
export declare function isLawProcessRegistration(value: unknown): value is LawProcessRegistration;
export declare function isLawProcessUpdate(value: unknown): value is LawProcessUpdate;
export declare function isLawProcess(value: unknown): value is LawProcess;
export declare const initialTaskCatalogPreset: InitialTaskCatalogPreset;

export type LawTaskListColumn = 'select' | 'cnj' | 'type' | 'title' | 'stage' | 'assignee' | 'due' | 'priorities';
export type LawTaskDueStatus = 'overdue' | 'today' | 'upcoming' | 'closed';

export interface LawTaskListQuery {
  q?: string;
  mine?: boolean;
  /** Only tasks whose indicated assignee waits for confirmation. */
  pending?: boolean;
  due?: 'overdue' | 'today';
  /** Only tasks whose stage is not terminal. */
  open?: boolean;
  type?: string;
  stage?: string;
  assignee?: string;
  priority?: ExpeditionPriority;
  /** The unit's scoring when absent; `due` orders the groups by their nearest due date; `nearest`, the tasks alone, without groups. */
  sort?: 'ranking' | 'due' | 'nearest';
  /** Calendar days in America/Bahia, both inclusive. */
  dueFrom?: string;
  dueTo?: string;
  page?: number;
  pageSize?: number;
}

export interface LawExpeditionListQuery {
  q?: string;
  mine?: boolean;
  pending?: boolean;
  /** Only expeditions whose stage is not terminal. */
  open?: boolean;
  due?: 'overdue' | 'today';
  stage?: string;
  priority?: ExpeditionPriority;
  /** `attention` when absent: overdue first, then waiting for confirmation, then the nearest due date. */
  sort?: 'attention' | 'due' | 'created';
  page?: number;
  pageSize?: number;
}

/** Documento emitido pela expedição (REI-680). */
export interface LawExpeditionDocumentView {
  type: string; number: string | null; recipient: string | null; fulfillmentSector: string | null;
  /** Data prevista de envio, AAAA-MM-DD. */
  plannedSendDate: string | null;
}

export interface LawExpeditionListRow {
  id: string;
  cnj: string;
  /** Title of the determination. */
  title: string;
  origin: string;
  priority: ExpeditionPriority;
  stage: { code: string; name: string; category: WorkflowStageCategory };
  /** Tasks that were not cancelled. */
  tasks: number;
  completed: number;
  overdue: number;
  dueToday: number;
  pendingConfirmation: number;
  progress: number;
  /** Nulo quando não falta nenhuma tarefa. */
  step: LawExpeditionStep | null;
  /** Earliest due date among the open tasks. */
  nextDueAt: string | null;
  createdAt: string;
  confidentialityLevel: WorkItemConfidentialityLevel;
  document: LawExpeditionDocumentView | null;
}

export interface LawExpeditionList {
  items: readonly LawExpeditionListRow[];
  total: number;
  visibleTotal: number;
  page: number;
  pageSize: number;
  /** Visible expeditions in each situation, regardless of filters. */
  quickCounts: { mine: number; overdue: number; dueToday: number; pendingConfirmation: number };
}

export interface LawTaskListRow {
  id: string;
  /** Espaço da tarefa (REI-830). No escopo agregado as escritas usam este espaço, nunca `all`. */
  spaceId: string;
  /** Null for standalone tasks. */
  expeditionId: string | null;
  cnj: string;
  title: string;
  type: { code: string; name: string };
  stage: { code: string; name: string; category: WorkflowStageCategory };
  /** Stages this task can move to from the current one. */
  nextStages: readonly { code: string; name: string }[];
  assignee: { subject: string; displayName: string | null } | null;
  /** Open task whose assignee was indicated by a rule and not yet confirmed. */
  assignmentPending: boolean;
  /** Política persistida: Assumir pode reclamar tarefa já alocada a outro (REI-671). */
  allowSelfClaimWhenAllocated: boolean;
  dueAt: string | null;
  dueStatus: LawTaskDueStatus;
  /** Calendar days in the unit's time zone until the due date; negative when past. */
  daysUntilDue: number | null;
  /** Prazo contado em dobro, e por quê. */
  doubledTerm?: LawDoubledTerm;
  priority: ExpeditionPriority;
  legalPriorities: readonly LawLegalPriorityCode[];
  confidentialityLevel: WorkItemConfidentialityLevel;
  updatedAt: string;
  ranking: LawTaskRanking;
  /** Tipo de documento que concluir a tarefa numera; ausente quando não gera número ou já gerou. */
  numbers?: string;
  /** Lista de controle que a conclusão alimenta; ausente quando não há ou a tarefa já incluiu. */
  controlList?: string;
  /** Lista de controle de que a tarefa é a revisão, ainda sem decisão. */
  controlReview?: string;
  /** Documento já numerado: o que a tarefa gerou ou, sem um próprio, o da expedição dela. */
  document: LawTaskDocument | null;
}

export type LawTaskRankingCriterionCode =
  | 'overdue' | 'due_today' | 'upcoming' | 'legal_priorities' | 'task_priority' | 'expedition_priority' | 'age';

export interface LawTaskRankingCriterion {
  code: LawTaskRankingCriterionCode;
  points: number;
  /** Calendar days overdue, or since the task was created. */
  days?: number;
  /** Priority behind the task or expedition criterion. */
  level?: ExpeditionPriority;
  /** Sum of the legal priority weights before the ceiling, present with the ceiling itself. */
  uncappedPoints?: number;
  cap?: number;
}

export interface LawTaskRanking {
  /** Sum of the criteria points. Closed tasks score zero. */
  score: number;
  /** Only criteria that added or were limited to points. */
  criteria: readonly LawTaskRankingCriterion[];
}

export interface LawTaskOrderingWeights {
  overdue: number;
  overduePerDay: number;
  overdueDaysCap: number;
  dueToday: number;
  upcoming: number;
  taskPriority: Record<ExpeditionPriority, number>;
  expeditionPriority: Record<ExpeditionPriority, number>;
  agePerDay: number;
  ageDaysCap: number;
  /** Ceiling of the summed legal priority weights of a process. */
  legalPriorityCap: number;
  legalPriorities: Record<LawLegalPriorityCode, number>;
}

/** Documento com número gerado, como "Ofício 48/2026". `own` diz se foi esta tarefa que o gerou. */
export interface LawTaskDocument { type: string; number: string; cancelled: boolean; own: boolean }

/** Etapa em que a expedição está: a tarefa por fazer (e quantas mais correm juntas) e a posição dela na sequência. */
export interface LawExpeditionStep { position: number; total: number; title: string; others: number }

export interface LawTaskListGroup {
  /** Espaço do grupo: no escopo agregado, o grupo é identificado por espaço e expedição. */
  spaceId: string;
  /** Null for the group of standalone tasks. */
  expeditionId: string | null;
  title: string | null;
  createdAt: string | null;
  /** Ato de origem informado no cadastro da expedição (texto livre, até 120 caracteres). */
  origin: string | null;
  /** Tasks of the group that match the current filters and are visible to the user. */
  total: number;
  overdue: number;
  dueToday: number;
  /** Completed share of the visible, non-cancelled tasks of the group, regardless of filters. */
  progress: number;
  /** Documento numerado da expedição; nulo enquanto nenhum número foi gerado. */
  document: Omit<LawTaskDocument, 'own'> | null;
  /** Nulo nas tarefas avulsas e quando não falta nenhuma tarefa. */
  step: LawExpeditionStep | null;
}

export interface LawTaskList {
  items: readonly LawTaskListRow[];
  /** Groups of the rows on this page, in display order. */
  groups: readonly LawTaskListGroup[];
  total: number;
  /** Visible tasks of the workspace, regardless of filters. */
  visibleTotal: number;
  page: number;
  pageSize: number;
  /** Open visible tasks behind each shortcut, regardless of filters. */
  quickCounts: { mine: number; overdue: number; dueToday: number; pendingConfirmation: number };
}

export interface LawWorkSpaceSummary { id: string; code: string; name: string }
export interface LawUnitMember { subject: string; displayName: string | null; role: 'administrator' | 'lead' | 'server' }

export interface LawTaskListPreferences {
  columns: readonly { id: LawTaskListColumn; visible: boolean }[];
  density: 'compact' | 'comfortable';
  theme: 'light' | 'dark';
}

export declare const LAW_TASK_LIST_COLUMNS: readonly LawTaskListColumn[];
export declare const LAW_TASK_LIST_ESSENTIAL_COLUMNS: readonly LawTaskListColumn[];
export declare const LAW_TASK_LIST_DEFAULT_PAGE_SIZE: number;
/** Espaço reservado das leituras agregadas da unidade (REI-830): `/workspaces/all/...`. */
export declare const LAW_ALL_SPACES: 'all';
export declare const lawSpaceScopeParamsSchema: Readonly<Record<string, unknown>>;
export declare const lawTaskListQuerySchema: Record<string, unknown>;
export declare const lawTaskListPreferencesSchema: Record<string, unknown>;
export declare function defaultLawTaskListPreferences(): LawTaskListPreferences;
export declare function isLawTaskListPreferences(value: unknown): value is LawTaskListPreferences;

export type LawCentralWidgetId = 'mine' | 'overdue' | 'dueToday' | 'pendingConfirmation' | 'deadlines' | 'pendencies' | 'expeditions';

export interface LawCentralPlacement {
  id: LawCentralWidgetId;
  visible: boolean;
  /** Grid units: column, row, width and height, inside a grid of LAW_CENTRAL_COLUMNS columns. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LawCentralLayout {
  version: 2;
  widgets: readonly LawCentralPlacement[];
}

export declare const LAW_CENTRAL_WIDGET_IDS: readonly LawCentralWidgetId[];
export declare const LAW_CENTRAL_COLUMNS: number;
export declare const LAW_CENTRAL_LAYOUT_VERSION: 2;
export declare const lawCentralLayoutSchema: Record<string, unknown>;
export declare function defaultLawCentralLayout(): LawCentralLayout;
export declare function isLawCentralLayout(value: unknown): value is LawCentralLayout;

export type LawHomeCardId =
  | 'exp.mine' | 'exp.overdue' | 'exp.dueToday' | 'exp.pendingConfirmation' | 'exp.deadlines' | 'exp.pendencies' | 'exp.expeditions'
  | 'proc.total' | 'proc.withNews' | 'proc.noSituation' | 'proc.restricted' | 'proc.idle' | 'proc.prescription' | 'proc.situations'
  | 'proc.active' | 'exp.dueSoon' | 'proc.hearings' | 'exp.signatures'
  | 'proc.movements' | 'exp.nextDeadlines' | 'proc.agenda'
  | 'pes.total' | 'pes.natural' | 'pes.legal' | 'pes.recent'
  | 'sis.members' | 'sis.suspended' | 'sis.withoutCpf' | 'sis.profiles' | 'sis.accessChanges';

export interface LawHomePlacement {
  id: LawHomeCardId;
  /** Grid units, as in the central page. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Título dado pelo usuário; ausente = o do catálogo. */
  title?: string;
  /** Filtro próprio do cartão (só nos de número de Expedições); ausente = sem filtro. */
  filter?: LawHomeCardFilter;
}

/** Critérios da consulta de tarefas que um cartão aplica ao seu número. */
export interface LawHomeCardFilter {
  /** Código do tipo de tarefa. */
  type?: string;
  priority?: ExpeditionPriority;
  /** Código da etapa. */
  stage?: string;
  /** Situação do processo, como aparece no resumo. */
  situation?: string;
  /** Classe do processo, como aparece no resumo. */
  class?: string;
  /** Tipo de documento que a pessoa tem cadastrado. */
  document?: LawPersonDocumentType;
}
export declare const LAW_HOME_FILTER_KEYS: Readonly<Record<string, readonly (keyof LawHomeCardFilter)[]>>;
export declare const LAW_HOME_FILTERABLE_CARD_IDS: readonly LawHomeCardId[];
export declare function isLawHomeCardFilter(value: unknown, id: LawHomeCardId): value is LawHomeCardFilter;

/** Painel geral: os cartões que o usuário escolheu e onde ficam. Ausente da lista = removido. */
export interface LawHomeLayout {
  /** Escala das alturas: a 2 é a atual (REI-892); a 1 é aceita e convertida por `upgradeLawHomeLayout`. */
  version: 1 | 2;
  cards: readonly LawHomePlacement[];
}

export declare const LAW_HOME_CARD_IDS: readonly LawHomeCardId[];
export declare const LAW_HOME_LAYOUT_VERSION: 2;
export declare function upgradeLawHomeLayout<T extends { version: 1 | 2; cards: readonly LawHomePlacement[] }>(layout: T): T;
export declare const lawHomeLayoutSchema: Record<string, unknown>;
export declare function defaultLawHomeLayout(): LawHomeLayout;
export declare function isLawHomeLayout(value: unknown): value is LawHomeLayout;
export declare const LAW_HOME_TITLE_MAX: number;

/** Padrão da unidade (REI-699): disposição inicial de quem não personalizou e cartões que ninguém remove. */
export interface LawHomeUnitDefault {
  version: 1 | 2;
  cards: readonly LawHomePlacement[];
  locked: readonly LawHomeCardId[];
}
/** O que o Painel geral precisa saber além da disposição do usuário. */
export interface LawHomeSettings {
  locked: readonly LawHomeCardId[];
  /** Pode definir o padrão da unidade e travar cartões. */
  canManage: boolean;
}
export declare const lawHomeUnitDefaultSchema: Record<string, unknown>;
export declare function isLawHomeUnitDefault(value: unknown): value is LawHomeUnitDefault;

export declare const LAW_ORDERING_WEIGHT_MAX: number;
export declare const lawTaskOrderingWeightsSchema: Record<string, unknown>;
export declare function defaultLawTaskOrderingWeights(): LawTaskOrderingWeights;

export type LawAllocationRoleCode = 'lead' | 'server';
export type LawAllocationCriterion = 'user' | 'role';

export interface LawAllocationRuleInput {
  taskTypeId: string;
  criterion: LawAllocationCriterion;
  assigneeSubject?: string;
  role?: LawAllocationRoleCode;
}

export interface LawAllocationRule {
  id: string;
  taskType: { id: string; name: string };
  criterion: LawAllocationCriterion;
  assignee: { subject: string; displayName: string | null } | null;
  role: LawAllocationRoleCode | null;
  active: boolean;
  updatedAt: string;
}

export interface LawAllocationRuleList {
  taskTypes: readonly { id: string; name: string }[];
  rules: readonly LawAllocationRule[];
}

/** Regra de hierarquia exibida na tela de hierarquia de tipos (REI-541). Só os limites podem ser alterados. */
export interface LawHierarchyRule {
  id: string;
  parentTypeCode: string;
  parentTypeName: string;
  childTypeCode: string;
  childTypeName: string;
  relationshipCode: string;
  minChildren: number;
  maxChildren: number | null;
}

export interface LawHierarchyRuleChange {
  minChildren?: number;
  maxChildren?: number | null;
}

export type LawAllocationRuleChangeAction = 'created' | 'updated' | 'activated' | 'deactivated';

export interface LawAllocationRuleChange {
  action: LawAllocationRuleChangeAction;
  actor: { subject: string; displayName: string | null };
  occurredAt: string;
  rule: { criterion: LawAllocationCriterion; assigneeSubject: string | null; role: LawAllocationRoleCode | null; active: boolean };
}

export declare const LAW_ALLOCATION_ROLE_CODES: readonly LawAllocationRoleCode[];
export declare const lawAllocationRuleInputSchema: Record<string, unknown>;

/** Ways to allocate a task without naming a person: self_claim leaves it for whoever executes it. */
export type LawAllocationCreationMode = 'rule' | 'lottery' | 'self_claim';
/** 'open' releases an indication still waiting for confirmation, leaving the task unheld. */
export type LawAllocationMode = LawAllocationCreationMode | 'open';
export type LawAllocationOrigin = 'manual' | 'rule' | 'lottery' | 'self_claim';
export interface LawAllocationDraw {
  seed: string;
  candidates: readonly { subject: string; openTasks: number }[];
}
export interface LawAllocationResult {
  assigneeSubject: string | null;
  origin: LawAllocationOrigin | null;
  pending: boolean;
}
export declare const lawAllocationRequestSchema: Readonly<Record<string, unknown>>;

/** Pessoa na prévia da distribuição por produção (REI-854). */
export interface LawProductionDistributionPerson {
  subject: string;
  displayName: string | null;
  enabled: boolean;
  absent: boolean;
  productionUnits: number;
  pendingTasks: number;
  elapsedSinceLastDraw: number | null;
}

/** Estado da distribuição por produção na unidade (REI-854). */
export interface LawProductionDistributionStatus {
  active: boolean;
  policyVersionId: string | null;
  countingStartsAt: string | null;
  pendingLimit: number | null;
  people: readonly LawProductionDistributionPerson[];
}

/** Resultado da prévia: sugestão e sorteio auditável, sem gravar responsável. */
export interface LawProductionDistributionPreview {
  suggestedSubject: string | null;
  draw: {
    seed: string;
    pendingLimit: number;
    considered: readonly { subject: string; productionUnits: number; pendingTasks: number; elapsedSinceLastDraw: number | null }[];
    tied: readonly { subject: string; productionUnits: number; pendingTasks: number; elapsedSinceLastDraw: number | null }[];
    subject: string | null;
  };
  people: readonly LawProductionDistributionPerson[];
}

export declare const lawProductionDistributionStatusSchema: Record<string, unknown>;
export declare const lawProductionDistributionPreviewSchema: Record<string, unknown>;
export declare const lawProductionPolicyActivationSchema: Record<string, unknown>;

/** Documento que a expedição representa; os setores são texto até existir o cadastro de setores. */
export interface LawExpeditionDocument {
  type: string;
  number?: string;
  recipient?: string;
  originSector?: string;
  fulfillmentSector?: string;
  /** Data civil AAAA-MM-DD. */
  plannedSendDate?: string;
}

export interface LawExpeditionFromTemplate {
  document?: LawExpeditionDocument;
  processCnj: string;
  origin: string;
  /** Movimentação do DataJud escolhida como origem. Precisa corresponder ao ato de `origin`. */
  originMovement?: LawExpeditionMovementInput;
  priority: ExpeditionPriority;
  /** Opcional: sem texto, a determinação leva o nome do modelo de expedição. */
  determinationTitle?: string;
  templateId: string;
  /** The version shown to whoever creates; refused when a newer one was published meanwhile. */
  templateVersion?: number;
  /** Positions (1-based, in the template) of the optional tasks the creator chose to include. */
  includedPositions?: readonly number[];
  /** Answers to the template questions, in order, by the 1-based option. */
  answers?: readonly LawTemplateAnswer[];
  /** Service only: the HTTP route refuses it, because days belong to the task model and are never adjusted at creation. */
  dueInDays?: readonly number[];
  /** Service only: the HTTP route refuses it; the responsible is chosen by the task model rules, and the lead swaps it later on the task. */
  assigneeSubjects?: readonly (string | null)[];
  allocationModes?: readonly (LawAllocationCreationMode | null)[];
}

export type LawAllocationTrailMode = LawAllocationOrigin | 'open' | 'confirmation';
export interface LawAuditPerson { subject: string; displayName: string | null }
export interface LawAllocationTrailEntry {
  occurredAt: string;
  actor: LawAuditPerson;
  mode: LawAllocationTrailMode;
  assignee: LawAuditPerson | null;
  draw: null | { seed: string; candidates: readonly (LawAuditPerson & { openTasks: number })[] };
}
export interface LawAuditRecord {
  id: string;
  kind: 'expedition' | 'task';
  title: string;
  cnj: string;
  createdAt: string;
  /** The template version the record was created from. */
  template: null | { id: string; name: string; version: number };
  /** The template version it follows today, when a migration changed it. */
  migratedTemplate: null | { id: string; name: string; version: number };
}
/** Página da busca de registros (etapa 3 do plano de 12/12/2026); `nextCursor` opaco, só para a mesma busca, `null` no fim. */
export interface LawAuditRecordsPage {
  records: LawAuditRecord[];
  nextCursor: string | null;
}
export interface LawAuditRecordDetail extends LawAuditRecord {
  templateVersion: null | { number: number; publishedAt: string; tasks: readonly { position: number; title: string; dueInDays: number }[] };
  tasks: readonly {
    id: string; title: string; stage: string; assignee: LawAuditPerson | null;
    trail: readonly LawAllocationTrailEntry[];
  }[];
}

export interface LawExpeditionTaskAddition {
  /** O modelo dá nome, prazo, pontos e responsável. */
  taskModelId: string;
  assigneeSubject?: string;
  allocation?: LawAllocationCreationMode;
}
export declare const lawExpeditionTaskAdditionSchema: Readonly<Record<string, unknown>>;
export declare const LAW_SIGNATURE_STAGE: 'awaiting_signature';
export declare const lawSignatureSettingsSchema: Readonly<Record<string, unknown>>;
export interface LawSignatureSettings { signerSubject: string | null; systemName: string | null }
export interface LawSignatureSettingsView extends LawSignatureSettings {
  signers: { subject: string; displayName: string | null }[];
}
export interface LawPendingSignature {
  id: string;
  /** Espaço da assinatura (REI-830); no escopo agregado indica onde assinar. */
  spaceId: string;
  workItemId: string;
  title: string;
  expeditionTitle: string | null;
  cnj: string;
  confidentialityLevel: 0 | 1 | 2 | 3 | 4 | 5;
  systemName: string;
  requestedBy: string | null;
  requestedAt: string;
  dueAt: string | null;
  /** Quem deve assinar. */
  signerName: string | null;
  /** Falso quando a chefia acompanha o ato de outra pessoa (REI-896): só quem foi indicado registra a assinatura. */
  isDesignatedSigner: boolean;
}
/** Atos à espera de assinatura: os de toda a unidade para a chefia, os próprios para os demais (REI-896). */
export interface LawSignatureCount { total: number; scope: 'unit' | 'own' }
export declare const LAW_NEAR_DUE_DAYS: 3;
export type LawNotificationType = 'signature' | 'overdue' | 'due_soon' | 'confirmation' | 'assignment' | 'priority_raised' | 'stage_overdue' | 'sector_unattended';
export declare const LAW_NOTIFICATION_TYPES: readonly LawNotificationType[];
export declare const lawNotificationReadSchema: Readonly<Record<string, unknown>>;
export interface LawNotification {
  key: string;
  /** Espaço do aviso (REI-830): a marcação de lido vai para este espaço. */
  spaceId: string;
  type: LawNotificationType;
  workItemId: string;
  title: string;
  cnj: string;
  confidentialityLevel: 0 | 1 | 2 | 3 | 4 | 5;
  dueAt: string | null;
  daysUntilDue: number | null;
  read: boolean;
  /** Instante em que este aviso apareceu pela primeira vez para o usuário (ISO 8601). */
  firstSeenAt: string;
  /** Nome da pessoa responsável pela tarefa, quando há e quando a lotação a nomeia. */
  assigneeName: string | null;
  /** Só em sector_unattended (REI-684): o setor sem responsável nem suplente. title traz o nome do setor e cnj vem vazio. */
  sector?: { id: string; name: string; headTitle: string | null; processCount: number };
}
export interface LawNotificationList { items: LawNotification[]; unread: number }
export type LawMessageChannelCode = 'email' | 'telegram' | 'whatsapp';
export interface LawMessageChannelState {
  channel: LawMessageChannelCode;
  /** not_configured: serviço do canal desligado; no_contact/unverified/disabled: falta cadastro; failed: última tentativa falhou. */
  state: 'not_configured' | 'no_contact' | 'unverified' | 'disabled' | 'ready' | 'failed';
  /** Endereço do próprio usuário, mascarado. */
  recipient: string | null;
  lastFailure: string | null;
}
export interface LawMessagePreview {
  /** Estado de cada canal para quem consulta; ausente em respostas antigas. */
  channels?: LawMessageChannelState[];
  /** Always false while no messenger or e-mail provider is configured. */
  sendingEnabled: boolean;
  email: { subject: string; body: string } | null;
  messages: { key: string; text: string }[];
}
export type LawCourtSourceCode = 'datajud' | 'djen';
export interface LawCourtEntry {
  date: string | null;
  title: string;
  /** Data e hora do andamento, quando a fonte informa a hora. */
  at?: string | null;
  /** Código da movimentação na tabela unificada do CNJ, quando a fonte informa. */
  code?: number | null;
}
export interface LawCourtConsultation {
  source: LawCourtSourceCode;
  status: 'pending' | 'running' | 'done' | 'failed';
  /** When the entries shown were obtained; null until a consultation succeeds. */
  consultedAt: string | null;
  news: boolean;
  entries: LawCourtEntry[];
  /** Causa da última falha da fonte, quando a consulta não respondeu; nulo se a última tentativa deu certo. */
  failure: { reason: 'rate_limited' | 'timeout' | 'upstream_error' | 'invalid_response' | 'network'; nextAttemptAt: string | null } | null;
  notice: string;
}
export interface LawCourtConsultationList {
  available: boolean;
  consultations: LawCourtConsultation[];
  /** Política de nova consulta periódica da unidade (REI-861); a ficha espelha o texto de Integrações. */
  refresh: { enabled: boolean; maxAgeHours: number; workerIntervalMs: number };
}
export interface LawMovementTaskRef {
  id: string;
  title: string;
  typeName: string;
  stage: string;
  assigneeName: string | null;
  completedAt: string | null;
  dueAt: string | null;
}
export interface LawMovementLink { movementKey: string; code: number; at: string | null; task: LawMovementTaskRef; linkedAt: string }
export interface LawMovementSuggestion { movementKey: string; code: number; at: string | null; task: LawMovementTaskRef }
export interface LawMovementLinks {
  links: LawMovementLink[];
  suggestions: LawMovementSuggestion[];
  /** Tarefas concluídas do processo ainda sem vínculo, para o botão "Outra tarefa…". */
  candidates: LawMovementTaskRef[];
}
export interface LawTypeMovements { typeId: string; typeName: string; movements: Array<{ code: number; name: string | null }> }
export interface LawCancellation { reason?: string }
export interface LawWorkTaskUpdate { title?: string; dueAt?: string }
export interface LawExpeditionUpdate {
  origin?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | 'critical';
  determinationTitle?: string;
}
export interface LawStageHistoryEntry { fromStage: string; toStage: string; actorSubject: string; occurredAt: string; reason: string | null }
export declare const lawExpeditionListQuerySchema: Readonly<Record<string, unknown>>;
export declare const lawCancellationSchema: Readonly<Record<string, unknown>>;
export declare const lawWorkTaskUpdateSchema: Readonly<Record<string, unknown>>;
export declare const lawExpeditionUpdateSchema: Readonly<Record<string, unknown>>;

export type LawAnalyticsDimension = 'stage' | 'taskType' | 'dueWindow';
export type LawAnalyticsWidgetId = 'indicators' | 'breakdown' | 'share' | 'trend' | 'table';
export declare const LAW_ANALYTICS_DIMENSIONS: readonly LawAnalyticsDimension[];
export declare const LAW_ANALYTICS_WIDGETS: readonly LawAnalyticsWidgetId[];
export interface LawAnalyticsLayout {
  dimension: LawAnalyticsDimension;
  widgets: { id: LawAnalyticsWidgetId; visible: boolean }[];
}
export declare const LAW_ANALYTICS_DEFAULT_LAYOUT: LawAnalyticsLayout;
export declare function isLawAnalyticsLayout(value: unknown): value is LawAnalyticsLayout;
export declare const analyticsReportQuerySchema: Readonly<Record<string, unknown>>;

/** Da decisão ao cumprimento: medianas em dias corridos, nulas quando há poucos casos para medir. */
export interface LawFulfilmentTimes {
  /** Expedições cumpridas no período. */
  completed: number;
  /** Das cumpridas, as ligadas à movimentação do DataJud, de onde vem a data da decisão. */
  measured: number;
  /** Da decisão ao cumprimento. */
  total: number | null;
  /** Da decisão à abertura da expedição. */
  opening: number | null;
  /** Da abertura ao cumprimento, com todas as cumpridas. */
  execution: number | null;
}
export interface LawFulfilmentReport {
  from: string; to: string; generatedAt: string; minimumGroupSize: number;
  overall: LawFulfilmentTimes;
  /** Por modelo de expedição, da mais demorada à mais rápida. */
  groups: Array<LawFulfilmentTimes & { id: string | null; name: string }>;
  /** Com data da decisão e ainda em andamento: quantas e há quantos dias. */
  waiting: { count: number; median: number | null };
  /** Concluídas no período em que nenhum destinatário cumpriu: fora das contas. */
  unfulfilled: number;
}
export type LawFulfilmentPeriod = 30 | 90 | 365;
export declare const LAW_FULFILMENT_PERIODS: readonly LawFulfilmentPeriod[];
export declare const lawFulfilmentQuerySchema: Readonly<Record<string, unknown>>;
export declare const lawFulfilmentReportSchema: Readonly<Record<string, unknown>>;

/** Um dia do retrato da Central. Dias sem gravação (falha do job) vêm com `unit` e `person` nulos. */
export interface LawCentralHistoryDay {
  day: string;
  unit: { overdue: number; dueToday: number; pendingConfirmation: number } | null;
  person: { open: number; overdue: number; dueToday: number; pendingConfirmation: number } | null;
}
/** Prazos de um dia civil da unidade: tarefas com prazo no dia e quantas seguem abertas. */
export interface LawCentralDeadlineDay { day: string; due: number; open: number }
export interface LawCentralDeadlines {
  /** O espaço pedido, ou `all` no escopo agregado. */
  spaceId: string;
  /** Espaços somados (REI-830): um no escopo de espaço, todos os ativos da unidade em `all`. */
  spaces: number;
  /** Fuso da unidade em que os dias foram cortados. */
  timeZone: string;
  from: string;
  to: string;
  days: LawCentralDeadlineDay[];
}
export interface LawCentralHistory {
  /** O espaço pedido, ou `all` no escopo agregado. */
  spaceId: string;
  /** Espaços somados (REI-830). */
  spaces: number;
  timeZone: string;
  from: string;
  to: string;
  days: LawCentralHistoryDay[];
}
export declare const analyticsLayoutSchema: Readonly<Record<string, unknown>>;
export interface LawAnalyticsCounts { total: number; open: number; overdue: number; dueSoon: number }
export interface LawAnalyticsGroup {
  key: string;
  label: string;
  /** Grupos com menos de `minimumGroupSize` tarefas não revelam contagens. */
  suppressed: boolean;
  counts: LawAnalyticsCounts | null;
}
export interface LawAnalyticsReport {
  dimension: LawAnalyticsDimension | null;
  period: { createdFrom: string | null; createdTo: string | null };
  generatedAt: string;
  dueSoonDays: number;
  minimumGroupSize: number;
  /** Nulo quando um grupo foi suprimido, para não permitir deduzir suas contagens. */
  totals: LawAnalyticsCounts | null;
  groups: LawAnalyticsGroup[];
}
/** REI-520: registros gerenciais de cumprimento por destinatário. */
export type LawComplianceEventKind = 'attempt' | 'return' | 'partial' | 'complied' | 'not_complied';
export type LawRecipientStatus = 'pending' | 'attempted' | 'returned' | 'partial' | 'complied' | 'not_complied';
export declare const LAW_COMPLIANCE_EVENT_KINDS: readonly LawComplianceEventKind[];
export declare const LAW_RECIPIENT_STATUSES: readonly LawRecipientStatus[];
export declare const LAW_COMPLIANCE_CLOSURE: 'closure';
export interface LawExpeditionRecipientRegistration { name: string }
export interface LawComplianceEventInput { kind: LawComplianceEventKind; reason?: string; observation?: string; occurredAt?: string }
export interface LawComplianceClosure { observation?: string }
export declare const lawExpeditionRecipientRegistrationSchema: Readonly<Record<string, unknown>>;
export declare const lawComplianceEventSchema: Readonly<Record<string, unknown>>;
export declare const lawComplianceClosureSchema: Readonly<Record<string, unknown>>;

/**
 * Cadastro de pessoas (REI-512, REI-701): dados da própria pessoa. O papel (réu, vítima, testemunha, advogado…) não é da
 * pessoa: fica no vínculo com cada processo, porque a mesma pessoa pode ter papéis diferentes em cada um.
 */
export type LawPersonNature = 'natural' | 'legal';
export declare const LAW_PERSON_NATURES: readonly LawPersonNature[];
export type LawPersonDocumentType = 'cpf' | 'cnpj' | 'rg' | 'cnh' | 'passport' | 'oab' | 'other';
export declare const LAW_PERSON_DOCUMENT_TYPES: readonly LawPersonDocumentType[];
export declare const LAW_PERSON_DOCUMENT_TYPES_BY_NATURE: Readonly<Record<LawPersonNature, readonly LawPersonDocumentType[]>>;
export declare const LAW_BRAZIL_STATES: readonly string[];
export declare const LAW_PERSON_LIST_MAX: number;
export interface LawPersonDocument {
  type: LawPersonDocumentType;
  /** CPF só com os 11 dígitos; CNPJ só com os 14. */
  number: string;
  /** Órgão emissor e UF, por exemplo "SSP/BA". */
  issuer?: string | null;
  /** REI-842: número mascarado pela ficha; na edição, o item mascarado mantém o número gravado. */
  masked?: boolean;
}
export type LawContactSource = 'person' | 'case_file' | 'police' | 'court_system' | 'third_party' | 'other';
export declare const LAW_CONTACT_SOURCES: readonly LawContactSource[];
export declare const LAW_CONTACT_SOURCE_LABELS: Readonly<Record<LawContactSource, string>>;
/** Procedência de um contato (REI-842). */
export interface LawContactProvenance {
  source: LawContactSource;
  informedBy?: string | null;
  /** AAAA-MM-DD. */
  informedAt?: string | null;
  /** Instante da conferência; nulo enquanto não conferido. */
  verifiedAt?: string | null;
}
export declare const lawContactProvenanceSchema: Record<string, unknown>;
export declare function isLawContactProvenance(value: unknown): value is LawContactProvenance;
export interface LawPersonAddress {
  street: string;
  number?: string | null;
  complement?: string | null;
  district?: string | null;
  city: string;
  /** UF. */
  state: string;
  /** CEP só com os 8 dígitos. */
  postalCode?: string | null;
  provenance?: LawContactProvenance | null;
}
export type LawPhoneCategory = 'mobile' | 'landline';
export declare const LAW_PHONE_CATEGORIES: readonly LawPhoneCategory[];
export declare const LAW_BRAZIL_DDD: readonly string[];
/** Categoria do número brasileiro (celular ou fixo); nula se o DDD ou o tamanho não servem, ou se é estrangeiro. */
export declare function lawPhoneCategoryOf(number: string): LawPhoneCategory | null;
export interface LawPersonPhone {
  /** Só dígitos, com DDD; "+" opcional para número estrangeiro. */
  number: string;
  label?: string | null;
  /** Celular ou fixo; deve combinar com o número brasileiro. Na leitura, sempre vem preenchida para número brasileiro. */
  category?: LawPhoneCategory | null;
  /** Telefone principal; no máximo um por pessoa. */
  primary?: boolean;
  provenance?: LawContactProvenance | null;
}
/** Canal WhatsApp: só registra o número, sem envio de mensagens. */
export interface LawPersonWhatsapp {
  number: string;
  label?: string | null;
  primary?: boolean;
  provenance?: LawContactProvenance | null;
}
export interface LawPersonProcess {
  cnj: string;
  role: LawProcessPersonRole;
  /** Nome do papel pela classe do processo. */
  roleLabel?: string;
  className: string | null;
  confidentialityLevel: number;
  linkedAt: string;
}
export interface LawPersonProcesses { processes: LawPersonProcess[] }
export declare const lawPersonProcessSchema: Record<string, unknown>;
export declare const lawPersonProcessesSchema: Record<string, unknown>;
/** Uma linha da árvore de órgãos da ficha (REI-799): o pai, o nível (1 a 6) e as contagens. */
export interface LawOrganNode {
  id: string;
  parentId: string | null;
  level: number;
  fullName: string;
  tradeName: string | null;
  /** Subordinados diretos. */
  subordinates: number;
  /** Processos em que o órgão atua e que o perfil pode ler; nulo quando o perfil não lê processos. */
  processes: number | null;
}
/** Árvore recuada do órgão de nível mais alto até o último subordinado, em profundidade e em ordem alfabética. */
export interface LawOrganStructure {
  currentId: string;
  rootId: string;
  /** A árvore passou do teto de linhas e foi cortada. */
  truncated: boolean;
  nodes: LawOrganNode[];
}
export declare const lawOrganNodeSchema: { type: 'object'; additionalProperties: false; required: readonly string[]; properties: Record<string, unknown> };
export declare const lawOrganStructureSchema: { type: 'object'; additionalProperties: false; required: readonly string[]; properties: Record<string, unknown> };
export declare function isLawOrganNode(value: unknown): value is LawOrganNode;
export declare function isLawOrganStructure(value: unknown): value is LawOrganStructure;
export declare const lawPersonWhatsappSchema: Record<string, unknown>;
export declare function isLawPersonWhatsapp(value: unknown): value is LawPersonWhatsapp;
export interface LawPersonEmail {
  address: string;
  provenance?: LawContactProvenance | null;
}
/** Vínculo de uma pessoa física com uma pessoa jurídica, como enviado no cadastro. */
export interface LawPersonCompanyLink {
  companyId: string;
  /** Função no vínculo: sócio, representante legal, empregado… */
  role?: string | null;
}
/** Níveis da árvore de órgãos (REI-799), contando o de cima e o último subordinado. */
export declare const LAW_ORGAN_MAX_DEPTH: 6;
/** Separador do caminho de um órgão: "Polícia Civil › DPM › 1ª DT". */
export declare const LAW_ORGAN_PATH_SEPARATOR: ' › ';
export interface LawPerson {
  organizationId: string;
  unitId: string;
  id: string;
  nature: LawPersonNature;
  /** Nome completo; na pessoa jurídica, a razão social. */
  fullName: string;
  /** Nome fantasia, só da pessoa jurídica. */
  tradeName: string | null;
  /** AAAA-MM-DD: nascimento, ou constituição na pessoa jurídica. */
  birthDate: string | null;
  /** Naturalidade, por exemplo "Salvador/BA"; só da pessoa física. */
  birthplace: string | null;
  /** Órgão superior (REI-799): outra pessoa jurídica da mesma unidade; só a jurídica tem. */
  parentId?: string | null;
  /** Sigilo da pessoa (REI-842), de 0 a 5 como o do processo. */
  confidentialityLevel?: number;
  /** Status "réu preso": há ao menos uma prisão ativa. Ausente quando a rota não o calcula. */
  detained?: boolean;
  createdAt: string;
  updatedAt: string;
}
/** Documento principal na lista, mascarado pelo servidor (`***.***.*47-25`); nunca o número inteiro. */
export interface LawPersonMaskedDocument {
  type: LawPersonDocumentType;
  masked: string;
}
/** Linha da lista e da busca de pessoas: distingue homônimos pelo documento mascarado e pela cidade (REI-771). */
export interface LawPersonListItem extends LawPerson, Partial<LawPersonLabels> {
  document: LawPersonMaskedDocument | null;
  city: string | null;
  /** Caminho abreviado dos órgãos acima ("Polícia Civil › DPM"); nulo ou ausente sem órgão superior (REI-799). */
  parentPath?: string | null;
}
export declare const lawPersonMaskedDocumentSchema: { type: 'object'; additionalProperties: false; required: readonly string[]; properties: Record<string, unknown> };
export declare const lawPersonListItemSchema: { type: 'object'; additionalProperties: false; required: readonly string[]; properties: Record<string, unknown> };
/** Página da lista de pessoas; `nextCursor` opaco, só para a mesma busca, `null` no fim. */
export interface LawPeopleListPage {
  people: LawPersonListItem[];
  nextCursor: string | null;
}
export declare const LAW_PEOPLE_CURSOR_MAX_LENGTH: 512;
export declare const lawPeopleListPageSchema: { type: 'object'; additionalProperties: false; required: readonly string[]; properties: Record<string, unknown> };
export interface LawPersonDetail extends LawPerson, Partial<LawPersonLabels> {
  documents: LawPersonDocument[];
  addresses: LawPersonAddress[];
  phones: LawPersonPhone[];
  whatsapps: LawPersonWhatsapp[];
  emails: LawPersonEmail[];
  /** Pessoas jurídicas a que esta pessoa física está vinculada. */
  companies: { companyId: string; companyName: string; role: string | null }[];
  /** Pessoas físicas vinculadas a esta pessoa jurídica. */
  members: { personId: string; fullName: string; role: string | null }[];
  /** Órgão superior com o caminho completo até ele ("Polícia Civil › DPM"); nulo sem órgão superior (REI-799). */
  parent?: { id: string; label: string } | null;
  /** Sigilo acima do que o perfil lê: documentos e contatos vêm vazios (REI-842). */
  restricted?: boolean;
}
/** Profissões e etiquetas de um contato, ou as em uso na unidade. */
export interface LawPersonLabels { professions: string[]; tags: string[] }
export declare const LAW_PERSON_LABEL_MAX_LENGTH: 60;
export declare const LAW_PROFESSION_SUGGESTIONS: readonly string[];
export declare const lawPersonLabelsSchema: Record<string, unknown>;
export interface LawPersonRegistration {
  /** Só da pessoa física. */
  professions?: string[];
  tags?: string[];
  /** Sem natureza, a pessoa é física. */
  nature?: LawPersonNature;
  fullName: string;
  tradeName?: string | null;
  birthDate?: string | null;
  birthplace?: string | null;
  documents?: LawPersonDocument[];
  addresses?: LawPersonAddress[];
  phones?: LawPersonPhone[];
  whatsapps?: LawPersonWhatsapp[];
  emails?: LawPersonEmail[];
  companies?: LawPersonCompanyLink[];
  /** Confirma o cadastro mesmo havendo pessoa de mesmo nome na unidade; fica na auditoria, não no cadastro. */
  confirmDuplicateName?: boolean;
  /** Órgão superior (REI-799): só pessoa jurídica, da mesma unidade, sem ciclo e até 6 níveis. Nulo desvincula. */
  parentId?: string | null;
  /** Sigilo da pessoa (REI-842); só quem lê todos os graus muda. */
  confidentialityLevel?: number;
}
export type LawPersonUpdate = Partial<Omit<LawPersonRegistration, 'nature'>>;
export declare const lawPersonDocumentSchema: Record<string, unknown>;
export declare const lawPersonAddressSchema: Record<string, unknown>;
export declare const lawPersonPhoneSchema: Record<string, unknown>;
export declare const lawPersonEmailSchema: Record<string, unknown>;
export declare const lawPersonRegistrationSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['fullName'];
  properties: Record<string, Record<string, unknown>>;
};
export declare const lawPersonSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly string[];
  properties: Record<string, unknown>;
};
export declare const lawPersonCompanyLinkSchema: Record<string, unknown>;
export declare const lawPersonUpdateSchema: Record<string, unknown>;
export declare const lawPersonDetailSchema: Record<string, unknown>;
/** Resumo da Gestão do Sistema: cada número é nulo quando o perfil não tem a permissão que o protege. */
export interface LawSystemSummary {
  /** Usuários ativos na unidade. */
  members: number | null;
  suspended: number | null;
  /** Usuários ativos sem CPF vinculado. */
  withoutCpf: number | null;
  profiles: number | null;
  /** Alterações de perfis e de acesso nos últimos 7 dias. */
  accessChanges: number | null;
  generatedAt: string;
}
export declare const lawSystemSummarySchema: Record<string, unknown>;
/** Painel de Gestão de Pessoas (REI-701): contagens de todo o cadastro da unidade, calculadas no servidor. */
export interface LawPeopleSummary {
  total: number;
  natural: number;
  legal: number;
  /** Cadastradas nos últimos 30 dias. */
  recent: number;
  /** Pessoas distintas por papel nos processos (REI-707). */
  byRole?: Record<LawProcessPersonRole, number>;
  generatedAt: string;
}
export declare const lawPeopleSummarySchema: Record<string, unknown>;
export declare function isLawPersonDocument(value: unknown): value is LawPersonDocument;
export declare function isLawPersonAddress(value: unknown): value is LawPersonAddress;
export declare function isLawPersonPhone(value: unknown): value is LawPersonPhone;
export declare function isLawPersonEmail(value: unknown): value is LawPersonEmail;
export declare function isLawPersonCompanyLink(value: unknown): value is LawPersonCompanyLink;
export declare function isLawPersonDataOfNature(value: LawPersonUpdate, nature: LawPersonNature): boolean;
export declare function isLawBirthDate(value: unknown, today?: string): value is string;
export declare function isLawPersonRegistration(value: unknown): value is LawPersonRegistration;
export declare function isLawPersonUpdate(value: unknown): value is LawPersonUpdate;
export declare function isLawPerson(value: unknown): value is LawPerson;
export declare function isLawPersonListItem(value: unknown): value is LawPersonListItem;
export declare function isLawPeopleListPage(value: unknown): value is LawPeopleListPage;

/** Etapa atual de uma tarefa nascida de um modelo de tarefa, com o tempo máximo da etapa (REI-662). */
export interface LawTaskModelStageState {
  stages: readonly { position: number; name: string; maximumDays: number; notify: LawTaskModelStageNotify; nature: LawTaskModelStageNature; transitions: readonly number[] }[];
  current: number;
  enteredAt: string;
  dueAt: string;
  overdue: boolean;
}

/** Setor da vara (REI-681): responsável, suplente e fila. */
export type LawSectorHealth = 'complete' | 'no_deputy' | 'no_responsible';
/** `alsoIn`: outros setores ativos de quem não é chefia nem magistrado, o que fere a regra de um setor por servidor (REI-702). */
export interface LawSectorPerson { subject: string; displayName: string | null; active: boolean; alsoIn?: readonly string[] }
export interface LawSector {
  id: string; name: string; headTitle: string | null; status: 'active' | 'archived';
  responsible: LawSectorPerson | null; deputy: LawSectorPerson | null; queue: readonly LawSectorPerson[];
  /** Expedições que citam o setor como origem ou cumprimento. */
  inUse: number;
  health: LawSectorHealth;
}
export interface LawSectorInput { name: string; headTitle: string | null; responsibleSubject: string | null; deputySubject: string | null; queue: readonly string[] }

/** Permissões do Law (REI-837): a lista vem de `LAW_PERMISSION_CATALOG`. */
export type LawPermissionId =
  | 'work.read' | 'work.create' | 'work.update' | 'work.assign' | 'work.confirm_assignment' | 'work.catalog.manage'
  | 'process.read' | 'process.create' | 'person.read' | 'person.manage' | 'profiles.read' | 'profiles.manage'
  | 'unit.policies.manage' | 'substitutes.manage' | 'process.inclusions.manage' | 'audit.read' | 'agenda.manage'
  | 'absences.manage' | 'subscription.read' | 'members.invite' | 'process.catalog.manage' | 'person.delete'
  | 'person.document.reveal' | 'person.merge' | 'work.control_report.approve' | 'process.alerts.manage' | 'process.prescription.review'
  | 'unit.competences.manage';
export type LawPermissionGroupId = 'work' | 'governance' | 'agenda';
export interface LawPermissionCatalogEntry { id: LawPermissionId; label: string; group: LawPermissionGroupId | null }
export declare const LAW_PERMISSION_CATALOG: readonly LawPermissionCatalogEntry[];
export declare const LAW_PERMISSION_IDS: readonly LawPermissionId[];
export declare const LAW_PERMISSION_GROUPS: readonly { id: LawPermissionGroupId; title: string }[];

/** Módulos assináveis do manifesto (REI-837). */
export type LawModuleKey = 'expedicoes' | 'processos' | 'pessoas' | 'pessoas.reus';
export interface LawApiNestedRule { under: string; segment: string }
export interface LawModuleManifestEntry<K extends string = LawModuleKey> {
  key: K;
  name: string;
  shortName: string;
  mark: string;
  webBase: string;
  readPermission: LawPermissionId;
  planCodes: readonly string[];
  requires: readonly K[];
  apiPrefixes: readonly string[];
  apiNested: readonly LawApiNestedRule[];
  addon?: boolean;
  /** Situação do módulo no Law. Ausente vale `available`. */
  stage?: LawModuleStage;
  /** Públicos que o módulo atende. */
  audiences?: readonly LawAudienceCode[];
  /** Recursos do módulo, como aparecem na oferta e nos direitos de uso. */
  features?: readonly LawModuleFeature[];
}
export type LawModuleStage = 'available' | 'beta' | 'soon';
export type LawAudienceCode = 'advocacia' | 'judiciario' | 'orgao_publico';
export interface LawModuleFeature { key: string; name: string }
export interface LawAudience { code: LawAudienceCode; label: string; segment: 'advocacia' | 'setor_publico'; profile: 'advocacia' | 'judicial' | 'orgao_publico'; segmentDefault: boolean }
export interface LawPlannedModule { key: string; name: string; planCodes: readonly string[]; stage: LawModuleStage; audiences: readonly LawAudienceCode[] }
export declare const LAW_AUDIENCES: readonly LawAudience[];
export declare const LAW_PLANNED_MODULES: readonly LawPlannedModule[];
/** Competências da unidade judiciária: complementos que a gestão importa e remove. */
export type LawCompetenceCode = 'criminal' | 'juri' | 'execucao_penal' | 'juizado_criminal' | 'juizado_civel' | 'civel' | 'familia' | 'fazenda_publica' | 'juizado_fazenda' | 'infancia';
export interface LawCompetence {
  code: LawCompetenceCode; label: string; stage: LawModuleStage; deadlineRule: LawDeadlineRule; deadlineBasis: string; doubleTermForPublicEntity: boolean;
  features: readonly string[]; controlLists: readonly LawControlListTemplate['key'][];
  legalPriorities: readonly LawLegalPriorityCode[];
}
export declare const LAW_COMPETENCES: readonly LawCompetence[];
export declare function lawCompetenceOffers(kind: 'features' | 'controlLists' | 'legalPriorities', item: string,
  active: readonly LawCompetenceCode[], competences?: readonly LawCompetence[]): boolean;
/** Etapa do rito, que agrupa as sugestões na tela Modelos, na ordem do objeto. */
export type LawTemplateStage = 'urgent' | 'start' | 'hearing' | 'jury' | 'decision' | 'enforcement' | 'incident';
export declare const LAW_TEMPLATE_STAGES: Readonly<Record<LawTemplateStage, string>>;
export interface LawTemplateSuggestion {
  key: string; stage: LawTemplateStage; competences: readonly LawCompetenceCode[]; name: string;
  /** O que conferir na lei antes de publicar. */
  note: string; tasks: readonly LawExpeditionTemplateTaskInput[]; questions: readonly LawTemplateQuestion[];
  /** Outros nomes com que a unidade já pode ter este modelo. */
  covers: readonly string[];
}
export declare const LAW_TEMPLATE_SUGGESTIONS: readonly LawTemplateSuggestion[];
export declare function lawSuggestionCovered(suggestion: LawTemplateSuggestion, names: readonly string[]): boolean;
export declare function lawTemplateSuggestions(active: readonly LawCompetenceCode[]): LawTemplateSuggestion[];
export declare const LAW_COMPETENCE_CODES: readonly LawCompetenceCode[];
export declare const LAW_CLASS_COMPETENCES: Readonly<Record<number, readonly LawCompetenceCode[]>>;
export declare function lawCompetenceForClass(chain: readonly number[], active: readonly LawCompetenceCode[]): LawCompetenceCode | null;
export declare function lawCompetenceDeadlineRule(competence: LawCompetenceCode | null, active: readonly LawCompetenceCode[]): LawDeadlineRule;
export declare function lawProcessOffers(kind: 'features' | 'controlLists' | 'legalPriorities', item: string,
  competence: LawCompetenceCode | null | undefined, active: readonly LawCompetenceCode[]): boolean;
export type LawUnitCompetenceStatus = 'active' | 'removed' | 'never';
export declare const LAW_UNIT_COMPETENCE_STATUSES: readonly LawUnitCompetenceStatus[];
export interface LawUnitCompetence { code: LawCompetenceCode; label: string; stage: LawModuleStage; status: LawUnitCompetenceStatus; since: string | null }
export type LawCompetenceUse = 'offered' | 'kept' | 'none';
export declare const LAW_COMPETENCE_USES: readonly LawCompetenceUse[];
export interface LawUnitCompetencesView { competences: LawUnitCompetence[]; canManage: boolean; prescription: LawCompetenceUse }
export declare const lawUnitCompetencesSchema: Record<string, unknown>;
export interface LawCompetenceImpact {
  code: LawCompetenceCode; action: 'import' | 'remove';
  /** Como a prescrição ficará depois da mudança. */
  prescription: LawCompetenceUse;
  /** Processos com imputação registrada; nulo para quem não lê todos os graus de sigilo. */
  chargedProcesses: number | null;
  /** Listas da unidade que continuam em uso, e os modelos de lista que passam a ser oferecidos ou deixam de ser. */
  lists: string[]; offeredLists: string[];
  /** Modelos de expedição que passam a ser sugeridos ou deixam de ser. */
  suggestedTemplates: string[];
}
export declare const lawCompetenceImpactSchema: Record<string, unknown>;
export declare function lawCatalogCode(code: string, manifest?: readonly LawModuleManifestEntry<string>[], planned?: readonly LawPlannedModule[]):
  { status: LawModuleStage; key: string; name: string } | { status: 'unknown'; key: null; name: null };
export declare const LAW_MODULE_MANIFEST: readonly LawModuleManifestEntry[];
export declare const LAW_CORE_MODULE: { key: 'sistema'; name: string; shortName: 'Sistema'; mark: string; webBase: string; readPermission: LawPermissionId };
export declare const LAW_CORE_API_PREFIXES: readonly string[];
export declare const LAW_CORE_API_NESTED: readonly LawApiNestedRule[];
export declare function lawModuleForApiPath<K extends string = LawModuleKey>(pathname: string, manifest?: readonly LawModuleManifestEntry<K>[]): K | null;
export interface LawPlanSnapshot { status: string; modules: ReadonlyArray<{ code: string; status: string }> }
export type LawModulePlanDecision<K extends string = LawModuleKey> =
  | { allowed: true }
  | { allowed: false; module: K; reason: 'not_in_plan' | 'inactive'; status: string | null };
export declare function lawModulePlanDecision<K extends string = LawModuleKey>(plan: LawPlanSnapshot | null, key: K, manifest?: readonly LawModuleManifestEntry<K>[]): LawModulePlanDecision<K>;

/** Papéis do Law (REI-838). */
export type LawRoleCode = 'administrator' | 'judge' | 'lead' | 'server';
export interface LawRoleCatalogEntry {
  code: LawRoleCode;
  label: string;
  cloudRoles: readonly string[];
  lawOnly?: boolean;
  defaultPermissions: readonly LawPermissionId[];
}
export declare const LAW_ROLE_CATALOG: readonly LawRoleCatalogEntry[];
export declare const LAW_ROLE_CODES: readonly LawRoleCode[];
export declare const LAW_CLOUD_ROLES_WITHOUT_ACCESS: readonly string[];
export declare const LAW_CLOUD_ROLE_MAP: Readonly<Record<string, LawRoleCode>>;
export declare const LAW_PROJECTED_ROLES: readonly LawRoleCode[];
export declare const LAW_CLOUD_CAPABILITY_MAP: Readonly<Record<string, LawPermissionId | null>>;
export interface LawPermissionLock {
  roles: readonly LawRoleCode[];
  match: 'primary' | 'any';
  requires?: LawPermissionId;
  nonDelegable?: boolean;
  alwaysFor?: readonly LawRoleCode[];
}
export declare const LAW_PERMISSION_LOCKS: Readonly<Partial<Record<LawPermissionId, LawPermissionLock>>>;
export declare function lawPermissionLockAllows(permission: LawPermissionId, primary: LawRoleCode, roles: readonly LawRoleCode[], permissions?: readonly LawPermissionId[]): boolean;
export declare function lawProfileMayHold(baseRole: LawRoleCode, permission: LawPermissionId): boolean;

/** Central de avisos (REI-840). */
export type LawBondType = 'effective' | 'commissioned' | 'intern' | 'resident' | 'seconded' | 'volunteer' | 'outsourced';
export declare const LAW_BOND_TYPES: readonly LawBondType[];
export declare const LAW_TEMPORARY_BOND_TYPES: readonly LawBondType[];
export declare const LAW_BOND_TYPE_LABELS: Readonly<Record<LawBondType, string>>;
export type LawSystemNoticeType = 'invite' | 'permission_changed' | 'deadline_adjusted' | 'calendar_changed' | 'consultation_failed' | 'control_report' | 'access_lifecycle' | 'test' | 'prescription' | 'idle_process' | 'custody_signal' | 'message_credits' | 'suggestion' | 'beta_reminder';
export type LawNoticePreferenceType = LawSystemNoticeType | 'tasks';
export type LawNoticeChannel = 'email' | 'telegram' | 'whatsapp';
export type LawNoticeFrequency = 'immediate' | 'digest' | 'off';
export declare const LAW_SYSTEM_NOTICE_TYPES: readonly LawSystemNoticeType[];
export declare const LAW_NOTICE_PREFERENCE_TYPES: readonly LawNoticePreferenceType[];
export declare const LAW_NOTICE_CHANNELS: readonly LawNoticeChannel[];
export declare const LAW_NOTICE_FREQUENCIES: readonly LawNoticeFrequency[];
export declare const LAW_NOTICE_TYPE_LABELS: Readonly<Record<LawNoticePreferenceType, string>>;
export declare function lawDefaultNoticeFrequency(type: LawNoticePreferenceType, channel: LawNoticeChannel): LawNoticeFrequency;
export declare function lawNoticeFrequencyAllowed(type: LawNoticePreferenceType, frequency: string): frequency is LawNoticeFrequency;
export interface LawSystemNotice {
  id: string;
  type: LawSystemNoticeType;
  title: string;
  link: string | null;
  createdAt: string;
  read: boolean;
}
export interface LawNoticeBell {
  /** Avisos do sistema e de tarefas ainda não lidos. */
  unread: number;
  notices: LawSystemNotice[];
  /** Avisos de tarefas não lidos, somados de todos os espaços; nulo para quem não lê tarefas. */
  tasksUnread: number | null;
  /** Avisos do Fokus Cloud no período marcado, para a faixa do topo. */
  platform: LawPlatformNotice[];
  /** Período beta da unidade em curso, para o destaque do menu; nulo ou ausente quando não há. */
  beta?: LawBetaPeriod | null;
}
/** Período beta da unidade, em dias civis AAAA-MM-DD, e quantos dias faltam (0 no último). */
export interface LawBetaPeriod { startsOn: string; endsOn: string; daysLeft: number }
export type LawSuggestionKind = 'problema' | 'melhoria' | 'funcionalidade';
export type LawSuggestionModule = 'inicio' | 'expedicoes' | 'processos' | 'pessoas' | 'sistema' | 'geral' | 'novo';
export type LawSuggestionStatus = 'recebida' | 'em_analise' | 'planejada' | 'em_desenvolvimento' | 'concluida' | 'rejeitada' | 'repetida';
export type LawBetaRating = 'ajudando' | 'pode_melhorar' | 'atrapalhando';
export declare const LAW_SUGGESTION_KINDS: readonly LawSuggestionKind[];
export declare const LAW_SUGGESTION_KIND_LABELS: Readonly<Record<LawSuggestionKind, string>>;
export declare const LAW_SUGGESTION_MODULES: readonly LawSuggestionModule[];
export declare const LAW_SUGGESTION_MODULE_LABELS: Readonly<Record<LawSuggestionModule, string>>;
export declare const LAW_SUGGESTION_STATUSES: readonly LawSuggestionStatus[];
export declare const LAW_BETA_RATINGS: readonly LawBetaRating[];
export declare function lawSuggestionStatusLabel(status: LawSuggestionStatus, kind: LawSuggestionKind): string;
export declare function lawSensitiveText(text: string): 'número de processo' | 'CPF' | null;
export interface LawSuggestion {
  id: number;
  /** Código para conversar sobre ela, como SG-0012. */
  code: string;
  kind: LawSuggestionKind;
  module: LawSuggestionModule;
  status: LawSuggestionStatus;
  title: string;
  text: string;
  /** O que o próprio autor escreveu, quando a equipe publicou outro texto; nulo para os demais. */
  original: { title: string; text: string } | null;
  reply: string | null;
  mine: boolean;
  /** Visível a todas as unidades; falso, só o autor vê. */
  published: boolean;
  /** Pessoas que precisam, contado o autor. */
  votes: number;
  /** Quem pergunta marcou "também preciso". */
  wanted: boolean;
  /** Código da sugestão principal, quando esta foi unida a outra. */
  mergedInto: string | null;
  createdAt: string;
  statusAt: string;
}
export interface LawSuggestionPage { items: LawSuggestion[]; total: number; page: number; lastPage: number }
/** Aviso escrito pela equipe do Fokus Cloud: manutenção, instabilidade ou comunicado. */
export type LawPlatformNoticeKind = 'manutencao' | 'instabilidade' | 'comunicado';
export declare const LAW_PLATFORM_NOTICE_KINDS: readonly LawPlatformNoticeKind[];
export interface LawPlatformNotice {
  id: string;
  kind: LawPlatformNoticeKind;
  message: string;
}
export interface LawNoticePreference {
  type: LawNoticePreferenceType;
  channel: LawNoticeChannel;
  frequency: LawNoticeFrequency;
}

/** E-mail em que a própria pessoa recebe os avisos do Law, confirmado por código. */
export declare const LAW_NOTICE_CONTACT_CODE_MINUTES: number;
export interface LawNoticeContact {
  /** O servidor envia e-mail. */
  available: boolean;
  /** Endereço em uso, mascarado. */
  email: string | null;
  /** De onde veio o endereço em uso: o cadastro no Fokus Cloud ou digitado e confirmado por código. */
  source?: 'account' | 'typed' | null;
  /** E-mail do cadastro, mascarado; nulo até a primeira entrada no Law depois de 01/01/2027. */
  account?: string | null;
  /** Endereço à espera do código, inteiro, para quem o digitou conferir. */
  pending: { address: string; expiresAt: string; resendAt: string } | null;
}
export declare const lawNoticeContactInputSchema: Record<string, unknown>;
export declare const lawNoticeContactCodeSchema: Record<string, unknown>;
export declare const lawNoticeContactSchema: Record<string, unknown>;

/** Avisos pelo WhatsApp: a conexão da pessoa e a situação do canal na unidade. */
export declare const LAW_WHATSAPP_LINK_MINUTES: number;
export declare const LAW_WHATSAPP_DAILY_LIMIT_MAX: number;
/** Quem recebe na unidade: a equipe toda ou só as pessoas escolhidas pela administração ou chefia. */
export type LawWhatsAppAudience = 'all' | 'chosen';
export declare const LAW_WHATSAPP_AUDIENCES: readonly LawWhatsAppAudience[];
export interface LawWhatsAppSettings { enabled: boolean; /** Mensagens por pessoa em 24 horas. */ dailyLimit: number; audience?: LawWhatsAppAudience; /** Escolhidos, pela conta. */ members?: string[] }
export interface LawWhatsAppMember { subject: string; name: string | null; /** Há número conectado. */ connected: boolean; chosen: boolean }
export declare const lawWhatsAppMembersSchema: Record<string, unknown>;
export interface LawWhatsApp {
  /** O Law tem a conta do WhatsApp configurada. */
  available: boolean;
  /** Número conectado, mascarado. */
  connected: string | null;
  /** Até quando vale o pedido de conexão em andamento. */
  pending: string | null;
  /** Abre o WhatsApp com a mensagem pronta. Só na resposta ao pedido: o código não fica guardado. */
  link: string | null;
  /** `ready`: o modelo de mensagem está aprovado na Meta e o envio não está suspenso. */
  /** A pessoa está entre quem recebe na unidade. */
  allowed: boolean;
  unit: { enabled: boolean; dailyLimit: number; audience: LawWhatsAppAudience; balance: number; ready: boolean; canManage: boolean };
}
export declare const lawWhatsAppSettingsInputSchema: Record<string, unknown>;
export declare const lawWhatsAppSchema: Record<string, unknown>;

/** Saldo e extrato dos créditos pré-pagos do WhatsApp na unidade. Um crédito vale uma mensagem. */
export interface LawMessageCredits {
  /** O servidor já envia pelo WhatsApp. */
  sending: boolean;
  balance: number;
  /** Tudo o que a unidade já recebeu; zero quando nunca teve crédito. */
  granted: number;
  /** O primeiro dia em que algum crédito vence, e quantos vencem nele. */
  nextExpiry: { day: string; amount: number } | null;
  usedLast30Days: number;
  /** Últimos 90 dias, do mais recente ao mais antigo: o que entrou, venceu ou foi devolvido e o total de mensagens de cada dia. */
  entries: Array<{ day: string; kind: 'courtesy' | 'top_up' | 'monthly' | 'use' | 'expired' | 'refund'; amount: number }>;
}
export declare const lawMessageCreditsSchema: Record<string, unknown>;

/** Compra de créditos do WhatsApp pelo administrador da unidade. Preços, pagamentos e regras são do Fokus Cloud. */
export type LawMessageCreditOrderStatus = 'aguardando_pagamento' | 'pago' | 'devolvendo' | 'devolvido' | 'estornado';
export declare const LAW_MESSAGE_CREDIT_ORDER_STATUSES: readonly LawMessageCreditOrderStatus[];
export interface LawMessageCreditOrder {
  id: string; kind: 'top_up' | 'monthly'; credits: number; /** Em reais. */ amount: number; status: LawMessageCreditOrderStatus;
  createdAt: string; paidAt: string | null; expiresAt: string | null; /** Pagamento em aberto. */ checkoutUrl: string | null; refundable: boolean; refundAmount: number | null;
}
export interface LawMessageCreditSales {
  open: boolean; refundDays: number; topUpMonths: number; monthlyMonths: number; sizes: Array<{ credits: number; amount: number }>;
  /** Por que o pacote mensal não pode ser contratado, ou nulo. */
  monthlyRefusal: string | null; pack: { credits: number; amount: number } | null; orders: LawMessageCreditOrder[];
}
export interface LawMessageCreditPackResult { /** Falso enquanto o Mercado Pago não confirma a fatura sem o pacote. */ confirmed: boolean; sales: LawMessageCreditSales }
export interface LawMessageCreditRefund { result: 'refunded' | 'in_progress' | 'nothing_left'; amount: number | null; credits: number | null; sales: LawMessageCreditSales }
export declare const lawMessageCreditSalesSchema: Record<string, unknown>;
export declare const lawMessageCreditOrderInputSchema: Record<string, unknown>;
export declare const lawMessageCreditPackInputSchema: Record<string, unknown>;
export declare const lawMessageCreditPackResultSchema: Record<string, unknown>;
export declare const lawMessageCreditRefundSchema: Record<string, unknown>;

/** Motor de prazos (REI-841). */
export type LawDeadlineRule = 'CPP_798' | 'CPC_219';
export declare const LAW_DEADLINE_RULES: readonly LawDeadlineRule[];
export declare const LAW_DEADLINE_RULE_LABELS: Readonly<Record<LawDeadlineRule, string>>;
/** A regra que o modelo de tarefa guarda. A tarefa criada guarda sempre a concreta, `LawDeadlineRule`. */
export type LawTaskDeadlineRule = LawDeadlineRule | 'COMPETENCE';
export declare const LAW_TASK_DEADLINE_RULES: readonly LawTaskDeadlineRule[];
export declare const LAW_TASK_DEADLINE_RULE_LABELS: Readonly<Record<LawTaskDeadlineRule, string>>;
export type LawRecessReason = 'detained' | 'domestic_violence' | 'court_order';
export declare const LAW_RECESS_PRIORITY_CODES: readonly LawLegalPriorityCode[];
export declare const LAW_RECESS_CLASS_CODE: number;
/** Por que o prazo do processo corre no recesso, ou nulo quando ele fica suspenso. */
export declare function lawRecessReason(process: { legalPriorities: readonly LawLegalPriorityCode[]; classCode: number | null; deadlinesRunInRecess?: boolean;
  competence?: LawCompetenceCode | null }): LawRecessReason | null;
/** Se a competência tem processos em que o prazo corre no recesso: a exceção é do CPP. */
export declare function lawRecessHasExceptions(competence: LawCompetenceCode | null | undefined): boolean;
export declare function lawEventSuspendsDeadlines(event: { coverage: 'full' | 'half'; suspendsDeadlines?: boolean | null }): boolean;
export type LawHolidayKind = 'national_holiday' | 'state_holiday' | 'municipal_holiday' | 'optional_point' | 'recess' | 'no_office_day';
export interface LawSuggestedHoliday {
  startsOn: string;
  endsOn: string;
  kind: LawHolidayKind;
  description: string;
  coverage: 'full' | 'half';
  /** Só no evento que foge do padrão da abrangência. */
  suspendsDeadlines?: boolean;
  /** Começa desmarcado: depende do regimento do tribunal e muda os prazos. */
  optional?: boolean;
}
export declare function lawEasterSunday(year: number): string;
export declare function lawNationalHolidays(year: number): LawSuggestedHoliday[];

export type LawPersonDuplicateReason = 'same_name' | 'name_birth_date' | 'document_hint';
export declare const LAW_PERSON_DUPLICATE_REASONS: readonly LawPersonDuplicateReason[];
export declare const LAW_PERSON_DUPLICATE_REASON_LABELS: Readonly<Record<LawPersonDuplicateReason, string>>;
/** Possível duplicata (REI-842): sinal para a unificação manual, nunca um bloqueio. */
export interface LawPersonDuplicate {
  id: string;
  fullName: string;
  birthDate: string | null;
  document: LawPersonMaskedDocument | null;
  reasons: LawPersonDuplicateReason[];
}
export interface LawPersonMergeInput { absorbedId: string; reason: string }
/** Unificação registrada (REI-842); desfazer devolve a absorvida com os vínculos que tinha. */
export interface LawPersonMerge {
  id: string;
  survivorId: string;
  absorbedId: string;
  absorbedName: string;
  reason: string;
  mergedAt: string;
  undoneAt: string | null;
  moved: Record<string, number>;
}
export declare const LAW_PERSON_DUPLICATE_PAIRS_LIMIT: 50;
/** Contato de um par na revisão de duplicados: o bastante para distinguir homônimos, com o documento mascarado. */
export interface LawDuplicatePerson {
  id: string; fullName: string; nature: LawPersonNature; birthDate: string | null; document: LawPersonMaskedDocument | null;
  city: string | null; processes: number; createdAt: string;
}
export interface LawPersonDuplicatePair { people: [LawDuplicatePerson, LawDuplicatePerson]; reasons: LawPersonDuplicateReason[] }
export interface LawPersonDuplicatePairs { pairs: LawPersonDuplicatePair[]; more: boolean; dismissed: number }
export declare const lawPersonDuplicatePairsSchema: Record<string, unknown>;
export declare const lawPersonDuplicatePairInputSchema: Record<string, unknown>;
export declare const lawPeopleTaxIdSearchSchema: Record<string, unknown>;
/** Os dígitos do CPF ou do CNPJ, se o texto for só um deles; senão, nulo. */
export declare function lawCnpjText(text: string): string;
export declare function isLawCnpj(value: unknown): boolean;
export declare function lawTaxIdQuery(text: string): string | null;

export declare const LAW_PEOPLE_IMPORT_MAX_ROWS: 500;
export declare const LAW_PEOPLE_IMPORT_MAX_CHARS: 700_000;
export declare const LAW_PEOPLE_EXPORT_MAX: 5000;
export declare const LAW_PEOPLE_TRANSFER_COLUMNS: readonly string[];
export type LawPeopleImportStatus = 'ready' | 'same_name' | 'existing' | 'invalid';
export type LawPeopleImportProblem = 'name' | 'nature' | 'cpf' | 'cnpj' | 'birth_date' | 'phone' | 'whatsapp' | 'email' | 'address' | 'postal_code'
  | 'nature_fields' | 'too_long' | 'tax_id_registered' | 'tax_id_repeated' | 'not_saved';
export declare const LAW_PEOPLE_IMPORT_STATUSES: readonly LawPeopleImportStatus[];
export declare const LAW_PEOPLE_IMPORT_PROBLEMS: Readonly<Record<LawPeopleImportProblem, string>>;
export interface LawPeopleImportInput { content: string; confirmedLines?: number[] }
export interface LawPeopleImportRow {
  line: number; fullName: string; nature: LawPersonNature; document: LawPersonMaskedDocument | null; status: LawPeopleImportStatus; problems: LawPeopleImportProblem[];
}
export interface LawPeopleImportPreview { rows: LawPeopleImportRow[]; counts: Record<LawPeopleImportStatus, number>; ignoredColumns: string[] }
/** `left`: linhas que não entraram, com o motivo de cada uma. */
export interface LawPeopleImportResult { created: number; left: LawPeopleImportRow[] }
export interface LawPeopleExportInput { documents: boolean; nature?: LawPersonNature; query?: string; taxId?: string; profession?: string; tag?: string }
export interface LawPeopleExport { content: string; exported: number; withheld: number }
export declare const lawPeopleImportInputSchema: Record<string, unknown>;
export declare const lawPeopleImportPreviewSchema: Record<string, unknown>;
export declare const lawPeopleImportResultSchema: Record<string, unknown>;
export declare const lawPeopleExportInputSchema: Record<string, unknown>;
export declare const lawPeopleExportSchema: Record<string, unknown>;

export declare const lawPersonDuplicatesSchema: Record<string, unknown>;
export declare const lawPersonMergeInputSchema: Record<string, unknown>;
export declare const lawPersonMergeSchema: Record<string, unknown>;
export declare const lawPersonMergesSchema: Record<string, unknown>;
export declare const lawPersonRevealedDocumentsSchema: Record<string, unknown>;

/** Sistema › Integrações (REI-843): fila de consultas da unidade e tabelas da TPU. */
export interface LawIntegrationStatus {
  consultations: {
    available: boolean;
    sources: LawCourtSourceCode[];
    counts: Array<{ source: LawCourtSourceCode; status: 'pending' | 'running' | 'done' | 'failed'; total: number }>;
    failures: Array<{ reason: string; total: number }>;
    failed: Array<{ cnj: string; source: LawCourtSourceCode; reason: string | null; attempts: number; requestedAt: string | null }>;
    oldestPendingAt: string | null;
    restrictedProcesses: number;
    refresh: { enabled: boolean; maxAgeHours: number; workerIntervalMs: number };
  };
  tpu: {
    configured: boolean;
    tables: Array<{
      kind: 'class' | 'subject' | 'movement';
      active: number;
      removed: number;
      lastSuccessAt: string | null;
      lastRun: { status: 'running' | 'ok' | 'failed'; startedAt: string; finishedAt: string | null; items: number | null;
        deactivated: number | null; version: string | null; error: string | null } | null;
    }>;
  };
}

/** Prisões do réu (Jorge, 26/12/2026). */
export type LawCustodySituation = 'detained' | 'released';
export type LawCustodyType = 'flagrante' | 'temporary' | 'preventive' | 'sentence' | 'other';
export type LawCustodyEndReason = 'release' | 'revocation' | 'relaxation' | 'substitution' | 'sentence_served' | 'transfer' | 'mistake' | 'other';
export declare const LAW_CUSTODY_TYPES: readonly LawCustodyType[];
export declare const LAW_CUSTODY_TYPE_LABELS: Readonly<Record<LawCustodyType, string>>;
export declare const LAW_CUSTODY_END_REASONS: readonly LawCustodyEndReason[];
export declare const LAW_CUSTODY_END_REASON_LABELS: Readonly<Record<LawCustodyEndReason, string>>;
export interface LawCustodyInput {
  origin: 'process' | 'external'; type: LawCustodyType; startedOn: string; reviewBaseOn?: string | null; facility?: string | null;
  externalProcess?: string | null; externalCourt?: string | null;
}
export interface LawCustodyUpdate {
  type?: LawCustodyType; initialType?: LawCustodyType; startedOn?: string; reviewBaseOn?: string; facility?: string | null; externalProcess?: string | null; externalCourt?: string; checkedOn?: string;
}
export interface LawCustodyEnd { endedOn: string; reason: LawCustodyEndReason }
export interface LawCustody {
  id: string; origin: 'process' | 'other_process' | 'external'; cnj: string | null; type: LawCustodyType; startedOn: string; reviewBaseOn: string;
  facility: string | null; externalProcess: string | null; externalCourt: string | null; checkedOn: string | null; endedOn: string | null; endReason: LawCustodyEndReason | null;
  events: LawCustodyEvent[];
}
export type LawCustodyDecisionKind = 'decree' | 'conversion' | 'temporary_extension' | 'sentence' | 'review_kept' | 'release_denied' | 'kept_judgment' | 'flagrante_approved' | 'transfer' | 'other';
export type LawCustodyEventKind = 'start' | 'earlier' | LawCustodyDecisionKind;
/** `id` nulo: linha montada de um registro anterior ao histórico. `act`: título do andamento do DataJud. */
export interface LawCustodyEvent { id: string | null; kind: LawCustodyEventKind; on: string; type: LawCustodyType | null; facility: string | null; restartsReview: boolean; act: string | null; note: string | null; by: string | null; removable: boolean }
export interface LawCustodyDecisionInput { kind: LawCustodyDecisionKind; on: string; facility?: string | null; restartsReview?: boolean; actKey?: string | null; note?: string | null;
  /** Na conversão: o que a prisão era, quando o início ficou registrado já como preventiva. */
  fromType?: 'flagrante' | 'temporary' }
export declare const LAW_CUSTODY_DECISION_KINDS: readonly LawCustodyDecisionKind[];
export declare const LAW_CUSTODY_EVENT_KINDS: readonly LawCustodyEventKind[];
export declare const LAW_CUSTODY_EVENT_LABELS: Readonly<Record<LawCustodyEventKind, string>>;
export declare const LAW_CUSTODY_EVENT_TYPES: Readonly<Partial<Record<LawCustodyDecisionKind, LawCustodyType>>>;
export declare const LAW_CUSTODY_REVIEW_RESTART: Readonly<Partial<Record<LawCustodyDecisionKind, 'always' | 'yes' | 'no'>>>;
export declare const lawCustodyDecisionInputSchema: Record<string, unknown>;
export type LawProcessLinkKind = 'succession' | 'severance' | 'support';
export type LawProcessLinkRelation = 'origin' | 'severed_from' | 'current' | 'result' | 'severed' | 'sibling' | 'support' | 'supported';
export type LawSeveranceReason = 'absent' | 'detained' | 'circumstances' | 'other';
export declare const LAW_PROCESS_LINK_KINDS: readonly LawProcessLinkKind[];
export declare const LAW_PROCESS_LINK_RELATIONS: readonly LawProcessLinkRelation[];
export declare const LAW_SEVERANCE_REASONS: readonly LawSeveranceReason[];
export declare const LAW_SEVERANCE_REASON_LABELS: Readonly<Record<LawSeveranceReason, string>>;
/** Um processo da família. O que o perfil não pode abrir vem sem número, classe, situação nem pessoas. */
export interface LawProcessLinkItem {
  linkId: string | null; relation: LawProcessLinkRelation; cnj: string | null; className: string | null; situation: string | null;
  people: readonly string[]; reason: LawSeveranceReason | null; since: string | null;
}
export interface LawProcessLinkSuggestion { cnj: string; className: string | null; kind: LawProcessLinkKind; common: number }
export interface LawProcessLinks { items: readonly LawProcessLinkItem[]; suggestions: readonly LawProcessLinkSuggestion[] }
export interface LawLinkedCustody { type: LawCustodyType; startedOn: string }
export interface LawProcessImportPerson {
  personId: string; fullName: string; from: string; to: string; linked: boolean; refusal: 'role' | 'underage' | null;
  custody: LawLinkedCustody | null; lists: readonly string[]; charges: readonly { id: string; title: string; reference: string; factOn: string | null;
    /** Já cadastrado no processo que recebe: confirmar só encerra o da origem. */ exists: boolean }[];
}
export interface LawProcessImportPreview {
  cnj: string; className: string | null; situation: string | null; kind: LawProcessLinkKind; kinds: readonly LawProcessLinkKind[]; people: readonly LawProcessImportPerson[];
  subjects: readonly string[]; priorities: readonly LawLegalPriorityCode[]; secrecy: number | null;
}
export interface LawProcessImportInput {
  cnj: string; kind: 'succession' | 'support'; people: readonly string[]; charges: readonly string[]; archive: boolean; subjects: boolean; priorities: boolean; secrecy: boolean;
  /** O grau que a conferência mostrou: se mudou, o servidor pede para conferir de novo. */ shownSecrecy: number | null;
}
export interface LawProcessSeveranceView {
  defendants: readonly { personId: string; fullName: string; custody: LawLinkedCustody | null; lists: readonly string[]; charges: number; refusal: LawProcessImportPerson['refusal'] }[];
  others: readonly { personId: string; fullName: string; role: string; suggested: boolean; refusal: LawProcessImportPerson['refusal'] }[];
  lists: readonly { id: string; name: string; suggested: boolean }[];
  today: string;
}
export interface LawProcessSeveranceInput {
  cnj: string; reason: LawSeveranceReason; defendants: readonly string[]; others: readonly string[];
  suspended: readonly { personId: string; startedOn: string; listId: string | null }[];
}
export declare const lawProcessLinksSchema: Record<string, unknown>;
export declare const lawProcessImportPreviewSchema: Record<string, unknown>;
export declare const lawProcessImportInputSchema: Record<string, unknown>;
export declare const lawProcessSeveranceViewSchema: Record<string, unknown>;
export declare const lawProcessSeveranceInputSchema: Record<string, unknown>;
export interface LawPersonCustodies {
  personId: string; fullName: string; detained: boolean; situation: LawCustodySituation; custodies: LawCustody[];
  /** Há prisão ativa por processo que o perfil não pode abrir. */
  restrictedActive: boolean;
  /** Prazo da revisão periódica, da lista de réus presos. */
  reviewDays: number | null;
}
export declare const lawCustodyInputSchema: Record<string, unknown>;
export declare const lawCustodyUpdateSchema: Record<string, unknown>;
export declare const lawCustodyEndSchema: Record<string, unknown>;
export declare const lawCustodySchema: Record<string, unknown>;
export declare const lawPersonCustodiesSchema: Record<string, unknown>;

/** Listas de controle (Jorge, 26/12/2026). */
export type LawControlListFieldType = 'date' | 'text' | 'option' | 'boolean';
export type LawControlListSource = 'manual' | 'custody';
export interface LawControlListField { id: string; label: string; type: LawControlListFieldType; options: string[] }
export interface LawControlListFieldInput { id?: string; label: string; type: LawControlListFieldType; options?: readonly string[] }
export interface LawControlListInput {
  name: string; description: string | null; source: LawControlListSource; reviewDays: number | null; alertDays: number | null;
  fields: readonly LawControlListFieldInput[]; closeReasons: readonly string[];
  /** Relação em PDF. Ausente: não muda. Nula: a lista não gera relação. */
  report?: LawControlReportConfig | null;
  /** Setor que recebe as revisões. Ausente: não muda. */
  reviewSector?: { spaceId: string; id: string } | null;
}
export type LawControlReportColumn = 'cnj' | 'person' | 'accused' | 'victim' | 'entered' | 'reason' | 'closing';
/** `day`: dia do mês em que a relação do mês anterior é preparada; nulo, só quando alguém pede. `columns`: fixas ou ids das colunas da lista. `email`: para onde a aprovação envia; ausente ou nulo, não envia. */
export interface LawControlReportConfig { recipient: string; email?: string | null; day: number | null; columns: string[] }
export interface LawControlReport {
  id: string; from: string; to: string; monthly: boolean; version: number; rectifies: number | null; status: 'pending' | 'returned' | 'replaced' | 'approved';
  /** `latest`: última versão do período. `outdated`: os dados mudaram depois de preparada. */
  latest: boolean; outdated: boolean; recipient: string; columns: string[]; records: number; restricted: number;
  /** Nulo quando a versão já não tem arquivo. */
  pdfHash: string | null; preparedBy: string; preparedAt: string; decidedBy: string | null; decidedAt: string | null; returnReason: string | null;
  /** O PDF traz CPF ou CNPJ inteiro: abrir, aprovar e enviar exigem `person.document.reveal`. */
  documents: boolean;
  /** Endereço com que a versão foi preparada. */
  email: string | null;
  /** Nulo: nada foi mandado enviar. `unknown`: não se sabe se saiu. */
  delivery: { status: 'queued' | 'sending' | 'sent' | 'failed' | 'unknown'; sentAt: string | null; code: string | null } | null;
  /** Quando o PDF foi apagado, ao fim da guarda. */
  expiredAt: string | null;
}
export declare const LAW_CONTROL_REPORT_DELIVERY_LABELS: Readonly<Record<NonNullable<LawControlReport['delivery']>['status'], string>>;
export declare const LAW_CONTROL_REPORT_KEEP_MONTHS: number;
export declare const LAW_CONTROL_REPORT_EMAIL_PATTERN: string;
export declare const lawControlReportSendSchema: Record<string, unknown>;
export declare const LAW_CONTROL_REPORT_COLUMNS: readonly LawControlReportColumn[];
export declare const LAW_CONTROL_REPORT_COLUMN_LABELS: Readonly<Record<LawControlReportColumn, string>>;
export declare const lawControlReportColumnLabels: (active: readonly LawCompetenceCode[]) => Readonly<Record<LawControlReportColumn, string>>;
export declare const LAW_CONTROL_REPORT_STATUS_LABELS: Readonly<Record<LawControlReport['status'], string>>;
export declare const lawControlReportInputSchema: Record<string, unknown>;
export declare const lawControlReportApprovalSchema: Record<string, unknown>;
export declare const lawControlReportReturnSchema: Record<string, unknown>;
export declare const lawControlReportSchema: Record<string, unknown>;
export declare const lawControlReportsSchema: Record<string, unknown>;
export interface LawControlListTemplate extends LawControlListInput { key: 'custody' | 'monitoring' | 'protective' | 'settlement' | 'suspension' | 'agreements' | 'attendance' | 'absent' | 'stayed' | 'unsecured' | 'jury' | 'benefits' | 'serving' }
export interface LawControlList {
  id: string; name: string; description: string | null; source: LawControlListSource; reviewDays: number | null; alertDays: number | null;
  /** Setor que recebe as expedições de revisão. Nulo: a lista só destaca o que vence. */
  reviewSector: { spaceId: string; id: string; name: string } | null;
  report: LawControlReportConfig | null;
  fields: LawControlListField[]; closeReasons: string[]; archived: boolean; counts: { active: number; overdue: number; upcoming: number };
}
export type LawControlListValues = Record<string, string | boolean | null>;
export interface LawControlListRecordInput { cnj: string; personId: string; baseOn: string; reason: string; values: LawControlListValues }
export interface LawControlListRecordUpdate { baseOn?: string; values?: LawControlListValues }
export interface LawControlListRecordClose { closedOn: string; reason: string }
export interface LawControlListRecord {
  id: string; cnj: string; personId: string; personName: string; baseOn: string; nextReviewOn: string | null; reason: string;
  values: LawControlListValues; closedOn: string | null; closeReason: string | null;
  /** Só na listagem: tarefa de revisão em andamento, e o dia de decidir quando a data cai em dia sem expediente. */
  reviewTaskId?: string | null; reviewBy?: string | null;
}
/** O que o cartão do réu preso mostra de cada crime em aberto. `prescriptionOn` é o limite calculado, que pede conferência. */
export type LawDetaineeCharge = Pick<LawCharge, 'title' | 'reference' | 'receivedOn' | 'stage' | 'expectedSentenceOn' | 'sentenceKind' | 'sentenceOn' | 'appliedDays' | 'fineOnly' | 'regime'> & { prescriptionOn: string | null };
export interface LawControlListDetainee {
  personId: string; personName: string; birthDate: string | null;
  /** Início da prisão ativa mais antiga entre as que o perfil conhece; ordena a lista. Nulo: só há prisão por processo restrito. */
  detainedSince: string | null;
  processes: { cnj: string; situation: LawCustodySituation; type: LawCustodyType | null; startedOn: string | null; facility: string | null; nextReviewOn: string | null; reviewTaskId: string | null; reviewBy: string | null; charges: LawDetaineeCharge[];
    /** Tipo no início da prisão e a última decisão depois dele. */
    startType: LawCustodyType | null; lastDecision: { kind: LawCustodyEventKind; on: string } | null }[];
  external: { process: string | null; court: string; type: LawCustodyType; startedOn: string; facility: string | null; checkedOn: string }[];
  restrictedActive: boolean; nextReviewOn: string | null;
}
export interface LawControlListPage<T> { list: LawControlList; total: number; page: number; pageSize: number; today: string; items: T[] }
export interface LawControlListHistory {
  events: { id: string; action: 'included' | 'updated' | 'renewed' | 'closed'; actor: string; at: string; changes: { label: string; before: string | null; after: string | null }[] }[];
}
/** Resposta de quem conclui a tarefa que alimenta uma lista: quem entra, ou por que ninguém entra. */
export type LawControlEntry = { personIds: readonly string[]; baseOn: string; values: LawControlListValues } | { skipReason: string };
export interface LawControlEntryPreview {
  list: { id: string; name: string; reviewDays: number | null; fields: LawControlListField[] };
  /** A tarefa já incluiu antes de ser reaberta: concluir de novo não pergunta nada. */
  entered: boolean; today: string; cnj: string;
  /** Pessoas do processo; `active` já está na lista. Nulo quando o perfil não pode consultar pessoas. */
  people: { personId: string; fullName: string; role: LawProcessPersonRole; roleLabel?: string; active: boolean }[] | null;
}
export interface LawProcessControlRecords {
  today: string;
  records: { id: string; listId: string; list: string; archived: boolean; personName: string; baseOn: string; nextReviewOn: string | null; closedOn: string | null; closeReason: string | null }[];
}
/** Decisão que cumpre a revisão. `reason` é o motivo de encerramento da lista ou, na prisão, o código do fim dela. */
export type LawControlReviewDecision = { outcome: 'renewed'; decidedOn: string } | { outcome: 'closed'; decidedOn: string; reason: string };
export interface LawControlReviewPreview {
  list: { name: string; reviewDays: number | null }; kind: 'record' | 'custody'; cnj: string; personName: string | null;
  baseOn: string; nextReviewOn: string | null; today: string; reasons: { code: string; label: string }[]; allowed: boolean;
  /** O que a tarefa revisa passou para um processo ligado que o perfil não abre. */
  restricted?: boolean;
}
export declare const lawControlReviewDecisionSchema: Record<string, unknown>;
export declare const lawControlReviewPreviewSchema: Record<string, unknown>;
export declare const lawControlListRecordRenewSchema: Record<string, unknown>;
export declare const lawControlEntrySchema: Record<string, unknown>;
export declare const lawControlEntryPreviewSchema: Record<string, unknown>;
export declare const lawProcessControlRecordsSchema: Record<string, unknown>;
export declare const LAW_CONTROL_LIST_FIELD_TYPES: readonly LawControlListFieldType[];
export declare const LAW_CONTROL_LIST_FIELD_TYPE_LABELS: Readonly<Record<LawControlListFieldType, string>>;
export declare const LAW_CONTROL_LIST_MAX_FIELDS: 8;
export declare const LAW_CONTROL_LIST_PAGE_SIZE: 50;
export declare const LAW_CONTROL_LIST_TEMPLATES: readonly LawControlListTemplate[];
export declare const lawControlListInputSchema: Record<string, unknown>;
export declare const lawControlListSchema: Record<string, unknown>;
export declare const lawControlListsSchema: Record<string, unknown>;
export declare const lawControlListRecordInputSchema: Record<string, unknown>;
export declare const lawControlListRecordUpdateSchema: Record<string, unknown>;
export declare const lawControlListRecordCloseSchema: Record<string, unknown>;
export declare const lawControlListRecordSchema: Record<string, unknown>;
export declare const lawControlListDetaineeSchema: Record<string, unknown>;
export declare const lawControlListRecordsSchema: Record<string, unknown>;
export declare const lawControlListDetaineesSchema: Record<string, unknown>;
export declare const lawControlListHistorySchema: Record<string, unknown>;

/** Nome e último sobrenome do servidor, para as telas. */
export declare function lawShortName(name: string | null | undefined): string;
