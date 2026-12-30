import { isLawProcessRegistration, isValidCnjNumber, type LawExpeditionTemplateTaskInput, type LawProcessRegistration } from '@fokus/contracts';
import { templateCondition, templateQuestion, type LawTemplateQuestionInput } from '@fokus/contracts';
import { LAW_ROLES, type LawRole } from './authorization.js';
import { validateExpeditionTemplateInput } from './expeditions.js';
import { plain } from './sector-moves.js';
import { validateSector } from './sectors.js';
import { TASK_PRIORITIES, validateTaskModel, type TaskModelRuleInput, type TaskPriority } from './task-models.js';

/**
 * Carga inicial da Vara (REI-693): formato do arquivo de entrada e as regras que não dependem do banco.
 * Não há migração automática do sistema legado (ADR-0002). O arquivo é montado a partir da planilha da Vara e passa por duas
 * camadas: a estrutura (tipos, campos conhecidos), que recusa o arquivo inteiro, e as regras de cada registro, que só pulam o
 * registro e entram no relatório. Nenhuma mensagem repete o valor do campo: o caminho (`processes[3].cnj`) basta para achá-lo.
 */
export const INITIAL_LOAD_FORMAT_VERSION = 1;

export interface InitialLoadMember {
  /** Identificador da conta no Fokus Cloud (o `subject` do OIDC), nunca o CPF nem o id do site antigo. */
  subject: string;
  /** Nome para exibição até o primeiro login; só é gravado quando a lotação ainda não tem nome. */
  displayName?: string;
  /** Perfis na unidade: os papéis base (administrator, judge, lead, server) ou perfis próprios já cadastrados. */
  profiles: string[];
}

export interface InitialLoadSpace {
  spaceId: string;
  code: string;
  name: string;
  /** Carrega o catálogo de tarefas padrão (o mesmo do POST /workspaces/:id/task-catalog/initialize). Padrão: sim. */
  initializeTaskCatalog?: boolean;
}

export interface InitialLoadSector {
  spaceId: string;
  name: string;
  headTitle?: string | null;
  responsible: string | null;
  deputy: string | null;
  queue?: string[];
}

export interface InitialLoadTaskModel {
  spaceId: string;
  name: string;
  /** Pontuação (1 a 5). */
  points: number;
  /** Piso de prioridade. */
  minimumPriority: TaskPriority;
  /** Prazo máximo, em dias. */
  maximumDays: number;
  overdueDaysPerLevel?: number;
  rules?: TaskModelRuleInput[];
}

export interface InitialLoadExpeditionTemplate {
  spaceId: string;
  name: string;
  tasks: LawExpeditionTemplateTaskInput[];
  questions?: string[];
}

/** Nome de um setor ativo da unidade (REI-932). */
export type InitialLoadProcessSector = string;
export type InitialLoadProcess = LawProcessRegistration & { sector?: InitialLoadProcessSector };

export interface InitialLoadInput {
  version: typeof INITIAL_LOAD_FORMAT_VERSION;
  /** Emissor do Fokus Cloud das contas (o mesmo das sessões reais). */
  issuer: string;
  organizationId: string;
  unitId: string;
  members: InitialLoadMember[];
  spaces: InitialLoadSpace[];
  sectors: InitialLoadSector[];
  taskModels: InitialLoadTaskModel[];
  expeditionTemplates: InitialLoadExpeditionTemplate[];
  processes: InitialLoadProcess[];
}

export class InitialLoadInputError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Arquivo de carga inicial inválido (${problems.length} problema(s)):\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Esquema estrutural: pequeno e declarativo, para a mensagem apontar o caminho e a regra, nunca o valor.

type Schema =
  | { kind: 'string'; min?: number; max: number; pattern?: RegExp; rule?: string; nullable?: boolean }
  | { kind: 'integer'; min: number; max: number }
  | { kind: 'boolean' }
  | { kind: 'literal'; values: readonly (string | number)[] }
  | { kind: 'array'; items: Schema; max: number }
  | { kind: 'object'; fields: Record<string, { schema: Schema; required?: boolean }> };

const str = (max: number, extra: Partial<Extract<Schema, { kind: 'string' }>> = {}): Schema => ({ kind: 'string', max, ...extra });
const int = (min: number, max: number): Schema => ({ kind: 'integer', min, max });
const list = (items: Schema, max: number): Schema => ({ kind: 'array', items, max });
const oneOf = (...values: (string | number)[]): Schema => ({ kind: 'literal', values });
const req = (schema: Schema) => ({ schema, required: true });
const opt = (schema: Schema) => ({ schema });
const obj = (fields: Record<string, { schema: Schema; required?: boolean }>): Schema => ({ kind: 'object', fields });

/** Mesmo padrão de organização e unidade da projeção do Cloud. */
const SCOPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ENTRY_MODES = ['always', 'optional', 'conditional'] as const;

const ruleSchema = obj({
  criterion: req(oneOf('user', 'role', 'least_loaded')),
  assigneeSubject: opt(str(255)),
  role: opt(oneOf('lead', 'server')),
  conditions: opt(obj({
    actClasses: opt(list(str(120), 30)),
    priorities: opt(list(oneOf(...TASK_PRIORITIES), TASK_PRIORITIES.length)),
    maxOpenTasks: opt(int(0, 999)),
  })),
});

export const initialLoadSchema: Schema = obj({
  version: req(oneOf(INITIAL_LOAD_FORMAT_VERSION)),
  issuer: req(str(255, { pattern: /^https:\/\/[^\s/]+(\/[^\s]*)?$/, rule: 'deve ser a URL https do emissor do Fokus Cloud' })),
  organizationId: req(str(64, { pattern: SCOPE, rule: 'deve ter letras minúsculas, números e hífen' })),
  unitId: req(str(64, { pattern: SCOPE, rule: 'deve ter letras minúsculas, números e hífen' })),
  members: opt(list(obj({
    subject: req(str(255)),
    displayName: opt(str(160)),
    profiles: req(list(str(64), 8)),
  }), 2000)),
  spaces: opt(list(obj({
    spaceId: req(str(64)),
    code: req(str(80)),
    name: req(str(160)),
    initializeTaskCatalog: opt({ kind: 'boolean' }),
  }), 50)),
  sectors: opt(list(obj({
    spaceId: req(str(64)),
    name: req(str(200)),
    headTitle: opt(str(200, { nullable: true })),
    responsible: req(str(255, { nullable: true })),
    deputy: req(str(255, { nullable: true })),
    queue: opt(list(str(255), 50)),
  }), 200)),
  taskModels: opt(list(obj({
    spaceId: req(str(64)),
    name: req(str(200)),
    points: req(int(0, 1000)),
    minimumPriority: req(oneOf(...TASK_PRIORITIES)),
    maximumDays: req(int(0, 100_000)),
    overdueDaysPerLevel: opt(int(0, 1000)),
    rules: opt(list(ruleSchema, 50)),
  }), 2000)),
  expeditionTemplates: opt(list(obj({
    spaceId: req(str(64)),
    name: req(str(200)),
    tasks: req(list(obj({
      title: req(str(600)),
      dueInDays: req(int(0, 100_000)),
      entry: opt(oneOf(...ENTRY_MODES)),
      question: opt(int(0, 100)),
      conditions: opt(list(obj({
        question: req(int(0, 100)),
        answer: req(oneOf('yes', 'no')),
        join: opt(oneOf('and', 'or')),
      }), 20)),
    }), 200)),
    questions: opt(list(str(300), 50)),
  }), 2000)),
  processes: opt(list(obj({
    // O CNJ tem a checagem de dígito no nível do registro: um número errado pula só aquele processo.
    cnj: req(str(40)),
    confidentialityLevel: req(int(0, 5)),
    defendantName: opt(str(255, { nullable: true })),
    className: opt(str(255, { nullable: true })),
    classCode: opt({ kind: 'integer', min: 0, max: Number.MAX_SAFE_INTEGER }),
    subjects: opt(list(str(255), 50)),
    subjectCodes: opt(list(int(0, Number.MAX_SAFE_INTEGER), 50)),
    legalPriorities: opt(list(str(64), 20)),
    sector: opt(str(80)),
  }), 100_000)),
});

const describeValue = (value: unknown): string => {
  if (value === null) return 'nulo';
  if (Array.isArray(value)) return 'lista';
  return ({ string: 'texto', number: 'número', boolean: 'booleano', object: 'objeto' } as Record<string, string>)[typeof value] ?? typeof value;
};

/** Confere `value` contra o esquema e acumula os problemas com o caminho. Para em 50 problemas para o relatório seguir legível. */
export function checkSchema(schema: Schema, value: unknown, path: string, problems: string[]): void {
  if (problems.length >= 50) return;
  const at = path || 'raiz';
  switch (schema.kind) {
    case 'string':
      if (value === null && schema.nullable) return;
      if (typeof value !== 'string') { problems.push(`${at}: esperado texto${schema.nullable ? ' ou nulo' : ''}, veio ${describeValue(value)}`); return; }
      if (value.length < (schema.min ?? 1) || value.length > schema.max) problems.push(`${at}: deve ter de ${schema.min ?? 1} a ${schema.max} caracteres`);
      else if (value.trim() !== value) problems.push(`${at}: não pode começar nem terminar com espaço`);
      else if (schema.pattern && !schema.pattern.test(value)) problems.push(`${at}: ${schema.rule ?? 'formato inválido'}`);
      return;
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) { problems.push(`${at}: esperado número inteiro, veio ${describeValue(value)}`); return; }
      if (value < schema.min || value > schema.max) problems.push(`${at}: deve estar entre ${schema.min} e ${schema.max}`);
      return;
    case 'boolean':
      if (typeof value !== 'boolean') problems.push(`${at}: esperado true ou false, veio ${describeValue(value)}`);
      return;
    case 'literal':
      if (!schema.values.includes(value as string | number)) problems.push(`${at}: deve ser um de ${schema.values.map((item) => JSON.stringify(item)).join(', ')}`);
      return;
    case 'array':
      if (!Array.isArray(value)) { problems.push(`${at}: esperado lista, veio ${describeValue(value)}`); return; }
      if (value.length > schema.max) { problems.push(`${at}: no máximo ${schema.max} itens`); return; }
      value.forEach((item, index) => checkSchema(schema.items, item, `${path}[${index}]`, problems));
      return;
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) { problems.push(`${at}: esperado objeto, veio ${describeValue(value)}`); return; }
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        if (!(key in schema.fields)) problems.push(`${path ? `${path}.` : ''}${key}: campo desconhecido`);
      }
      for (const [key, field] of Object.entries(schema.fields)) {
        const child = path ? `${path}.${key}` : key;
        if (record[key] === undefined) { if (field.required) problems.push(`${child}: obrigatório`); continue; }
        checkSchema(field.schema, record[key], child, problems);
      }
    }
  }
}

/** Valida a estrutura do arquivo e devolve a entrada com as listas ausentes vazias. Lança InitialLoadInputError. */
export function parseInitialLoadInput(raw: unknown): InitialLoadInput {
  const problems: string[] = [];
  checkSchema(initialLoadSchema, raw, '', problems);
  if (problems.length) throw new InitialLoadInputError(problems);
  const value = raw as Partial<InitialLoadInput> & Pick<InitialLoadInput, 'version' | 'issuer' | 'organizationId' | 'unitId'>;
  return {
    version: value.version, issuer: value.issuer, organizationId: value.organizationId, unitId: value.unitId,
    members: value.members ?? [], spaces: value.spaces ?? [], sectors: value.sectors ?? [], taskModels: value.taskModels ?? [],
    expeditionTemplates: value.expeditionTemplates ?? [], processes: value.processes ?? [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Regras de cada registro que não dependem do banco.

export const INITIAL_LOAD_ENTITIES = [
  'members', 'spaces', 'taskCatalogs', 'sectors', 'taskModels', 'expeditionTemplates', 'processes', 'processSectors', 'consultations',
] as const;
export type InitialLoadEntity = typeof INITIAL_LOAD_ENTITIES[number];

export const SKIP_REASONS = {
  invalid_subject: 'identificador do Cloud fora do padrão',
  duplicate: 'repetido no arquivo; vale a primeira ocorrência',
  unknown_profile: 'perfil inexistente ou inativo na unidade',
  no_profile: 'pessoa sem perfil',
  profile_leaves_many_sectors: 'o novo perfil deixaria a pessoa em mais de um setor sem ser chefia nem magistrado',
  member_suspended: 'lotação ou papel suspenso na unidade; só volta com --reactivate-suspended',
  invalid_space: 'espaço com identificador ou código fora do padrão',
  space_code_mismatch: 'o espaço já existe com outro código',
  space_code_taken: 'o código já pertence a outro espaço da unidade',
  space_archived: 'o espaço está arquivado na unidade',
  unknown_space: 'o espaço não existe na unidade nem está no arquivo',
  invalid_sector: 'setor fora das regras (nome, cargo, mesma pessoa como responsável e suplente, fila)',
  unknown_user: 'pessoa sem lotação ativa na unidade e fora da lista de pessoas do arquivo',
  person_in_another_sector: 'um servidor só atua em um setor (chefia e magistrado são exceção)',
  invalid_task_model: 'modelo de tarefa fora das regras (pontuação 1 a 5, prazo, piso, regras de alocação)',
  invalid_expedition_template: 'modelo de expedição fora das regras (tarefas, prazos, perguntas, condições)',
  archived_in_unit: 'já existe arquivado na unidade; reative pela tela antes de carregar',
  ambiguous_in_unit: 'há mais de um ativo com esse nome na unidade',
  invalid_cnj: 'número CNJ inválido (formato ou dígito verificador)',
  invalid_process: 'cadastro do processo fora das regras (classe, assuntos, prioridades legais)',
  priority_not_offered: 'prioridade legal que não se aplica à competência do processo',
  sectors_missing: 'a unidade não tem um setor ativo com esse nome no espaço do setor inicial',
  process_unreadable: 'o processo já existe e não pôde ser lido pela carga',
  confidential_not_queued: 'processo com sigilo: cadastrado, mas não vai à consulta externa (DataJud)',
  parent_not_loaded: 'o registro de que este depende foi pulado',
  rejected_by_service: 'recusado pela regra do serviço',
} as const;
export type SkipReason = keyof typeof SKIP_REASONS;

/**
 * Avisos de registro mantido com diferença. A carga semeia; depois dela, a tela é a dona: o que já existe nunca é
 * sobrescrito pelo arquivo, nem quando o arquivo muda, nem quando alguém mudou pela tela.
 */
export const WARNING_CODES = {
  confidentiality_differs_kept: 'o processo já existia com outro grau de sigilo; vale o do banco, e a fila do DataJud usa o maior dos dois',
  sector_differs_kept: 'o setor já existe com responsável, suplente, fila ou cargo diferentes; vale o da tela',
  task_model_differs_kept: 'o modelo de tarefa já existe com termos diferentes; vale o da tela e nenhuma versão nova foi publicada',
  expedition_template_differs_kept: 'o modelo de expedição já existe com tarefas ou perguntas diferentes; vale o da tela e nenhuma versão nova foi publicada',
  process_sector_differs_kept: 'o processo já tem setor registrado (movimentação depois da carga); vale o do banco',
  profiles_differ_kept: 'a pessoa já tem perfis na unidade, diferentes dos do arquivo; vale o da tela',
} as const;
export type WarningCode = keyof typeof WARNING_CODES;

/** Linha de aviso do relatório: posição no arquivo, código e descrição. Sem nome, CPF, subject nem número de processo. */
export const warningLine = (ref: string, code: WarningCode): string => `${ref}: ${code} - ${WARNING_CODES[code]}`;

/** Um registro pulado. `ref` é a posição no arquivo (ex.: `processes[3]`): o relatório não leva nome, CPF nem número. */
export interface SkippedRecord { entity: InitialLoadEntity; ref: string; reason: SkipReason; detail?: string }

export const BASE_PROFILES: readonly LawRole[] = LAW_ROLES;
/** Identificador de conta do Cloud: o mesmo padrão aceito pela projeção de lotação. */
export const CLOUD_SUBJECT = /^[A-Za-z0-9_-]{1,255}$/;

/** Chave de comparação de nomes: o MySQL compara sem acento nem caixa (utf8mb4_0900_ai_ci). */
export const nameKey = (value: string): string => plain(value);

export interface Indexed<T> { index: number; ref: string; value: T }

export interface PreparedInput {
  members: Indexed<InitialLoadMember>[];
  spaces: Indexed<InitialLoadSpace>[];
  /** `headTitle` ausente mantém o cargo que o setor já tem (ou o padrão de Cartório e Gabinete). */
  sectors: Indexed<InitialLoadSector & { queue: string[] }>[];
  taskModels: Indexed<InitialLoadTaskModel>[];
  expeditionTemplates: Indexed<InitialLoadExpeditionTemplate>[];
  processes: Indexed<InitialLoadProcess & { cnjDigits: string }>[];
  skipped: SkippedRecord[];
}

function firstOnly<T>(entity: InitialLoadEntity, items: readonly Indexed<T>[], key: (value: T) => string, skipped: SkippedRecord[]): Indexed<T>[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const itemKey = key(item.value);
    if (seen.has(itemKey)) { skipped.push({ entity, ref: item.ref, reason: 'duplicate' }); return false; }
    seen.add(itemKey);
    return true;
  });
}

const indexed = <T>(entity: string, items: readonly T[]): Indexed<T>[] => items.map((value, index) => ({ index, ref: `${entity}[${index}]`, value }));

/** Tira os campos próprios da carga (`sector`, `cnjDigits`) e deixa só o cadastro do processo, como o POST /processes recebe. */
export function processRegistration(process: InitialLoadProcess & { cnjDigits?: string }): LawProcessRegistration {
  const { sector: _sector, cnjDigits: _digits, ...registration } = process;
  return registration;
}

/** Aplica as regras locais: padrão do identificador, duplicados, CNJ, e as validações dos próprios serviços. */
export function prepareInitialLoad(input: InitialLoadInput): PreparedInput {
  const skipped: SkippedRecord[] = [];

  const members = firstOnly('members', indexed('members', input.members).filter((item) => {
    if (CLOUD_SUBJECT.test(item.value.subject)) return true;
    skipped.push({ entity: 'members', ref: item.ref, reason: 'invalid_subject' });
    return false;
  }).filter((item) => {
    if (item.value.profiles.length > 0 && new Set(item.value.profiles).size === item.value.profiles.length) return true;
    skipped.push({ entity: 'members', ref: item.ref, reason: item.value.profiles.length ? 'duplicate' : 'no_profile', detail: 'profiles' });
    return false;
  }), (member) => member.subject, skipped);

  const spaces = firstOnly('spaces', indexed('spaces', input.spaces).filter((item) => {
    if (SCOPE.test(item.value.spaceId) && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(item.value.code)) return true;
    skipped.push({ entity: 'spaces', ref: item.ref, reason: 'invalid_space' });
    return false;
  }), (space) => space.spaceId, skipped);

  const sectors = firstOnly('sectors', indexed('sectors', input.sectors).map((item) => ({
    ...item, value: { ...item.value, queue: item.value.queue ?? [] },
  })).filter((item) => {
    try {
      validateSector({ name: item.value.name, headTitle: item.value.headTitle ?? null, responsibleSubject: item.value.responsible,
        deputySubject: item.value.deputy, queue: item.value.queue });
      return true;
    } catch (error) {
      skipped.push({ entity: 'sectors', ref: item.ref, reason: 'invalid_sector', detail: (error as Error).message });
      return false;
    }
  }), (sector) => `${sector.spaceId}\n${nameKey(sector.name)}`, skipped);

  const taskModels = firstOnly('taskModels', indexed('taskModels', input.taskModels).filter((item) => {
    try {
      validateTaskModel({ ...item.value, rules: item.value.rules ?? [] });
      return true;
    } catch (error) {
      skipped.push({ entity: 'taskModels', ref: item.ref, reason: 'invalid_task_model', detail: (error as Error).message });
      return false;
    }
  }), (model) => `${model.spaceId}\n${nameKey(model.name)}`, skipped);

  const expeditionTemplates = firstOnly('expeditionTemplates', indexed('expeditionTemplates', input.expeditionTemplates).filter((item) => {
    try {
      validateExpeditionTemplateInput(item.value);
      return true;
    } catch {
      skipped.push({ entity: 'expeditionTemplates', ref: item.ref, reason: 'invalid_expedition_template' });
      return false;
    }
  }), (template) => `${template.spaceId}\n${nameKey(template.name)}`, skipped);

  const processes = firstOnly('processes', indexed('processes', input.processes).filter((item) => {
    if (!isValidCnjNumber(item.value.cnj)) { skipped.push({ entity: 'processes', ref: item.ref, reason: 'invalid_cnj' }); return false; }
    if (!isLawProcessRegistration(processRegistration(item.value))) { skipped.push({ entity: 'processes', ref: item.ref, reason: 'invalid_process' }); return false; }
    return true;
  }).map((item) => ({ ...item, value: { ...item.value, cnjDigits: item.value.cnj.replace(/\D/g, '') } })), (process) => process.cnjDigits, skipped);

  return { members, spaces, sectors, taskModels, expeditionTemplates, processes, skipped };
}

// ---------------------------------------------------------------------------------------------------------------------
// Comparações usadas para decidir entre criar, manter e atualizar. Puras, para o ensaio (--dry-run) e a execução decidirem igual.

export type TaskModelTerms = { points: number; minimumPriority: TaskPriority; maximumDays: number; overdueDaysPerLevel: number; rules: string };

/** Regra de alocação em forma canônica: campos na mesma ordem e sem vazios, para comparar o arquivo com o que o serviço devolve. */
export function canonicalRules(rules: readonly TaskModelRuleInput[]): string {
  return JSON.stringify(rules.map((rule) => {
    const conditions = rule.conditions ?? {};
    return {
      criterion: rule.criterion, assigneeSubject: rule.assigneeSubject ?? null, role: rule.role ?? null,
      actClasses: conditions.actClasses?.length ? [...conditions.actClasses] : null,
      priorities: conditions.priorities?.length ? [...conditions.priorities] : null,
      maxOpenTasks: conditions.maxOpenTasks ?? null,
    };
  }));
}

export function taskModelTerms(model: { points: number; minimumPriority: TaskPriority; maximumDays: number; overdueDaysPerLevel?: number; rules?: readonly TaskModelRuleInput[] }): TaskModelTerms {
  return { points: model.points, minimumPriority: model.minimumPriority, maximumDays: model.maximumDays,
    overdueDaysPerLevel: model.overdueDaysPerLevel ?? 5, rules: canonicalRules(model.rules ?? []) };
}

export const sameTerms = (left: TaskModelTerms, right: TaskModelTerms): boolean =>
  left.points === right.points && left.minimumPriority === right.minimumPriority && left.maximumDays === right.maximumDays
  && left.overdueDaysPerLevel === right.overdueDaysPerLevel && left.rules === right.rules;

/** Tarefas e perguntas do modelo de expedição em forma canônica (entrada padrão "always", condições explícitas). */
export function canonicalTemplate(tasks: readonly LawExpeditionTemplateTaskInput[], questions: readonly LawTemplateQuestionInput[] = []): string {
  return JSON.stringify({
    tasks: tasks.map((task) => {
      const entry = task.entry ?? 'always';
      const conditions = entry !== 'conditional' ? []
        : (task.conditions ?? (task.question !== undefined ? [{ question: task.question, answer: 'yes' as const }] : []))
          .map((condition, index) => ({ ...templateCondition(condition), join: index === 0 ? null : condition.join ?? 'and' }));
      return { title: task.title, dueInDays: task.dueInDays, entry, conditions };
    }),
    questions: questions.map(templateQuestion),
  });
}

/** Papéis base dos perfis pedidos: `null` quando algum perfil não existe. Os perfis próprios vêm do banco (`custom`). */
export function resolveProfileRoles(profiles: readonly string[], custom: ReadonlyMap<string, LawRole>): Map<string, LawRole> | null {
  const resolved = new Map<string, LawRole>();
  for (const code of profiles) {
    const role = custom.get(code) ?? (BASE_PROFILES.includes(code as LawRole) ? code as LawRole : null);
    if (!role) return null;
    resolved.set(code, role);
  }
  return resolved;
}

/** Sorteia até `size` itens sem repetir (Fisher-Yates parcial). `random` devolve um inteiro em [0, limite). */
export function sampleOf<T>(items: readonly T[], size: number, random: (limit: number) => number): T[] {
  const pool = [...items];
  const count = Math.max(0, Math.min(size, pool.length));
  for (let index = 0; index < count; index += 1) {
    const pick = index + random(pool.length - index);
    [pool[index], pool[pick]] = [pool[pick]!, pool[index]!];
  }
  return pool.slice(0, count);
}

// ---------------------------------------------------------------------------------------------------------------------
// Relatório: só contagens, posições no arquivo e códigos de motivo. Nada de nome, CPF, subject ou número de processo.

export type InitialLoadOutcome = 'created' | 'kept' | 'updated';
export type InitialLoadCounts = { input: number; created: number; kept: number; updated: number; skipped: number };
export interface VerificationCount { entity: InitialLoadEntity; expected: number; found: number; ok: boolean }
export interface VerificationSample { entity: InitialLoadEntity; ref: string; ok: boolean; problem?: string }

export interface InitialLoadReport {
  tool: 'fokus-law-initial-load';
  formatVersion: number;
  mode: 'dry-run' | 'apply';
  startedAt: string;
  finishedAt: string;
  /** SHA-256 do arquivo de entrada: identifica qual planilha foi carregada sem guardar o conteúdo. */
  inputSha256: string;
  unit: { organizationId: string; unitId: string };
  /** Lotação técnica que assina a auditoria da carga (sempre suspensa, sem papel). */
  systemPrincipal: 'created' | 'kept' | 'not_written';
  counts: Record<InitialLoadEntity, InitialLoadCounts>;
  skipped: SkippedRecord[];
  warnings: string[];
  verification: { counts: VerificationCount[]; sample: VerificationSample[]; ok: boolean } | null;
  /** O que a carga não faz, para quem ler o relatório não supor que foi feito. */
  outOfScope: readonly string[];
}

export const INITIAL_LOAD_OUT_OF_SCOPE: readonly string[] = [
  'Sistema legado: nada é lido nem sincronizado; ele guarda só o que já existia (ADR-0002).',
  'Tarefas e expedições em andamento no legado não são recriadas: a partir da data de entrada, o Law é a fonte oficial das novas.',
  'Vínculo por CPF: gravado no primeiro login de cada pessoa (claim assinado do Cloud), não pela carga.',
  'Perfis próprios da unidade, etapas personalizadas de modelos de tarefa e substituições de chefia: configurados pela tela.',
  'Réus, vítimas e demais pessoas do processo: só o nome do réu principal, quando informado no arquivo.',
  'Consulta ao DataJud: a carga só enfileira; quem consulta é o worker da API, com a credencial do ambiente.',
];

export const emptyCounts = (): Record<InitialLoadEntity, InitialLoadCounts> => Object.fromEntries(
  INITIAL_LOAD_ENTITIES.map((entity) => [entity, { input: 0, created: 0, kept: 0, updated: 0, skipped: 0 }]),
) as Record<InitialLoadEntity, InitialLoadCounts>;

const ENTITY_LABELS: Record<InitialLoadEntity, string> = {
  members: 'Pessoas (lotação e perfis)', spaces: 'Espaços', taskCatalogs: 'Catálogo de tarefas', sectors: 'Setores',
  taskModels: 'Modelos de tarefa', expeditionTemplates: 'Modelos de expedição', processes: 'Processos',
  processSectors: 'Setor dos processos', consultations: 'Fila do DataJud',
};

/** Resumo para o terminal, em português, com as mesmas regras do relatório (sem dado pessoal). */
export function renderInitialLoadSummary(report: InitialLoadReport): string {
  const lines = [
    `Carga inicial ${report.mode === 'dry-run' ? '(ensaio, nada gravado)' : '(gravada)'} em ${report.unit.organizationId}/${report.unit.unitId}`,
    `Arquivo: sha256 ${report.inputSha256.slice(0, 16)}...  Lotação técnica: ${report.systemPrincipal}`,
    '',
    `${'Entidade'.padEnd(28)}${'arquivo'.padStart(8)}${'criados'.padStart(9)}${'mantidos'.padStart(10)}${'atualiz.'.padStart(10)}${'pulados'.padStart(9)}`,
  ];
  for (const entity of INITIAL_LOAD_ENTITIES) {
    const count = report.counts[entity];
    lines.push(`${ENTITY_LABELS[entity].padEnd(28)}${String(count.input).padStart(8)}${String(count.created).padStart(9)}`
      + `${String(count.kept).padStart(10)}${String(count.updated).padStart(10)}${String(count.skipped).padStart(9)}`);
  }
  if (report.skipped.length) {
    lines.push('', 'Pulados (posição no arquivo e motivo):');
    for (const item of report.skipped) lines.push(`  ${item.ref}: ${item.reason} - ${SKIP_REASONS[item.reason]}${item.detail ? ` (${item.detail})` : ''}`);
  }
  if (report.warnings.length) lines.push('', 'Avisos:', ...report.warnings.map((warning) => `  ${warning}`));
  if (report.verification) {
    lines.push('', `Verificação: ${report.verification.ok ? 'OK' : 'FALHOU'}`);
    for (const count of report.verification.counts) {
      lines.push(`  ${ENTITY_LABELS[count.entity].padEnd(28)} esperado ${count.expected}, encontrado ${count.found}${count.ok ? '' : '  <- diferente'}`);
    }
    const failed = report.verification.sample.filter((item) => !item.ok);
    lines.push(`  Amostra relida pelos serviços: ${report.verification.sample.length} registro(s), ${failed.length} com problema`);
    for (const item of failed) lines.push(`    ${item.ref}: ${item.problem ?? 'diferente'}`);
  } else {
    lines.push('', 'Verificação: não se aplica ao ensaio (nada foi gravado).');
  }
  return `${lines.join('\n')}\n`;
}
