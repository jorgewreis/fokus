export const healthResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'service'],
  properties: {
    status: { type: 'string', enum: ['ok', 'unavailable'] },
    service: { type: 'string', const: 'law-api' },
    // Presente em /health/ready: estado de cada dependência consultada.
    checks: {
      type: 'object',
      additionalProperties: false,
      properties: { database: { type: 'string', enum: ['up', 'down'] } },
    },
  },
};

export const WORK_ITEM_CONFIDENTIALITY_LEVELS = Object.freeze([0, 1, 2, 3, 4, 5]);
export const LAW_PROCESS_CONFIDENTIALITY_LEVELS = WORK_ITEM_CONFIDENTIALITY_LEVELS;
/**
 * Rótulos de sigilo 0–5 (Decreto Judiciário nº 218/2025 / dicionário do domínio).
 * Uma fonte só: badge, selects e manuais leem daqui (REI-855).
 */
export const LAW_CONFIDENTIALITY_LABELS = Object.freeze([
  'Público',
  'Segredo de justiça',
  'Sigilo mínimo',
  'Sigilo médio',
  'Sigilo intenso',
  'Sigilo absoluto',
]);
export const confidentialityLabel = (level) => (
  LAW_CONFIDENTIALITY_LABELS[Number(level)] ?? 'Desconhecido'
);
export const WORKFLOW_STAGE_CATEGORIES = Object.freeze(['open', 'active', 'completed', 'cancelled']);
export const TASK_ASSIGNMENT_MODES = Object.freeze(['manual', 'rule', 'lottery', 'self_claim']);
export const EXPEDITION_PRIORITIES = Object.freeze(['low', 'medium', 'high', 'urgent', 'critical']);
export const LAW_LEGAL_PRIORITY_CODES = Object.freeze([
  'child_or_adolescent', 'person_with_disability', 'elderly', 'detained_defendant', 'domestic_violence', 'detained_elsewhere',
]);
/** Só o sistema marca: decorre da prisão do réu por outro processo (Jorge, 26/12/2026). */
export const LAW_AUTOMATIC_LEGAL_PRIORITY_CODES = Object.freeze(['detained_elsewhere']);
export const LAW_PROCESS_MAX_SUBJECTS = 20;
const cnjInputPattern = '^(?:\\d{20}|\\d{7}-\\d{2}\\.\\d{4}\\.\\d\\.\\d{2}\\.\\d{4})$';

export const lawExpeditionRegistrationSchema = {
  type: 'object', additionalProperties: false,
  required: ['processCnj', 'origin', 'priority', 'determinationTitle', 'tasks'],
  properties: {
    processCnj: { type: 'string', minLength: 20, maxLength: 25, pattern: cnjInputPattern },
    origin: { type: 'string', minLength: 1, maxLength: 120, pattern: '.*\\S.*' },
    priority: { type: 'string', enum: EXPEDITION_PRIORITIES },
    determinationTitle: { type: 'string', minLength: 1, maxLength: 500 },
    tasks: { type: 'array', minItems: 1, maxItems: 100, items: {
      type: 'object', additionalProperties: false, required: ['title', 'dueAt'], properties: {
        title: { type: 'string', minLength: 1, maxLength: 500 },
        assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 },
        allocation: { type: 'string', enum: ['rule', 'lottery', 'self_claim'] },
        dueAt: { type: 'string', format: 'date-time' },
      },
    } },
  },
};

export const lawExpeditionSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'spaceId', 'processId', 'origin', 'priority', 'stage', 'confidentialityLevel', 'createdAt', 'determination', 'tasks'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    spaceId: { type: 'string', minLength: 1, maxLength: 64 },
    processId: { type: 'string', minLength: 1, maxLength: 64 },
    origin: { type: 'string', minLength: 1, maxLength: 120 },
    priority: { type: 'string', enum: EXPEDITION_PRIORITIES },
    stage: { type: 'string', minLength: 1, maxLength: 80 },
    confidentialityLevel: { type: 'integer', enum: WORK_ITEM_CONFIDENTIALITY_LEVELS },
    createdAt: { type: 'string', format: 'date-time' },
    determination: { type: 'object', additionalProperties: false, required: ['id', 'title', 'stage'], properties: {
      id: { type: 'string', minLength: 1, maxLength: 64 }, title: { type: 'string', minLength: 1, maxLength: 500 },
      stage: { type: 'string', minLength: 1, maxLength: 80 },
    } },
    tasks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'title', 'type', 'stage', 'assigneeSubject', 'dueAt'], properties: {
      id: { type: 'string', minLength: 1, maxLength: 64 }, title: { type: 'string', minLength: 1, maxLength: 500 },
      type: { type: 'string', minLength: 1, maxLength: 120 }, stage: { type: 'string', minLength: 1, maxLength: 80 },
      assigneeSubject: { type: ['string', 'null'], minLength: 1, maxLength: 255 }, dueAt: { type: 'string', format: 'date-time' },
    } } },
    upcoming: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['position', 'step', 'title', 'dueInDays', 'deadlineRule'], properties: {
      position: { type: 'integer', minimum: 1 }, step: { type: 'integer', minimum: 1 }, title: { type: 'string', maxLength: 500 }, dueInDays: { type: 'integer' }, deadlineRule: { type: ['string', 'null'] },
    } } },
    questions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['position', 'text', 'options', 'answer', 'changeable'], properties: {
      position: { type: 'integer', minimum: 1 }, text: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, answer: { type: ['integer', 'null'] }, changeable: { type: 'boolean' },
    } } },
    originMovement: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['key', 'code', 'at', 'title', 'courtId'], properties: {
      key: { type: 'string', maxLength: 80 }, code: { type: 'integer', minimum: 1 }, at: { type: ['string', 'null'] }, title: { type: 'string', maxLength: 500 }, courtId: { type: ['string', 'null'], maxLength: 20 },
    } }] },
  },
};

/**
 * Resultado das condições de uma tarefa condicional dadas as respostas (a opção escolhida; ausente = sem resposta).
 * "e" é avaliado antes de "ou". Devolve true (entra), false (não entra) ou undefined (falta resposta para decidir).
 */
export function evaluateTemplateConditions(conditions, answers) {
  const groups = [[]];
  conditions.forEach((condition, index) => {
    if (index > 0 && condition.join === 'or') groups.push([]);
    groups[groups.length - 1].push(condition);
  });
  const results = groups.map((group) => {
    const values = group.map((condition) => {
      const answer = answers[condition.question - 1];
      return answer === undefined || answer === null ? undefined : templateAnswer(answer) === templateCondition(condition).option;
    });
    if (values.includes(false)) return false;
    return values.includes(undefined) ? undefined : true;
  });
  if (results.includes(true)) return true;
  return results.includes(undefined) ? undefined : false;
}

export const YES_NO_OPTIONS = Object.freeze(['Sim', 'Não']);
export const templateQuestion = (question) => (typeof question === 'string' ? { text: question, options: YES_NO_OPTIONS } : question);
export const templateCondition = ({ question, option, answer, join }) => ({ question, option: option ?? (answer === 'no' ? 2 : 1), ...(join ? { join } : {}) });
export const templateAnswer = (answer) => (answer === true ? 1 : answer === false ? 2 : answer);
export function templateSteps(tasks) {
  let step = 0;
  return tasks.map((task, index) => (index > 0 && task.startsWithPrevious ? step : (step += 1)));
}

const templateQuestionSchema = { anyOf: [{ type: 'string', minLength: 1, maxLength: 200 }, { type: 'object', additionalProperties: false, required: ['text', 'options'], properties: {
  text: { type: 'string', minLength: 1, maxLength: 200 },
  options: { type: 'array', minItems: 2, maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 80 } },
} }] };

export const lawExpeditionTemplateRegistrationSchema = {
  type: 'object', additionalProperties: false,
  required: ['name', 'tasks'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    tasks: { type: 'array', minItems: 1, maxItems: 100, items: {
      type: 'object', additionalProperties: false, required: ['title', 'dueInDays'], properties: {
        title: { type: 'string', minLength: 1, maxLength: 500 },
        dueInDays: { type: 'integer', minimum: 1, maximum: 3650 },
        taskModelId: { type: 'string', format: 'uuid' },
        entry: { type: 'string', enum: ['always', 'optional', 'conditional'] },
        question: { type: 'integer', minimum: 1, maximum: 20 },
        conditions: { type: 'array', minItems: 1, maxItems: 6, items: {
          type: 'object', additionalProperties: false, required: ['question'], properties: {
            question: { type: 'integer', minimum: 1, maximum: 20 },
            answer: { type: 'string', enum: ['yes', 'no'] },
            option: { type: 'integer', minimum: 1, maximum: 10 },
            join: { type: 'string', enum: ['and', 'or'] },
          },
        } },
        startsWithPrevious: { type: 'boolean' },
      },
    } },
    questions: { type: 'array', maxItems: 20, items: templateQuestionSchema },
    minimumPriority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] },
    overdueDaysPerLevel: { type: 'integer', minimum: 1, maximum: 90 },
    draftId: { type: 'string', format: 'uuid' },
    suggestion: { type: 'string', pattern: '^[a-z0-9_]{3,60}$' },
  },
};

export const lawExpeditionTemplateSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'name', 'status', 'currentVersion', 'versions'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 36 },
    name: { type: 'string', minLength: 1, maxLength: 160 },
    status: { type: 'string', enum: ['active', 'archived'] },
    suggestion: { type: 'string', maxLength: 60 },
    currentVersion: { type: 'integer', minimum: 1 },
    versions: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['number', 'publishedAt', 'tasks'], properties: {
        number: { type: 'integer', minimum: 1 },
        publishedAt: { type: 'string', format: 'date-time' },
        tasks: { type: 'array', items: { type: 'object', additionalProperties: false,
          required: ['position', 'title', 'dueInDays'], properties: {
            position: { type: 'integer', minimum: 1 }, title: { type: 'string', minLength: 1, maxLength: 500 },
            dueInDays: { type: 'integer', minimum: 1, maximum: 3650 },
          } } },
      } } },
  },
};

export const lawStandaloneTaskRegistrationSchema = {
  type: 'object', additionalProperties: false,
  // Exactly one of dueAt and dueInDays; the service refuses anything else.
  required: ['processCnj'],
  properties: {
    processCnj: { type: 'string', minLength: 20, maxLength: 25, pattern: cnjInputPattern },
    title: { type: 'string', minLength: 1, maxLength: 500 },
    assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 },
    allocation: { type: 'string', enum: ['rule', 'lottery', 'self_claim'] },
    allowSelfClaimWhenAllocated: { type: 'boolean' },
    taskPoints: { type: 'integer', minimum: 1, maximum: 5 },
    dueAt: { type: 'string', format: 'date-time' },
    dueInDays: { type: 'integer', minimum: 0, maximum: 3650 },
    stage: { type: 'string', minLength: 1, maxLength: 80 },
    taskTypeId: { type: 'string', minLength: 1, maxLength: 64 },
    taskModelId: { type: 'string', minLength: 1, maxLength: 64 },
  },
};

const canonicalCnjPattern = '^\\d{7}-\\d{2}\\.\\d{4}\\.\\d\\.\\d{2}\\.\\d{4}$';

/** Códigos de `LAW_COMPETENCES`, aqui em cima porque os esquemas do processo já os usam. */
export const LAW_COMPETENCE_CODES = Object.freeze(['criminal', 'juri', 'execucao_penal', 'juizado_criminal', 'juizado_civel', 'civel', 'familia', 'fazenda_publica', 'juizado_fazenda', 'infancia']);

export const lawProcessRegistrationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['cnj', 'confidentialityLevel'],
  properties: {
    cnj: { type: 'string', minLength: 20, maxLength: 25, pattern: cnjInputPattern },
    defendantName: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
    confidentialityLevel: { type: 'integer', enum: LAW_PROCESS_CONFIDENTIALITY_LEVELS },
    className: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
    subjects: {
      type: 'array', maxItems: LAW_PROCESS_MAX_SUBJECTS, uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 255 },
    },
    // Classe e assuntos pelo número da tabela unificada do CNJ: o servidor resolve o nome, o texto nunca é digitado.
    classCode: { type: ['integer', 'null'], minimum: 0, maximum: 4294967295 },
    subjectCodes: {
      type: 'array', maxItems: LAW_PROCESS_MAX_SUBJECTS, uniqueItems: true,
      items: { type: 'integer', minimum: 0, maximum: 4294967295 },
    },
    legalPriorities: {
      type: 'array', maxItems: LAW_LEGAL_PRIORITY_CODES.length, uniqueItems: true,
      items: { type: 'string', enum: LAW_LEGAL_PRIORITY_CODES },
    },
    /** Competência do processo. Ausente, o servidor decide: a única da unidade ou a sugerida pela classe. */
    competence: { type: 'string', enum: LAW_COMPETENCE_CODES },
  },
};

/** Correção pós-cadastro: só os campos permitidos; pelo menos um. Reuso do POST continua sem sobrescrever. */
export const lawProcessUpdateSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    confidentialityLevel: lawProcessRegistrationSchema.properties.confidentialityLevel,
    className: lawProcessRegistrationSchema.properties.className,
    subjects: lawProcessRegistrationSchema.properties.subjects,
    classCode: lawProcessRegistrationSchema.properties.classCode,
    subjectCodes: lawProcessRegistrationSchema.properties.subjectCodes,
    legalPriorities: lawProcessRegistrationSchema.properties.legalPriorities,
    competence: lawProcessRegistrationSchema.properties.competence,
    /** O juiz decidiu que o prazo corre no recesso (CPP, art. 798-A, III). */
    deadlinesRunInRecess: { type: 'boolean' },
  },
};

export const lawProcessSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'unitId', 'id', 'cnj', 'defendantName', 'confidentialityLevel', 'className', 'subjects',
    'classCode', 'subjectCodes', 'legalPriorities', 'createdAt'],
  properties: {
    /** Nula enquanto ninguém a definiu; ausente na resposta de uma versão anterior. */
    competence: { anyOf: [{ type: 'string', enum: LAW_COMPETENCE_CODES }, { type: 'null' }] },
    /** Só a decisão do juiz; réu preso e Maria da Penha correm no recesso pela prioridade ou pela classe. Ausente numa versão anterior. */
    deadlinesRunInRecess: { type: 'boolean' },
    organizationId: { type: 'string', minLength: 1, maxLength: 64 },
    unitId: { type: 'string', minLength: 1, maxLength: 64 },
    id: { type: 'string', minLength: 1, maxLength: 64 },
    cnj: { type: 'string', pattern: canonicalCnjPattern },
    classCode: { type: ['integer', 'null'], minimum: 0, maximum: 4294967295 },
    subjectCodes: { type: 'array', maxItems: LAW_PROCESS_MAX_SUBJECTS, items: { type: ['integer', 'null'], minimum: 0, maximum: 4294967295 } },
    defendantName: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
    confidentialityLevel: { type: 'integer', enum: LAW_PROCESS_CONFIDENTIALITY_LEVELS },
    className: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
    subjects: { type: 'array', maxItems: LAW_PROCESS_MAX_SUBJECTS, items: { type: 'string', minLength: 1, maxLength: 255 } },
    legalPriorities: {
      type: 'array', maxItems: LAW_LEGAL_PRIORITY_CODES.length,
      items: {
        type: 'object', additionalProperties: false, required: ['code', 'weight'],
        properties: {
          code: { type: 'string', enum: LAW_LEGAL_PRIORITY_CODES },
          weight: { type: 'integer', minimum: 0, maximum: 65535 },
        },
      },
    },
    /** Prioridades que o cadastro impõe e não podem ser removidas (vítima menor de 18 anos). */
    lockedLegalPriorities: { type: 'array', maxItems: LAW_LEGAL_PRIORITY_CODES.length, uniqueItems: true, items: { type: 'string', enum: LAW_LEGAL_PRIORITY_CODES } },
    createdAt: { type: 'string', format: 'date-time' },
  },
};


/** Linha da lista de processos: só o que a tabela mostra; sem réus, assuntos nem prioridades. */
/**
 * Prazos dos alertas processuais, em dias (Jorge, 28/12/2026). Os padrões seguem a prática da unidade e o Provimento CNJ 193/2025;
 * a chefia ou a magistrada os altera em Sistema › Unidade, para acompanhar mudança da norma sem nova versão do sistema.
 */
export const LAW_ALERT_LIMITS = Object.freeze([
  { code: 'idle_attention', group: 'idle', label: 'Primeiro alerta', description: 'Alerta o processo que passar deste número de dias sem despacho, decisão ou sentença.', defaultDays: 60 },
  { code: 'idle_near', group: 'idle', label: 'Perto do limite', description: 'A partir deste dia, o alerta avisa que o limite está próximo.', defaultDays: 90 },
  { code: 'idle_over', group: 'idle', label: 'Limite da unidade', description: 'Acima deste número de dias, o processo aparece como parado além do limite.', defaultDays: 100 },
  { code: 'idle_official', group: 'idle', label: 'Prazo do CNJ', description: 'Prazo do Provimento CNJ 193/2025 para o processo sem movimentação.', defaultDays: 120 },
  // Prescrição: antecedência em relação à data em que o prazo termina, da menor para a maior.
  { code: 'prescription_last', group: 'prescription', label: 'Prescrição: último aviso', description: 'Avisa de novo a chefia e a magistrada quando faltarem estes dias para o prazo terminar.', defaultDays: 90 },
  { code: 'prescription_high', group: 'prescription', label: 'Prescrição: risco alto', description: 'Risco alto quando faltarem estes dias ou menos para o prazo terminar.', defaultDays: 180 },
  { code: 'prescription_medium', group: 'prescription', label: 'Prescrição: risco médio', description: 'Risco médio quando faltarem estes dias ou menos para o prazo terminar.', defaultDays: 365 },
].map((entry) => Object.freeze(entry)));
export const LAW_ALERT_LIMIT_MAX_DAYS = 3650;
/** Dentro de cada grupo os prazos crescem na ordem do catálogo; fora disso, um alerta esconderia o outro. */
export function areLawAlertLimitsOrdered(limits) {
  return LAW_ALERT_LIMITS.every((entry, index) => {
    const previous = LAW_ALERT_LIMITS[index - 1];
    return !previous || previous.group !== entry.group || limits[previous.code] < limits[entry.code];
  });
}
const alertLimitValuesSchema = {
  type: 'object', additionalProperties: false, required: LAW_ALERT_LIMITS.map((entry) => entry.code),
  properties: Object.fromEntries(LAW_ALERT_LIMITS.map((entry) => [entry.code, { type: 'integer', minimum: 1, maximum: LAW_ALERT_LIMIT_MAX_DAYS }])),
};
export const lawAlertLimitsInputSchema = { type: 'object', additionalProperties: false, required: ['limits'], properties: { limits: alertLimitValuesSchema } };
export const lawAlertLimitsSchema = {
  type: 'object', additionalProperties: false, required: ['limits', 'canManage'], properties: { limits: alertLimitValuesSchema, canManage: { type: 'boolean' } },
};

/** Ato do juiz registrado à mão: serve ao processo que não vai à fonte externa e ao que ela ainda não publicou. */
export const lawProcessActsSchema = Object.freeze({
  type: 'object', additionalProperties: false, required: ['consultedAt', 'acts'],
  properties: {
    consultedAt: { type: ['string', 'null'] },
    acts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'at', 'title', 'act'],
      properties: { key: { type: 'string' }, at: { type: ['string', 'null'] }, title: { type: 'string' }, act: { type: ['string', 'null'] } } } },
  },
});
export const LAW_JUDICIAL_ACT_KINDS = Object.freeze(['order', 'decision', 'judgment']);
export const LAW_JUDICIAL_ACT_LABELS = Object.freeze({ order: 'Despacho', decision: 'Decisão', judgment: 'Sentença' });
export const lawJudicialActInputSchema = {
  type: 'object', additionalProperties: false, required: ['act'],
  properties: { act: { anyOf: [{ type: 'null' }, {
    type: 'object', additionalProperties: false, required: ['on', 'kind'],
    properties: { on: { type: 'string', format: 'date' }, kind: { type: 'string', enum: LAW_JUDICIAL_ACT_KINDS } },
  }] } },
};

/** O andamento indica prisão (`arrest`) ou soltura (`release`) que a ficha não registra (01/01/2027). */
export const LAW_CUSTODY_SIGNALS = Object.freeze(['arrest', 'release']);
export const LAW_CUSTODY_SIGNAL_LABELS = Object.freeze({ arrest: 'Prisão sem registro', release: 'Soltura sem registro' });
export const lawCustodySignalReviewSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'key'],
  properties: { kind: { type: 'string', enum: LAW_CUSTODY_SIGNALS }, key: { type: 'string', minLength: 1, maxLength: 64 } },
};
const lawCustodySignalSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'on', 'act', 'key', 'detained', 'inherited', 'releasedOn'],
  properties: { kind: { type: 'string', enum: LAW_CUSTODY_SIGNALS }, on: { type: 'string', format: 'date' }, act: { type: 'string' }, key: { type: 'string' }, detained: { type: 'integer', minimum: 0 },
    inherited: { type: 'boolean' }, releasedOn: { type: ['string', 'null'], format: 'date' } },
};

/** Processos parados: faixa do alerta, da mais branda à mais grave. */
export const LAW_IDLE_LEVELS = Object.freeze(['attention', 'near', 'over', 'official']);
/** Filtro do Acervo. `attention`, `over` e `official` somam as faixas mais graves; `near` é só a faixa perto do limite. */
export const LAW_IDLE_FILTERS = Object.freeze([...LAW_IDLE_LEVELS, 'paused', 'unknown']);
/** Os filtros da lista: além das faixas, o que passou do primeiro alerta e não tem expedição em espera (Jorge, 31/12/2026). */
export const LAW_IDLE_LIST_FILTERS = Object.freeze([...LAW_IDLE_FILTERS, 'forgotten']);
export const lawProcessIdleSchema = {
  type: 'object', additionalProperties: false, required: ['state', 'days', 'since', 'act', 'basis', 'level', 'mark', 'pause', 'movementOn', 'movementDays'],
  properties: {
    /** `paused`: suspenso, arquivado ou em recurso. `unknown`: não há andamento nem ato registrado. */
    state: { type: 'string', enum: ['counted', 'paused', 'unknown'] },
    days: { type: ['integer', 'null'], minimum: 0 },
    since: { type: ['string', 'null'], format: 'date' },
    act: { type: ['string', 'null'], maxLength: 255 },
    /** De onde vem a data: ato do DataJud, ato registrado pela unidade ou, sem ato algum, o andamento mais antigo. */
    basis: { type: ['string', 'null'], enum: ['datajud', 'manual', 'first_movement', null] },
    level: { type: ['string', 'null'], enum: [...LAW_IDLE_LEVELS, null] },
    /** Prazo, em dias, a que o alerta se refere. */
    mark: { type: ['integer', 'null'], minimum: 1 },
    /** O próximo limite, para a tela dizer quanto falta; nulo depois do último. */
    next: { type: ['integer', 'null'], minimum: 1 },
    pause: { type: ['string', 'null'], enum: ['suspended', 'archived', 'appeal', null] },
    /** Último andamento de qualquer tipo no DataJud, e há quantos dias: mostra se o processo anda mesmo sem ato do juiz. */
    movementOn: { type: ['string', 'null'], format: 'date' },
    movementDays: { type: ['integer', 'null'], minimum: 0 },
    /** Expedição em espera: a que está aberta há mais tempo. Nulo quando não há; ausente para quem não lê expedições. */
    expedition: { anyOf: [{ type: 'null' }, {
      type: 'object', additionalProperties: false, required: ['title', 'since', 'days', 'overdue', 'others'],
      properties: {
        title: { type: 'string', maxLength: 500 }, since: { type: 'string', format: 'date' }, days: { type: 'integer', minimum: 0 },
        /** Alguma tarefa aberta dela já passou do prazo. */
        overdue: { type: 'boolean' },
        /** Quantas outras o processo tem abertas. */
        others: { type: 'integer', minimum: 0 },
      },
    }] },
  },
};
/** Motivos da pausa, na ordem em que aparecem. */
export const LAW_IDLE_PAUSES = Object.freeze(['suspended', 'appeal', 'archived']);
export const LAW_IDLE_PAUSE_LABELS = Object.freeze({ suspended: 'Suspensos', appeal: 'Em grau de recurso', archived: 'Arquivados' });

/**
 * Imputações do réu e prescrição (Jorge, 28/12/2026). Cada réu responde por cada crime em separado (Código Penal, art. 119): o registro
 * é por réu e crime, reúne os dados da denúncia e da sentença, e a prescrição e a Guia só os leem.
 */
export const LAW_PENALTY_KINDS = Object.freeze(['reclusion', 'detention', 'simple_prison', 'other']);
export const LAW_PENALTY_KIND_LABELS = Object.freeze({ reclusion: 'Reclusão', detention: 'Detenção', simple_prison: 'Prisão simples', other: 'Outra pena' });
export const LAW_HEINOUSNESS = Object.freeze(['none', 'heinous', 'equivalent']);
export const LAW_HEINOUSNESS_LABELS = Object.freeze({ none: 'Comum', heinous: 'Hediondo', equivalent: 'Equiparado a hediondo' });
export const LAW_CHARGE_STAGES = Object.freeze(['citation', 'defense', 'instruction', 'arguments', 'concluded']);
export const LAW_CHARGE_STAGE_LABELS = Object.freeze({
  citation: 'Citação', defense: 'Resposta à acusação', instruction: 'Instrução', arguments: 'Alegações finais', concluded: 'Concluso para sentença',
});
/** Termo inicial diferente da data do fato (art. 111). */
export const LAW_CHARGE_TERM_REASONS = Object.freeze(['attempt', 'permanent', 'discovered', 'victim_adult']);
export const LAW_CHARGE_TERM_REASON_LABELS = Object.freeze({
  attempt: 'Tentativa: dia em que cessou a atividade criminosa', permanent: 'Crime permanente: dia em que cessou a permanência',
  discovered: 'Bigamia ou registro civil: dia em que o fato se tornou conhecido', victim_adult: 'Crime sexual ou violento contra criança ou adolescente: dia em que a vítima fez 18 anos',
});
export const LAW_CHARGE_INCREASES = Object.freeze(['1/6', '1/3', '1/2', '2/3', '1/1', '2/1']);
export const LAW_CHARGE_INCREASE_LABELS = Object.freeze({ '1/6': 'Um sexto', '1/3': 'Um terço', '1/2': 'Metade', '2/3': 'Dois terços', '1/1': 'Dobro', '2/1': 'Triplo' });
export const LAW_CHARGE_DECREASES = Object.freeze(['1/6', '1/3', '1/2', '2/3']);
export const LAW_SENTENCE_KINDS = Object.freeze(['conviction', 'acquittal', 'other']);
export const LAW_SENTENCE_KIND_LABELS = Object.freeze({ conviction: 'Condenatória', acquittal: 'Absolutória', other: 'Outra' });
export const LAW_SENTENCE_REGIMES = Object.freeze(['closed', 'semi_open', 'open']);
export const LAW_SENTENCE_REGIME_LABELS = Object.freeze({ closed: 'Fechado', semi_open: 'Semiaberto', open: 'Aberto' });
export const LAW_CHARGE_CLOSE_REASONS = Object.freeze(['acquitted', 'extinguished', 'dismissed', 'other_process', 'mistake']);
export const LAW_CHARGE_CLOSE_REASON_LABELS = Object.freeze({
  acquitted: 'Absolvição definitiva', extinguished: 'Extinção da punibilidade', dismissed: 'Denúncia rejeitada ou processo encerrado', other_process: 'Segue acompanhada em outro processo', mistake: 'Registro feito por engano',
});
export const LAW_CHARGE_SUSPENSION_REASONS = Object.freeze(['absent_defendant', 'conditional_suspension', 'non_prosecution', 'prejudicial', 'abroad', 'appeals', 'other']);
export const LAW_CHARGE_SUSPENSION_REASON_LABELS = Object.freeze({
  absent_defendant: 'Réu citado por edital que não compareceu (CPP, art. 366)', conditional_suspension: 'Suspensão condicional do processo (Lei nº 9.099/1995, art. 89)',
  non_prosecution: 'Acordo de não persecução penal (CP, art. 116, IV)', prejudicial: 'Questão prejudicial em outro processo (CP, art. 116, I)',
  abroad: 'Cumprimento de pena no exterior (CP, art. 116, II)', appeals: 'Embargos ou recursos aos Tribunais Superiores inadmissíveis (CP, art. 116, III)', other: 'Outra causa legal',
});
/** Quarenta anos: o maior máximo de pena da legislação, no ano de 360 dias usado para as faixas do art. 109. */
export const LAW_PENALTY_MAX_DAYS = 40 * 360;
/** Pena escrita em anos, meses e dias, no ano de 360 dias e no mês de 30, como na contagem das penas. */
export const lawPenaltyDays = ({ years = 0, months = 0, days = 0 }) => years * 360 + months * 30 + days;
export const lawPenaltyParts = (total) => ({ years: Math.floor(total / 360), months: Math.floor((total % 360) / 30), days: Math.round(total % 30) });
export function lawPenaltyText(total) {
  const { years, months, days } = lawPenaltyParts(total);
  const part = (count, one, many) => (count > 0 ? [`${count} ${count === 1 ? one : many}`] : []);
  const parts = [...part(years, 'ano', 'anos'), ...part(months, 'mês', 'meses'), ...part(days, 'dia', 'dias')];
  return parts.length === 0 ? 'sem pena privativa de liberdade' : parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`;
}

const chargeDate = { type: 'string', format: 'date' };
const orNull = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const oneOf = (values) => ({ type: 'string', enum: values });
const penaltyDaysSchema = { type: 'integer', minimum: 0, maximum: LAW_PENALTY_MAX_DAYS };
const chargeText = (max) => ({ type: 'string', minLength: 1, maxLength: max, pattern: '\\S' });

export const lawPenalProvisionSchema = {
  type: 'object', additionalProperties: false,
  required: ['code', 'law', 'lawReference', 'device', 'name', 'sourceUrl', 'checkedOn', 'note', 'fixedTermYears', 'versions', 'heinous'],
  properties: {
    code: chargeText(60), law: chargeText(80), lawReference: chargeText(60), device: chargeText(60), name: chargeText(160), sourceUrl: { type: 'string', maxLength: 200 }, checkedOn: chargeDate,
    note: orNull({ type: 'string', maxLength: 300 }), fixedTermYears: orNull({ type: 'integer', minimum: 1 }),
    /** Redações da pena, da mais antiga à atual. */
    versions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['from', 'minDays', 'maxDays', 'kind', 'by'],
      properties: { from: chargeDate, minDays: penaltyDaysSchema, maxDays: penaltyDaysSchema, kind: oneOf(LAW_PENALTY_KINDS), by: chargeText(60) } } },
    heinous: orNull({ type: 'object', additionalProperties: false, required: ['from', 'level'], properties: { from: chargeDate, level: oneOf(['heinous', 'equivalent']) } }),
  },
};
export const lawPenalProvisionListSchema = {
  type: 'object', additionalProperties: false, required: ['laws', 'provisions', 'custom'],
  properties: {
    laws: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['code', 'name', 'reference'], properties: { code: chargeText(20), name: chargeText(80), reference: chargeText(60) } } },
    provisions: { type: 'array', maxItems: 200, items: lawPenalProvisionSchema },
    /** Dispositivos que a própria unidade digitou antes, com a pena informada: não foram conferidos na fonte. */
    custom: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['crime', 'device', 'maxDays'],
      properties: { crime: chargeText(160), device: chargeText(160), maxDays: penaltyDaysSchema } } },
  },
};

/** Mudança percebida na lei (Jorge, 28/12/2026): o sistema propõe a pena nova, e a chefia ou a magistrada confirma. */
export const LAW_PENAL_CHANGE_KINDS = Object.freeze(['penalty', 'text', 'rule', 'new']);
export const LAW_PENAL_CHANGE_KIND_LABELS = Object.freeze({ penalty: 'A pena mudou', text: 'O texto mudou', rule: 'Mudou uma regra do cálculo', new: 'Artigo novo com pena' });
export const lawPenalWatchSchema = {
  type: 'object', additionalProperties: false, required: ['canDecide', 'sources', 'changes'],
  properties: {
    canDecide: { type: 'boolean' },
    sources: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['code', 'name', 'url', 'checkedAt', 'attemptedAt', 'failure', 'failing'],
      properties: { code: chargeText(20), name: chargeText(80), url: { type: 'string', maxLength: 200 }, checkedAt: orNull({ type: 'string', format: 'date-time' }),
        /** Última tentativa, com ou sem sucesso, e o motivo da falha dela. `failing`: sem leitura boa há mais de três dias. */
        attemptedAt: orNull({ type: 'string', format: 'date-time' }), failure: orNull({ type: 'string', maxLength: 160 }), failing: { type: 'boolean' } } } },
    changes: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false,
      required: ['id', 'law', 'url', 'article', 'kind', 'before', 'after', 'detectedAt', 'decision', 'provisions'],
      properties: {
        id: chargeText(64), law: chargeText(80), url: { type: 'string', maxLength: 200 }, article: chargeText(12), kind: oneOf(LAW_PENAL_CHANGE_KINDS), before: orNull({ type: 'string' }), after: orNull({ type: 'string' }),
        detectedAt: { type: 'string', format: 'date-time' }, decision: orNull(oneOf(['applied', 'dismissed'])),
        /** Dispositivos do catálogo no artigo. `read`: a pena proposta veio do texto da lei; senão é a atual, e a pessoa a confere. */
        provisions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['code', 'name', 'device', 'currentMinDays', 'currentMaxDays', 'minDays', 'maxDays', 'read'],
          properties: { code: chargeText(60), name: { type: 'string' }, device: chargeText(60), currentMinDays: orNull(penaltyDaysSchema), currentMaxDays: orNull(penaltyDaysSchema), minDays: orNull(penaltyDaysSchema), maxDays: orNull(penaltyDaysSchema), read: { type: 'boolean' } } } },
      } } },
  },
};
/** Resposta ao pedido de leitura: a hora do pedido, para a tela saber quais tentativas são posteriores a ele. */
export const lawPenalWatchCheckSchema = { type: 'object', additionalProperties: false, required: ['requestedAt'], properties: { requestedAt: { type: 'string', format: 'date-time' } } };
export const lawPenalDecisionSchema = {
  type: 'object', additionalProperties: false, required: ['decision', 'effectiveOn', 'by', 'versions'],
  properties: {
    decision: oneOf(['applied', 'dismissed']),
    effectiveOn: orNull(chargeDate), by: orNull(chargeText(60)),
    versions: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['code', 'name', 'minDays', 'maxDays'],
      properties: { code: chargeText(60), name: chargeText(160), minDays: penaltyDaysSchema, maxDays: { ...penaltyDaysSchema, minimum: 1 } } } },
  },
};

const chargeFields = {
  /** Dispositivo do catálogo; sem ele, crime, dispositivo e pena máxima são digitados. */
  provisionCode: orNull(chargeText(60)), crime: orNull(chargeText(160)), device: orNull(chargeText(160)), manualMaxDays: orNull({ ...penaltyDaysSchema, minimum: 1 }),
  factOn: orNull(chargeDate), termOn: orNull(chargeDate), termReason: orNull(oneOf(LAW_CHARGE_TERM_REASONS)),
  attempted: { type: 'boolean' }, increase: orNull(oneOf(LAW_CHARGE_INCREASES)), decrease: orNull(oneOf(LAW_CHARGE_DECREASES)),
  /** Nulo aceita a sugestão do catálogo para a data do fato. */
  heinous: orNull(oneOf(LAW_HEINOUSNESS)),
  sexualViolenceAgainstWoman: { type: 'boolean' }, imprescriptible: { type: 'boolean' },
  receivedOn: orNull(chargeDate), pronouncedOn: orNull(chargeDate), pronouncementConfirmedOn: orNull(chargeDate),
  stage: orNull(oneOf(LAW_CHARGE_STAGES)), expectedSentenceOn: orNull(chargeDate),
  sentenceKind: orNull(oneOf(LAW_SENTENCE_KINDS)), sentenceOn: orNull(chargeDate), sentencePublishedOn: orNull(chargeDate),
  /** Acórdão que condenou ou confirmou a condenação: também interrompe o prazo (art. 117, IV; STJ, Tema 1.100). */
  appealDecisionOn: orNull(chargeDate),
  appliedDays: orNull({ ...penaltyDaysSchema, minimum: 1 }), regime: orNull(oneOf(LAW_SENTENCE_REGIMES)),
  /** Só pena de multa, dito por quem registra: dias-multa sem a pena de prisão podem ser esquecimento (art. 114, I). */
  fineOnly: { type: 'boolean' },
  fineDays: orNull({ type: 'integer', minimum: 1, maximum: 40000 }),
  /** Valor do dia-multa em fração do salário mínimo da data do fato: entre 1/30 e 5 (Código Penal, art. 49, § 1º). */
  fineNumerator: orNull({ type: 'integer', minimum: 1, maximum: 5 }), fineDenominator: orNull({ type: 'integer', minimum: 1, maximum: 30 }),
  finalForProsecutionOn: orNull(chargeDate), finalOn: orNull(chargeDate),
  closeReason: orNull(oneOf(LAW_CHARGE_CLOSE_REASONS)),
};
export const LAW_CHARGE_FIELDS = Object.freeze(Object.keys(chargeFields));
export const lawChargeInputSchema = { type: 'object', additionalProperties: false, required: [...LAW_CHARGE_FIELDS], properties: chargeFields };
export const lawChargeCreateSchema = {
  type: 'object', additionalProperties: false, required: ['personId', 'charge'], properties: { personId: chargeText(64), charge: lawChargeInputSchema },
};
/** `version` é a que a tela leu: se outra pessoa gravou depois, a alteração é recusada em vez de apagar a dela. */
export const lawChargeUpdateSchema = {
  type: 'object', additionalProperties: false, required: ['version', 'charge'], properties: { version: chargeText(32), charge: lawChargeInputSchema },
};
/** Confere a conta que estava na tela, e não outra. */
export const lawChargeReviewSchema = {
  type: 'object', additionalProperties: false, required: ['fingerprint'], properties: { fingerprint: chargeText(64) },
};
export const lawChargeSuspensionInputSchema = {
  type: 'object', additionalProperties: false, required: ['startedOn', 'endedOn', 'reason'],
  properties: { startedOn: chargeDate, endedOn: orNull(chargeDate), reason: oneOf(LAW_CHARGE_SUSPENSION_REASONS) },
};
export const lawChargeSuspensionCreateSchema = {
  type: 'object', additionalProperties: false, required: ['personId', 'suspension'], properties: { personId: chargeText(64), suspension: lawChargeSuspensionInputSchema },
};

/** Situação do prazo. `expired` pede conferência: o sistema nunca declara o crime prescrito. */
export const LAW_PRESCRIPTION_STATES = Object.freeze(['running', 'suspended', 'expired', 'incomplete', 'imprescriptible', 'closed']);
export const LAW_PRESCRIPTION_RISKS = Object.freeze(['low', 'medium', 'high']);
export const LAW_PRESCRIPTION_RISK_LABELS = Object.freeze({ low: 'Risco baixo', medium: 'Risco médio', high: 'Risco alto' });
/** Filtro do Acervo e contagem do painel: o réu e o crime em pior situação no processo. */
export const LAW_PRESCRIPTION_FILTERS = Object.freeze(['expired', 'high', 'medium', 'low', 'suspended', 'incomplete']);
export const LAW_PRESCRIPTION_MISSING = Object.freeze(['fact_date', 'penalty', 'received_date', 'applied_penalty']);

export const lawPrescriptionSchema = {
  type: 'object', additionalProperties: false,
  required: ['state', 'limitOn', 'risk', 'reasons', 'missing', 'warnings', 'suspendedOn', 'remainingDays', 'steps'],
  properties: {
    state: oneOf(LAW_PRESCRIPTION_STATES),
    /** Último dia do prazo. Com suspensão sem fim previsto, é nulo, e `remainingDays` diz quanto falta quando ela acabar. */
    limitOn: orNull(chargeDate), risk: orNull(oneOf(LAW_PRESCRIPTION_RISKS)),
    reasons: { type: 'array', items: { type: 'string' } }, missing: { type: 'array', items: oneOf(LAW_PRESCRIPTION_MISSING) }, warnings: { type: 'array', items: { type: 'string' } },
    suspendedOn: orNull(chargeDate), remainingDays: orNull({ type: 'integer' }),
    /** A conta, linha a linha, para quem confere. */
    steps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'value'], properties: { label: { type: 'string' }, value: { type: 'string' } } } },
  },
};
export const lawProcessPrescriptionSchema = {
  type: 'object', additionalProperties: false, required: ['state', 'limitOn', 'risk', 'suspendedOn', 'crime', 'charges'],
  properties: {
    state: oneOf(LAW_PRESCRIPTION_STATES), limitOn: orNull(chargeDate), risk: orNull(oneOf(LAW_PRESCRIPTION_RISKS)), suspendedOn: orNull(chargeDate), crime: chargeText(160),
    /** Quantas imputações acompanhadas há no processo; a que aparece é a de pior situação. */
    charges: { type: 'integer', minimum: 1 },
  },
};
export const lawChargeFineSchema = {
  type: 'object', additionalProperties: false, required: ['amountCents', 'wageCents', 'wageFrom', 'wageBy', 'missing'],
  properties: {
    amountCents: orNull({ type: 'integer', minimum: 0 }), wageCents: orNull({ type: 'integer', minimum: 1 }), wageFrom: orNull(chargeDate), wageBy: orNull({ type: 'string' }),
    missing: { type: 'array', items: oneOf(['fact_date', 'fraction', 'wage']) },
  },
};
export const lawChargeSchema = {
  type: 'object', additionalProperties: false, required: ['id', ...LAW_CHARGE_FIELDS, 'title', 'reference', 'heinousSuggested', 'review', 'reviewedOn', 'version', 'fingerprint', 'prescription', 'fine'],
  properties: {
    id: chargeText(64), ...chargeFields, title: { type: 'string' },
    /** Lei e dispositivo, por extenso. */
    reference: { type: 'string' }, heinousSuggested: oneOf(LAW_HEINOUSNESS),
    /** `stale`: algo que muda a conta foi alterado depois da conferência. */
    review: oneOf(['none', 'current', 'stale']), reviewedOn: orNull(chargeDate), version: chargeText(32), fingerprint: chargeText(64), prescription: lawPrescriptionSchema, fine: orNull(lawChargeFineSchema),
  },
};
export const lawProcessChargesSchema = {
  type: 'object', additionalProperties: false, required: ['defendants'],
  properties: { defendants: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'hasBirthDate', 'charges', 'suspensions'],
    properties: {
      personId: chargeText(64), fullName: { type: 'string' }, hasBirthDate: { type: 'boolean' }, charges: { type: 'array', items: lawChargeSchema },
      suspensions: { type: 'array', items: { ...lawChargeSuspensionInputSchema, required: ['id', ...lawChargeSuspensionInputSchema.required], properties: { id: chargeText(64), ...lawChargeSuspensionInputSchema.properties } } },
    } } } },
};

export const lawProcessListItemSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'cnj', 'className', 'confidentialityLevel', 'lastConsultedAt', 'lastConsultedSource', 'hasNews', 'situation', 'situationEditable', 'subjects', 'createdAt'],
  properties: {
    /** Competência do processo; nula enquanto não definida. */
    competence: { anyOf: [{ type: 'string', enum: LAW_COMPETENCE_CODES }, { type: 'null' }] },
    id: { type: 'string', minLength: 1, maxLength: 64 },
    cnj: { type: 'string', pattern: canonicalCnjPattern },
    situation: { anyOf: [{ type: 'null' }, {
      type: 'object', additionalProperties: false, required: ['text', 'movement', 'date', 'origin'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 255 },
        movement: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
        date: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        origin: { type: 'string', enum: ['datajud', 'manual'] },
      },
    }] },
    situationEditable: { type: 'boolean' },
    sector: { anyOf: [{ type: 'null' }, {
      type: 'object', additionalProperties: false, required: ['id', 'name', 'since', 'origin', 'act'],
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 64 },
        name: { type: 'string', minLength: 1, maxLength: 80 },
        since: { type: ['string', 'null'], format: 'date-time' },
        origin: { type: ['string', 'null'], enum: ['manual', 'model', 'datajud', null] },
        act: { type: ['string', 'null'], maxLength: 255 },
      },
    }] },
    idle: lawProcessIdleSchema,
    prescription: { anyOf: [{ type: 'null' }, lawProcessPrescriptionSchema] },
    custodySignal: { anyOf: [{ type: 'null' }, lawCustodySignalSchema] },
    subjects: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 255 } },
    className: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
    confidentialityLevel: { type: 'integer', enum: LAW_PROCESS_CONFIDENTIALITY_LEVELS },
    lastConsultedAt: { type: ['string', 'null'], format: 'date-time' },
    lastConsultedSource: { type: ['string', 'null'], enum: ['datajud', 'djen', null] },
    hasNews: { type: 'boolean' },
    createdAt: { type: 'string', format: 'date-time' },
  },
};

export const lawProcessListSchema = {
  type: 'object', additionalProperties: false, required: ['processes', 'total', 'page', 'pageSize'],
  properties: {
    processes: { type: 'array', maxItems: 100, items: lawProcessListItemSchema },
    total: { type: 'integer', minimum: 0 }, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 100 },
  },
};

const lawProcessSummaryCountSchema = {
  type: 'object', additionalProperties: false, required: ['label', 'value'],
  properties: { label: { type: ['string', 'null'], maxLength: 255 }, value: { type: 'integer', minimum: 0 } },
};

/** Painel de Gestão de Processos (REI-700): contagens de todos os processos visíveis, calculadas no servidor. */
export const lawProcessSummarySchema = {
  type: 'object', additionalProperties: false,
  required: ['total', 'withNews', 'noSituation', 'restricted', 'recent', 'situations', 'classes', 'generatedAt'],
  properties: {
    total: { type: 'integer', minimum: 0 },
    withNews: { type: 'integer', minimum: 0 },
    noSituation: { type: 'integer', minimum: 0 },
    restricted: { type: 'integer', minimum: 0 },
    recent: { type: 'integer', minimum: 0 },
    situations: { type: 'array', maxItems: 50, items: lawProcessSummaryCountSchema },
    classes: { type: 'array', maxItems: 50, items: lawProcessSummaryCountSchema },
    /** Processos parados: `attention`, `over` e `official` são cumulativos, como no filtro do Acervo. */
    idle: { type: 'object', additionalProperties: false, required: LAW_IDLE_FILTERS,
      properties: Object.fromEntries(LAW_IDLE_FILTERS.map((level) => [level, { type: 'integer', minimum: 0 }])) },
    /** Os pausados, pelo motivo. */
    idlePauses: { type: 'object', additionalProperties: false, required: LAW_IDLE_PAUSES,
      properties: Object.fromEntries(LAW_IDLE_PAUSES.map((pause) => [pause, { type: 'integer', minimum: 0 }])) },
    /** Dos contados em `idle.attention`, quantos têm expedição em espera. Ausente para quem não lê expedições. */
    idleExpeditions: { type: 'integer', minimum: 0 },
    /** Prescrição: cada processo conta uma vez, pela imputação em pior situação. */
    prescription: { type: 'object', additionalProperties: false, required: LAW_PRESCRIPTION_FILTERS,
      properties: Object.fromEntries(LAW_PRESCRIPTION_FILTERS.map((level) => [level, { type: 'integer', minimum: 0 }])) },
    /** Andamentos de prisão e de soltura que a ficha não registra. */
    custodySignals: { type: 'object', additionalProperties: false, required: LAW_CUSTODY_SIGNALS,
      properties: Object.fromEntries(LAW_CUSTODY_SIGNALS.map((kind) => [kind, { type: 'integer', minimum: 0 }])) },
    generatedAt: { type: 'string', format: 'date-time' },
  },
};

/** Série por dia do painel do Início (REI-895). Nulo é dia sem registro, nunca zero. */
export const lawProcessDailySeriesSchema = {
  type: 'object', additionalProperties: false, required: ['timeZone', 'from', 'to', 'days'],
  properties: {
    timeZone: { type: 'string' },
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
    days: {
      type: 'array', maxItems: 91,
      items: {
        type: 'object', additionalProperties: false, required: ['day', 'activeProcesses', 'dueSoonTasks', 'movements'],
        properties: {
          day: { type: 'string', format: 'date' },
          activeProcesses: { type: ['integer', 'null'], minimum: 0 },
          dueSoonTasks: { type: ['integer', 'null'], minimum: 0 },
          movements: { type: ['integer', 'null'], minimum: 0 },
        },
      },
    },
  },
};

/** Saúde da fila DataJud/DJEN no módulo Processos (REI-853): pendentes e esgotadas para quem lê processos. */
export const lawConsultationHealthSchema = {
  type: 'object', additionalProperties: false,
  required: ['available', 'pending', 'running', 'failed', 'oldestPendingAt'],
  properties: {
    available: { type: 'boolean' },
    pending: { type: 'integer', minimum: 0 },
    running: { type: 'integer', minimum: 0 },
    failed: { type: 'integer', minimum: 0 },
    oldestPendingAt: { type: ['string', 'null'], format: 'date-time' },
  },
};

/**
 * Situações da unidade (cadastro manual e rótulos derivados do DataJud — REI-668).
 * Texto vazio limpa o campo. Editável mesmo após consulta ao DataJud.
 * `situationLabel()` na API devolve só valores desta lista.
 */
export const LAW_PROCESS_UNIT_SITUATIONS = Object.freeze([
  'Em fase de Inquérito',
  'Em andamento',
  'Suspenso',
  'Em Grau de Recurso',
  'Arquivado Provisoriamente',
  'Arquivado Definitivamente',
]);

export const lawProcessSituationInputSchema = {
  type: 'object', additionalProperties: false, required: ['text'],
  properties: {
    text: { type: 'string', maxLength: 120 },
    // Origem da gravação (REI-851): confirmação da sugestão DataJud ou escolha manual da unidade.
    origin: { type: 'string', enum: ['datajud', 'manual'] },
  },
};

/** Evento do histórico de sigilo, situação, classe e inclusões na ficha (REI-858). */
export const lawProcessHistoryEventSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'occurredAt', 'action', 'text', 'actor', 'changes'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    occurredAt: { type: 'string', format: 'date-time' },
    action: { type: 'string', minLength: 1, maxLength: 80 },
    text: { type: 'string', minLength: 1, maxLength: 500 },
    actor: {
      type: 'object', additionalProperties: false, required: ['subject', 'name'],
      properties: {
        subject: { type: 'string', minLength: 1, maxLength: 255 },
        name: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
    changes: {
      type: 'array', maxItems: 20,
      items: {
        type: 'object', additionalProperties: false, required: ['label', 'before', 'after'],
        properties: {
          label: { type: 'string', minLength: 1, maxLength: 80 },
          before: { type: 'string', maxLength: 255 },
          after: { type: 'string', maxLength: 255 },
        },
      },
    },
  },
};

export const lawProcessHistorySchema = {
  type: 'object', additionalProperties: false, required: ['events'],
  properties: {
    events: { type: 'array', maxItems: 200, items: lawProcessHistoryEventSchema },
  },
};

/**
 * Réu de um processo (REI-666). Com CPF: só os quatro últimos dígitos.
 * Sem CPF: `alternativeId` traz a identificação provisória explícita.
 */
export const lawProcessDefendantSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'fullName', 'cpfLast4', 'alternativeId', 'createdAt'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    fullName: { type: 'string', minLength: 1, maxLength: 255 },
    cpfLast4: { anyOf: [{ type: 'string', pattern: '^\\d{4}$' }, { type: 'null' }] },
    alternativeId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 120 }, { type: 'null' }] },
    createdAt: { type: 'string', format: 'date-time' },
  },
};

/** Papéis de uma pessoa em um processo (REI-707). Lista fixa decidida pelo Jorge em 11/12/2026. */
export const LAW_PROCESS_PERSON_ROLES = Object.freeze([
  'defendant', 'victim', 'defense_witness', 'prosecution_witness', 'public_defender',
  'defense_lawyer', 'prosecutor', 'private_prosecutor', 'interested_third_party', 'claimant',
]);

export const LAW_PROCESS_PERSON_ROLE_LABELS = Object.freeze({
  defendant: 'Réu',
  victim: 'Vítima',
  defense_witness: 'Testemunha da defesa',
  prosecution_witness: 'Testemunha da acusação',
  public_defender: 'Defensor público',
  defense_lawyer: 'Defensor',
  prosecutor: 'Promotor de justiça',
  private_prosecutor: 'Assistente de acusação',
  interested_third_party: 'Terceiro interessado',
  claimant: 'Autor',
});

/**
 * Nome do papel conforme a classe do processo (Jorge, 29/12/2026). O papel gravado diz a posição da pessoa e não muda; a classe diz como ela é
 * chamada: o indiciado do inquérito vira réu quando a classe passa a ação penal. Vale a classe mais próxima, subindo pelas superiores na
 * tabela do CNJ, e o que ela não cita fica com o nome de `LAW_PROCESS_PERSON_ROLE_LABELS`. `indicted` é o nome de quem está na posição de réu e
 * tem o indiciamento registrado; só a classe que o traz permite registrá-lo.
 */
const CIVIL_ROLE_LABELS = Object.freeze({ claimant: 'Autor', defendant: 'Réu', defense_lawyer: 'Advogado', prosecution_witness: 'Testemunha do autor', defense_witness: 'Testemunha do réu' });
const ENFORCEMENT_ROLE_LABELS = Object.freeze({ claimant: 'Exequente', defendant: 'Executado', defense_lawyer: 'Advogado', prosecution_witness: 'Testemunha do exequente', defense_witness: 'Testemunha do executado' });
const OPPOSITION_ROLE_LABELS = Object.freeze({ claimant: 'Embargante', defendant: 'Embargado', defense_lawyer: 'Advogado', prosecution_witness: 'Testemunha do embargante', defense_witness: 'Testemunha do embargado' });
const REQUEST_ROLE_LABELS = Object.freeze({ claimant: 'Requerente', defendant: 'Requerido', defense_lawyer: 'Advogado', prosecution_witness: 'Testemunha do requerente', defense_witness: 'Testemunha do requerido' });
export const LAW_CLASS_ROLE_LABELS = Object.freeze({
  277: Object.freeze({ defendant: 'Investigado' }), // Procedimentos investigatórios
  279: Object.freeze({ defendant: 'Investigado', indicted: 'Indiciado' }), // Inquérito policial: indiciado só depois do ato do delegado (Lei 12.830/2013, art. 2º, § 6º)
  280: Object.freeze({ defendant: 'Flagranteado' }), // Auto de prisão em flagrante
  278: Object.freeze({ defendant: 'Autor do fato' }), // Termo circunstanciado
  312: Object.freeze({ defendant: 'Representado' }), // Pedido de prisão, preventiva ou temporária
  1268: Object.freeze({ defendant: 'Requerido', victim: 'Requerente' }), // Medidas protetivas de urgência, Lei Maria da Penha
  10967: Object.freeze({ defendant: 'Requerido', victim: 'Requerente' }), // Medidas protetivas, Estatuto do Idoso
  304: Object.freeze({ defendant: 'Requerente' }), // Liberdade provisória e relaxamento de prisão
  307: Object.freeze({ defendant: 'Paciente' }), // Habeas corpus
  385: Object.freeze({ defendant: 'Apenado' }), // Execução criminal
  2: CIVIL_ROLE_LABELS, // Processo cível e do trabalho
  155: ENFORCEMENT_ROLE_LABELS, // Cumprimento de sentença ou decisão
  12154: ENFORCEMENT_ROLE_LABELS, // Execução de título extrajudicial
  1116: ENFORCEMENT_ROLE_LABELS, // Execução fiscal
  1112: ENFORCEMENT_ROLE_LABELS, // Execução de alimentos
  12078: ENFORCEMENT_ROLE_LABELS, // Cumprimento de sentença contra a Fazenda Pública
  12079: ENFORCEMENT_ROLE_LABELS, // Execução de título extrajudicial contra a Fazenda Pública
  172: OPPOSITION_ROLE_LABELS, // Embargos à execução
  1118: OPPOSITION_ROLE_LABELS, // Embargos à execução fiscal
  37: OPPOSITION_ROLE_LABELS, // Embargos de terceiro
  58: Object.freeze({ claimant: 'Requerente', defendant: 'Interditando' }), // Interdição (CPC, arts. 747 a 755)
  39: Object.freeze({ claimant: 'Inventariante', defendant: 'Inventariado' }), // Inventário; os herdeiros entram como terceiros interessados
  30: Object.freeze({ claimant: 'Inventariante', defendant: 'Inventariado' }), // Arrolamento comum
  31: Object.freeze({ claimant: 'Inventariante', defendant: 'Inventariado' }), // Arrolamento sumário
  120: Object.freeze({ claimant: 'Impetrante', defendant: 'Impetrado' }), // Mandado de segurança cível
  119: Object.freeze({ claimant: 'Impetrante', defendant: 'Impetrado' }), // Mandado de segurança coletivo
  547: Object.freeze({ defendant: 'Adolescente' }), // Infância e Juventude: na seção infracional não há réu (ECA, art. 110)
  1385: REQUEST_ROLE_LABELS, // Seção cível da Infância e Juventude
  15195: REQUEST_ROLE_LABELS, // Seção administrativa da Infância e Juventude (ECA, arts. 194 a 197)
  288: Object.freeze({ defendant: 'Querelado', victim: 'Querelante' }), // Calúnia, injúria e difamação (CPP, arts. 519 a 523)
});

/**
 * Matéria do processo: diz quais papéis ele oferece e se cabem nele a situação prisional e o adicional Réus. Vale a raiz da classe na tabela do
 * CNJ (2, cível; 268, criminal); sem ela, a competência do processo; sem as duas, criminal, como sempre foi. Na Infância e Juventude (547),
 * as seções cível e administrativa são cíveis, e o resto é infracional: os papéis são os do crime, mas quem responde é adolescente, então não
 * há idade mínima, prisão nem adicional Réus.
 */
const CIVIL_COMPETENCES = Object.freeze(['juizado_civel', 'civel', 'familia', 'fazenda_publica', 'juizado_fazenda']);
export function lawProcessMatter(chain, competence) {
  if (chain.includes(268)) return 'criminal';
  if ([2, 1385, 15195].some((code) => chain.includes(code))) return 'civil';
  if (chain.includes(547) || competence === 'infancia') return 'youth';
  return CIVIL_COMPETENCES.includes(competence) ? 'civil' : 'criminal';
}
/** Papéis para vínculo novo, na ordem da tela. O vínculo que já existe com outro papel continua como está. */
export const LAW_MATTER_ROLES = Object.freeze({
  criminal: Object.freeze(LAW_PROCESS_PERSON_ROLES.filter((role) => role !== 'claimant')),
  youth: Object.freeze(LAW_PROCESS_PERSON_ROLES.filter((role) => role !== 'claimant' && role !== 'private_prosecutor')),
  civil: Object.freeze(['claimant', 'defendant', 'defense_lawyer', 'public_defender', 'prosecution_witness', 'defense_witness', 'prosecutor', 'interested_third_party']),
});

/** Sem classe, o nome vem da competência em que ele não é o comum. */
const COMPETENCE_CLASS = Object.freeze({ execucao_penal: 385, infancia: 547 });
/** Os nomes de todos os papéis no processo. `chain` é a classe seguida das superiores; vazia, valem os nomes comuns. */
export function lawRoleLabelsForClass(chain, competence = null) {
  const code = chain.find((entry) => entry in LAW_CLASS_ROLE_LABELS) ?? (chain.length === 0 ? COMPETENCE_CLASS[competence] : undefined);
  const common = lawProcessMatter(chain, competence) === 'civil' ? CIVIL_ROLE_LABELS : {};
  return { ...LAW_PROCESS_PERSON_ROLE_LABELS, ...common, ...(code === undefined ? {} : LAW_CLASS_ROLE_LABELS[code]) };
}

/** O nome da pessoa neste processo: o do papel ou, com o indiciamento registrado e a classe que o admite, o de indiciado. */
export function lawRoleLabel(labels, role, indicted) {
  return role === 'defendant' && indicted && labels.indicted ? labels.indicted : labels[role];
}

/** Vínculo de uma pessoa do cadastro com o processo. Uma pessoa tem um só papel por processo. */
export const lawProcessPersonLinkSchema = {
  type: 'object', additionalProperties: false, required: ['personId', 'role'],
  properties: {
    personId: { type: 'string', minLength: 1, maxLength: 64 },
    role: { type: 'string', enum: LAW_PROCESS_PERSON_ROLES },
    /** Identificação provisória (REI-666), só para quem não tem CPF nem CNPJ cadastrado. */
    provisionalId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 80 }, { type: 'null' }] },
  },
};

export const lawProcessPersonSchema = {
  type: 'object', additionalProperties: false,
  required: ['personId', 'fullName', 'nature', 'role', 'hasTaxId', 'provisionalId', 'createdAt'],
  properties: {
    personId: { type: 'string', minLength: 1, maxLength: 64 },
    fullName: { type: 'string', minLength: 1, maxLength: 255 },
    nature: { type: 'string', enum: ['natural', 'legal'] },
    role: { type: 'string', enum: LAW_PROCESS_PERSON_ROLES },
    hasTaxId: { type: 'boolean' },
    provisionalId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 80 }, { type: 'null' }] },
    createdAt: { type: 'string', format: 'date-time' },
    /** Status da pessoa: há ao menos uma prisão ativa, por este processo ou por outro. */
    detained: { type: 'boolean' },
    /** Situação do réu neste processo; nula para os demais papéis. */
    custodySituation: { anyOf: [{ type: 'string', enum: ['detained', 'released'] }, { type: 'null' }] },
    /** Dia do indiciamento, quando registrado; ausente na resposta de uma versão anterior. */
    indictedOn: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
  },
};

export const lawProcessPeopleSchema = {
  type: 'object', additionalProperties: false, required: ['people', 'formerDefendants', 'defendantsEnabled'],
  properties: {
    people: { type: 'array', items: lawProcessPersonSchema },
    /** Réus do cadastro anterior (tabela antiga) que ainda não aparecem entre as pessoas vinculadas. */
    formerDefendants: { type: 'array', items: lawProcessDefendantSchema },
    /** O adicional Réus está habilitado na unidade: sem ele, o papel Réu não é oferecido para novos vínculos. */
    defendantsEnabled: { type: 'boolean' },
    /** Nome de cada papel neste processo, pela classe; ausente na resposta de uma versão anterior. */
    /** Papéis oferecidos a vínculo novo, na ordem da tela. */
    roles: { type: 'array', items: { type: 'string', enum: LAW_PROCESS_PERSON_ROLES } },
    roleLabels: { type: 'object', additionalProperties: false, properties: Object.fromEntries([...LAW_PROCESS_PERSON_ROLES, 'indicted'].map((role) => [role, { type: 'string' }])) },
  },
};

/** Cadastro: nome + CPF válido, ou nome + identificação alternativa quando não há CPF. */
export const lawProcessDefendantRegistrationSchema = {
  type: 'object', additionalProperties: false, required: ['fullName'],
  properties: {
    fullName: { type: 'string', minLength: 1, maxLength: 255 },
    cpf: { type: 'string', maxLength: 14 },
    alternativeId: { type: 'string', maxLength: 120 },
  },
};

export const lawTaskTypeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'unitId', 'spaceId', 'id', 'code', 'name', 'workflowId', 'defaultAssignmentMode',
    'defaultAssigneeSubject'],
  properties: {
    organizationId: { type: 'string', minLength: 1, maxLength: 64 },
    unitId: { type: 'string', minLength: 1, maxLength: 64 },
    spaceId: { type: 'string', minLength: 1, maxLength: 64 },
    id: { type: 'string', minLength: 1, maxLength: 64 },
    code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}$' },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    workflowId: { type: 'string', minLength: 1, maxLength: 64 },
    defaultAssignmentMode: { type: 'string', enum: TASK_ASSIGNMENT_MODES },
    defaultAssigneeSubject: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
  },
};

export const lawTaskTypeDefaultAssigneeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['assigneeSubject'],
  properties: {
    assigneeSubject: { type: ['string', 'null'], minLength: 1, maxLength: 255 },
  },
};

export const lawTaskCatalogSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['workflow', 'taskTypes'],
  properties: {
    workflow: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object', additionalProperties: false, required: ['id', 'code', 'name', 'stages', 'transitions'],
          properties: {
            id: { type: 'string', minLength: 1, maxLength: 64 },
            code: { type: 'string', minLength: 1, maxLength: 80 },
            name: { type: 'string', minLength: 1, maxLength: 160 },
            stages: { type: 'array', items: {
              type: 'object', additionalProperties: false, required: ['id', 'code', 'name', 'category', 'position', 'terminal'],
              properties: {
                id: { type: 'string', minLength: 1, maxLength: 64 },
                code: { type: 'string', minLength: 1, maxLength: 80 },
                name: { type: 'string', minLength: 1, maxLength: 120 },
                category: { type: 'string', enum: WORKFLOW_STAGE_CATEGORIES },
                position: { type: 'integer', minimum: 1 },
                terminal: { type: 'boolean' },
              },
            } },
            transitions: { type: 'array', items: {
              type: 'object', additionalProperties: false, required: ['code', 'fromStageId', 'toStageId', 'name'],
              properties: {
                code: { type: 'string', minLength: 1, maxLength: 80 },
                fromStageId: { type: 'string', minLength: 1, maxLength: 64 },
                toStageId: { type: 'string', minLength: 1, maxLength: 64 },
                name: { type: 'string', minLength: 1, maxLength: 120 },
              },
            } },
          },
        },
      ],
    },
    taskTypes: { type: 'array', items: lawTaskTypeSchema },
  },
};

export const lawWorkItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'organizationId', 'unitId', 'spaceId', 'id', 'typeId', 'typeCode', 'workflowId', 'stageId',
    'title', 'confidentialityLevel', 'assignee', 'dueAt',
  ],
  properties: {
    organizationId: { type: 'string', minLength: 1, maxLength: 64 },
    unitId: { type: 'string', minLength: 1, maxLength: 64 },
    spaceId: { type: 'string', minLength: 1, maxLength: 64 },
    id: { type: 'string', minLength: 1, maxLength: 64 },
    typeId: { type: 'string', minLength: 1, maxLength: 64 },
    typeCode: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}$' },
    workflowId: { type: 'string', minLength: 1, maxLength: 64 },
    stageId: { type: 'string', minLength: 1, maxLength: 64 },
    parentId: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    title: { type: 'string', minLength: 1, maxLength: 500 },
    confidentialityLevel: { type: 'integer', enum: WORK_ITEM_CONFIDENTIALITY_LEVELS },
    assignee: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object', additionalProperties: false, required: ['issuer', 'subject'],
          properties: {
            issuer: { type: 'string', minLength: 1, maxLength: 255 },
            subject: { type: 'string', minLength: 1, maxLength: 255 },
          },
        },
      ],
    },
    dueAt: { type: ['string', 'null'], format: 'date-time' },
  },
};

export const lawTaskWorkItemSchema = {
  ...lawWorkItemSchema,
  required: [...lawWorkItemSchema.required],
  properties: {
    ...lawWorkItemSchema.properties,
    typeCode: { type: 'string', const: 'task' },
    assignee: {
      type: 'object', additionalProperties: false, required: ['issuer', 'subject'],
      properties: {
        issuer: { type: 'string', minLength: 1, maxLength: 255 },
        subject: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
    dueAt: { type: 'string', format: 'date-time' },
  },
};

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const deepFreeze = (value) => {
  if (Array.isArray(value)) {
    value.forEach(deepFreeze);
    return Object.freeze(value);
  }
  if (isRecord(value)) {
    Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  }
  return value;
};
const nonEmptyString = (value, maxLength) => typeof value === 'string'
  && value.trim() === value && value.length > 0 && value.length <= maxLength;
const isCalendarDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isDateTime = (value) => {
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) return false;
  return isCalendarDate(value.slice(0, 10));
};

export const isWorkItemConfidentialityLevel = (value) =>
  Number.isInteger(value) && WORK_ITEM_CONFIDENTIALITY_LEVELS.includes(value);

export const isLawWorkItem = (value) => {
  if (!isRecord(value)) return false;
  const allowedKeys = new Set([
    'organizationId', 'unitId', 'spaceId', 'id', 'typeId', 'typeCode', 'workflowId', 'stageId',
    'parentId', 'title', 'confidentialityLevel', 'assignee', 'dueAt',
  ]);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) return false;
  if (!['organizationId', 'unitId', 'spaceId', 'id', 'typeId', 'workflowId', 'stageId']
    .every((key) => nonEmptyString(value[key], 64))) return false;
  if (typeof value.typeCode !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(value.typeCode)) return false;
  if (!nonEmptyString(value.title, 500) || !isWorkItemConfidentialityLevel(value.confidentialityLevel)) return false;
  if (value.parentId !== undefined && value.parentId !== null && !nonEmptyString(value.parentId, 64)) return false;
  if (value.assignee !== null && (!isRecord(value.assignee)
    || !nonEmptyString(value.assignee.issuer, 255) || !nonEmptyString(value.assignee.subject, 255))) return false;
  if (value.dueAt !== null && !isDateTime(value.dueAt)) return false;
  return true;
};

export const isLawTaskWorkItem = (value) => isLawWorkItem(value)
  && !['expedition', 'determination'].includes(value.typeCode) && value.assignee !== null && value.dueAt !== null;

export const lawExpeditionTaskAdditionSchema = deepFreeze({
  type: 'object', additionalProperties: false, required: ['taskModelId'],
  properties: {
    taskModelId: { type: 'string', format: 'uuid' },
    assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 },
    allocation: { type: 'string', enum: ['rule', 'lottery', 'self_claim'] },
  },
});

/** The stage in which a task waits for a signature made in another system. */
export const LAW_SIGNATURE_STAGE = 'awaiting_signature';

const signerSubject = { type: 'string', minLength: 1, maxLength: 255 };
const signatureSystem = { type: 'string', minLength: 1, maxLength: 120 };

export const lawSignatureSettingsSchema = deepFreeze({
  type: 'object', additionalProperties: false, required: ['signerSubject', 'systemName'],
  properties: {
    signerSubject: { anyOf: [{ type: 'null' }, signerSubject] },
    systemName: { anyOf: [{ type: 'null' }, signatureSystem] },
  },
});

/** A task is close to its deadline when it is due within this many calendar days. */
export const LAW_NEAR_DUE_DAYS = 3;
export const LAW_NOTIFICATION_TYPES = deepFreeze(['signature', 'overdue', 'due_soon', 'confirmation', 'assignment', 'priority_raised', 'stage_overdue', 'sector_unattended']);

export const lawNotificationReadSchema = deepFreeze({
  type: 'object', additionalProperties: false, required: ['keys'],
  properties: { keys: { type: 'array', minItems: 1, maxItems: 500, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 190 } } },
});

export const lawCancellationSchema = deepFreeze({
  type: 'object', additionalProperties: false,
  properties: { reason: { type: 'string', maxLength: 500 } },
});

export const lawWorkTaskUpdateSchema = deepFreeze({
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: { title: { type: 'string', minLength: 1, maxLength: 500 }, dueAt: { type: 'string', format: 'date-time' } },
});

export const lawExpeditionUpdateSchema = deepFreeze({
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    origin: { type: 'string', minLength: 1, maxLength: 120 },
    priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] },
    determinationTitle: { type: 'string', minLength: 1, maxLength: 500 },
  },
});

/** A code-level preset only; applying it to a unit requires an explicit provisioning action. */
export const expeditionWorkspacePreset = deepFreeze({
  code: 'gestao-expedicoes',
  name: 'Gestão de Expedições',
  version: 1,
  workflow: {
    code: 'ciclo-operacional',
    name: 'Etapas sequenciais da tarefa',
    stages: [
      { code: 'pending', name: 'Pendente', category: 'open', terminal: false },
      { code: 'in_progress', name: 'Em andamento', category: 'active', terminal: false },
      { code: 'awaiting_signature', name: 'Aguardando assinatura', category: 'active', terminal: false },
      { code: 'completed', name: 'Concluída', category: 'completed', terminal: true },
      { code: 'cancelled', name: 'Cancelada', category: 'cancelled', terminal: true },
    ],
    transitions: [
      { code: 'start', fromStageCode: 'pending', toStageCode: 'in_progress', name: 'Iniciar' },
      { code: 'complete-pending', fromStageCode: 'pending', toStageCode: 'completed', name: 'Concluir' },
      { code: 'complete-active', fromStageCode: 'in_progress', toStageCode: 'completed', name: 'Concluir' },
      { code: 'cancel-pending', fromStageCode: 'pending', toStageCode: 'cancelled', name: 'Cancelar' },
      { code: 'cancel-active', fromStageCode: 'in_progress', toStageCode: 'cancelled', name: 'Cancelar' },
      { code: 'request-signature-pending', fromStageCode: 'pending', toStageCode: 'awaiting_signature', name: 'Pedir assinatura' },
      { code: 'request-signature', fromStageCode: 'in_progress', toStageCode: 'awaiting_signature', name: 'Pedir assinatura' },
      { code: 'return-signature', fromStageCode: 'awaiting_signature', toStageCode: 'in_progress', name: 'Devolver para ajuste' },
      { code: 'sign', fromStageCode: 'awaiting_signature', toStageCode: 'completed', name: 'Dar baixa na assinatura' },
      { code: 'cancel-signature', fromStageCode: 'awaiting_signature', toStageCode: 'cancelled', name: 'Cancelar' },
    ],
  },
  itemTypes: [
    {
      code: 'task', name: 'Tarefa', workflowCode: 'ciclo-operacional',
      requiresAssignee: true, requiresDueDate: true, defaultAssignmentMode: 'rule', completionPolicy: 'manual',
    },
    {
      code: 'expedition', name: 'Expedição', workflowCode: 'ciclo-operacional',
      requiresAssignee: false, requiresDueDate: false, defaultAssignmentMode: 'manual',
      completionPolicy: 'all_children_of_type_terminal', completionChildTypeCode: 'task',
    },
  ],
  hierarchy: [
    {
      parentTypeCode: 'expedition', childTypeCode: 'task', relationshipCode: 'contains_task',
      minChildren: 1, maxChildren: null,
    },
  ],
  boards: [
    { code: 'backlog', name: 'Backlog', kind: 'backlog' },
    { code: 'operational-board', name: 'Quadro operacional', kind: 'kanban', columns: ['pending', 'in_progress', 'awaiting_signature', 'completed'] },
  ],
});

export const initialTaskCatalogPreset = deepFreeze({
  version: 1,
  workflow: {
    code: 'ciclo-operacional',
    name: 'Etapas sequenciais da tarefa',
    stages: [
      { code: 'pending', name: 'Pendente', category: 'open', terminal: false },
      { code: 'in_progress', name: 'Em andamento', category: 'active', terminal: false },
      { code: 'awaiting_signature', name: 'Aguardando assinatura', category: 'active', terminal: false },
      { code: 'completed', name: 'Concluída', category: 'completed', terminal: true },
      { code: 'cancelled', name: 'Cancelada', category: 'cancelled', terminal: true },
    ],
    transitions: [
      { code: 'start', fromStageCode: 'pending', toStageCode: 'in_progress', name: 'Iniciar' },
      { code: 'complete-pending', fromStageCode: 'pending', toStageCode: 'completed', name: 'Concluir' },
      { code: 'complete-active', fromStageCode: 'in_progress', toStageCode: 'completed', name: 'Concluir' },
      { code: 'cancel-pending', fromStageCode: 'pending', toStageCode: 'cancelled', name: 'Cancelar' },
      { code: 'cancel-active', fromStageCode: 'in_progress', toStageCode: 'cancelled', name: 'Cancelar' },
      { code: 'request-signature-pending', fromStageCode: 'pending', toStageCode: 'awaiting_signature', name: 'Pedir assinatura' },
      { code: 'request-signature', fromStageCode: 'in_progress', toStageCode: 'awaiting_signature', name: 'Pedir assinatura' },
      { code: 'return-signature', fromStageCode: 'awaiting_signature', toStageCode: 'in_progress', name: 'Devolver para ajuste' },
      { code: 'sign', fromStageCode: 'awaiting_signature', toStageCode: 'completed', name: 'Dar baixa na assinatura' },
      { code: 'cancel-signature', fromStageCode: 'awaiting_signature', toStageCode: 'cancelled', name: 'Cancelar' },
    ],
  },
  types: [
    {
      code: 'task',
      name: 'Tarefa',
      workflowCode: 'ciclo-operacional',
      defaultAssignmentMode: 'rule',
    },
  ],
});

const cnjDigits = (value) => {
  if (typeof value !== 'string') return null;
  if (/^\d{20}$/.test(value)) return value;
  if (/^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/.test(value)) return value.replace(/\D/g, '');
  return null;
};

export function isValidCnjNumber(value) {
  const digits = cnjDigits(value);
  if (!digits) return false;
  const checkedNumber = `${digits.slice(0, 7)}${digits.slice(9)}00`;
  const expectedCheckDigits = String(98n - (BigInt(checkedNumber) % 97n)).padStart(2, '0');
  return digits.slice(7, 9) === expectedCheckDigits;
}

const isProcessSubjects = (value) => Array.isArray(value)
  && value.length <= LAW_PROCESS_MAX_SUBJECTS
  && value.every((subject) => nonEmptyString(subject, 255))
  && new Set(value).size === value.length;
const isLegalPriorityCodes = (value) => Array.isArray(value)
  && value.every((code) => LAW_LEGAL_PRIORITY_CODES.includes(code))
  && new Set(value).size === value.length;
const isProcessLegalPriority = (value) => isRecord(value)
  && Object.keys(value).every((key) => ['code', 'weight'].includes(key))
  && LAW_LEGAL_PRIORITY_CODES.includes(value.code)
  && Number.isInteger(value.weight) && value.weight >= 0 && value.weight <= 65535;

const isOptionalCompetence = (value) => value === undefined || LAW_COMPETENCE_CODES.includes(value);

export function isLawProcessRegistration(value) {
  return isRecord(value)
    && Object.keys(value).every((key) => [
      'cnj', 'defendantName', 'confidentialityLevel', 'className', 'subjects', 'legalPriorities', 'classCode', 'subjectCodes', 'competence',
    ].includes(key))
    && isOptionalCompetence(value.competence)
    && (value.classCode === undefined || value.classCode === null || Number.isSafeInteger(value.classCode) && value.classCode >= 0)
    && (value.subjectCodes === undefined || Array.isArray(value.subjectCodes) && value.subjectCodes.length <= LAW_PROCESS_MAX_SUBJECTS
      && new Set(value.subjectCodes).size === value.subjectCodes.length
      && value.subjectCodes.every((code) => Number.isSafeInteger(code) && code >= 0))
    && (value.className === undefined || value.className === null || nonEmptyString(value.className, 255))
    && (value.subjects === undefined || isProcessSubjects(value.subjects))
    && (value.legalPriorities === undefined || isLegalPriorityCodes(value.legalPriorities))
    && ['cnj', 'confidentialityLevel'].every((key) => key in value)
    && isValidCnjNumber(value.cnj)
    && (value.defendantName === undefined || value.defendantName === null || nonEmptyString(value.defendantName, 255))
    && Number.isInteger(value.confidentialityLevel)
    && LAW_PROCESS_CONFIDENTIALITY_LEVELS.includes(value.confidentialityLevel);
}

const processUpdateKeys = [
  'confidentialityLevel', 'className', 'subjects', 'legalPriorities', 'classCode', 'subjectCodes', 'competence', 'deadlinesRunInRecess',
];

export function isLawProcessUpdate(value) {
  return isRecord(value)
    && Object.keys(value).length >= 1
    && Object.keys(value).every((key) => processUpdateKeys.includes(key))
    && isOptionalCompetence(value.competence)
    && (value.deadlinesRunInRecess === undefined || typeof value.deadlinesRunInRecess === 'boolean')
    && (value.classCode === undefined || value.classCode === null || Number.isSafeInteger(value.classCode) && value.classCode >= 0)
    && (value.subjectCodes === undefined || Array.isArray(value.subjectCodes) && value.subjectCodes.length <= LAW_PROCESS_MAX_SUBJECTS
      && new Set(value.subjectCodes).size === value.subjectCodes.length
      && value.subjectCodes.every((code) => Number.isSafeInteger(code) && code >= 0))
    && (value.className === undefined || value.className === null || nonEmptyString(value.className, 255))
    && (value.subjects === undefined || isProcessSubjects(value.subjects))
    && (value.legalPriorities === undefined || isLegalPriorityCodes(value.legalPriorities))
    && (value.confidentialityLevel === undefined
      || Number.isInteger(value.confidentialityLevel)
        && LAW_PROCESS_CONFIDENTIALITY_LEVELS.includes(value.confidentialityLevel));
}

export function isLawProcess(value) {
  return isRecord(value)
    && Object.keys(value).every((key) => [
      'organizationId', 'unitId', 'id', 'cnj', 'defendantName', 'confidentialityLevel', 'className', 'subjects',
      'classCode', 'subjectCodes', 'legalPriorities', 'lockedLegalPriorities', 'createdAt', 'competence', 'deadlinesRunInRecess',
    ].includes(key))
    && (value.deadlinesRunInRecess === undefined || typeof value.deadlinesRunInRecess === 'boolean')
    && (value.competence === null || isOptionalCompetence(value.competence))
    && (value.lockedLegalPriorities === undefined || isLegalPriorityCodes(value.lockedLegalPriorities))
    && (value.classCode === null || Number.isSafeInteger(value.classCode) && value.classCode >= 0)
    && Array.isArray(value.subjectCodes) && value.subjectCodes.length === value.subjects.length
    && value.subjectCodes.every((code) => code === null || Number.isSafeInteger(code) && code >= 0)
    && (value.className === null || nonEmptyString(value.className, 255))
    && isProcessSubjects(value.subjects)
    && Array.isArray(value.legalPriorities)
    && value.legalPriorities.every(isProcessLegalPriority)
    && new Set(value.legalPriorities.map((priority) => priority.code)).size === value.legalPriorities.length
    && ['organizationId', 'unitId', 'id'].every((key) => nonEmptyString(value[key], 64))
    && typeof value.cnj === 'string'
    && /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/.test(value.cnj)
    && isValidCnjNumber(value.cnj)
    && (value.defendantName === null || nonEmptyString(value.defendantName, 255))
    && LAW_PROCESS_CONFIDENTIALITY_LEVELS.includes(value.confidentialityLevel)
    && isDateTime(value.createdAt);
}

export const LAW_TASK_LIST_COLUMNS = Object.freeze(['select', 'cnj', 'type', 'title', 'stage', 'assignee', 'due', 'priorities']);
export const LAW_TASK_LIST_ESSENTIAL_COLUMNS = Object.freeze(['select', 'cnj', 'title']);
export const LAW_TASK_LIST_DEFAULT_PAGE_SIZE = 25;

/**
 * Identificador reservado de espaço (REI-830): `/workspaces/all/...` soma, nas leituras que o aceitam (lista de tarefas,
 * prazos e histórico da Central, avisos e assinaturas), todos os espaços ativos da unidade da sessão.
 */
export const LAW_ALL_SPACES = 'all';

/** Parâmetro de rota das leituras que aceitam um espaço ou o escopo agregado. */
export const lawSpaceScopeParamsSchema = deepFreeze({
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
});

export const lawTaskListQuerySchema = {
  type: 'object', additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 100 },
    mine: { type: 'boolean' },
    pending: { type: 'boolean' },
    due: { type: 'string', enum: ['overdue', 'today'] },
    open: { type: 'boolean' },
    type: { type: 'string', minLength: 1, maxLength: 80 },
    stage: { type: 'string', minLength: 1, maxLength: 80 },
    assignee: { type: 'string', minLength: 1, maxLength: 255 },
    priority: { type: 'string', enum: EXPEDITION_PRIORITIES },
    sort: { type: 'string', enum: ['ranking', 'due', 'nearest'] },
    dueFrom: { type: 'string', format: 'date' },
    dueTo: { type: 'string', format: 'date' },
    page: { type: 'integer', minimum: 1, maximum: 100000, default: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100, default: LAW_TASK_LIST_DEFAULT_PAGE_SIZE },
  },
};

export const lawExpeditionListQuerySchema = {
  type: 'object', additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 100 },
    mine: { type: 'boolean' },
    pending: { type: 'boolean' },
    open: { type: 'boolean' },
    due: { type: 'string', enum: ['overdue', 'today'] },
    stage: { type: 'string', minLength: 1, maxLength: 80 },
    priority: { type: 'string', enum: EXPEDITION_PRIORITIES },
    sort: { type: 'string', enum: ['attention', 'due', 'created'] },
    page: { type: 'integer', minimum: 1, maximum: 100000, default: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100, default: LAW_TASK_LIST_DEFAULT_PAGE_SIZE },
  },
};

export const lawTaskListPreferencesSchema = {
  type: 'object', additionalProperties: false, required: ['columns', 'density', 'theme'],
  properties: {
    columns: {
      type: 'array', minItems: LAW_TASK_LIST_COLUMNS.length, maxItems: LAW_TASK_LIST_COLUMNS.length,
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'visible'],
        properties: { id: { type: 'string', enum: LAW_TASK_LIST_COLUMNS }, visible: { type: 'boolean' } },
      },
    },
    density: { type: 'string', enum: ['compact', 'comfortable'] },
    theme: { type: 'string', enum: ['light', 'dark'] },
  },
};

export const defaultLawTaskListPreferences = () => ({
  columns: LAW_TASK_LIST_COLUMNS.map((id) => ({ id, visible: true })), density: 'compact', theme: 'light',
});

/** Every column exactly once, and the essential ones always visible. */
export function isLawTaskListPreferences(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.columns)) return false;
  if (!['compact', 'comfortable'].includes(value.density) || !['light', 'dark'].includes(value.theme)) return false;
  if (value.columns.length !== LAW_TASK_LIST_COLUMNS.length) return false;
  const ids = new Set();
  for (const column of value.columns) {
    if (!column || !LAW_TASK_LIST_COLUMNS.includes(column.id) || typeof column.visible !== 'boolean') return false;
    if (LAW_TASK_LIST_ESSENTIAL_COLUMNS.includes(column.id) && !column.visible) return false;
    ids.add(column.id);
  }
  return ids.size === LAW_TASK_LIST_COLUMNS.length;
}

/** Widgets of the central page. Their order here is the order of the Display menu. */
export const LAW_CENTRAL_WIDGET_IDS = ['mine', 'overdue', 'dueToday', 'pendingConfirmation', 'deadlines', 'pendencies', 'expeditions'];
export const LAW_CENTRAL_COLUMNS = 12;
export const LAW_CENTRAL_LAYOUT_VERSION = 2;

// Disposição padrão da tela v9: faixa de quatro indicadores, gráfico de prazos à esquerda, pendências e expedições à direita.
const CENTRAL_DEFAULT_PLACEMENT = {
  mine: { x: 0, y: 0, w: 3, h: 2 },
  overdue: { x: 3, y: 0, w: 3, h: 2 },
  dueToday: { x: 6, y: 0, w: 3, h: 2 },
  pendingConfirmation: { x: 9, y: 0, w: 3, h: 2 },
  deadlines: { x: 0, y: 2, w: 8, h: 6 },
  pendencies: { x: 8, y: 2, w: 4, h: 4 },
  expeditions: { x: 8, y: 6, w: 4, h: 2 },
};

const centralPlacementSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'visible', 'x', 'y', 'w', 'h'],
  properties: {
    id: { type: 'string', enum: LAW_CENTRAL_WIDGET_IDS },
    visible: { type: 'boolean' },
    x: { type: 'integer', minimum: 0, maximum: LAW_CENTRAL_COLUMNS - 2 },
    y: { type: 'integer', minimum: 0, maximum: 10000 },
    w: { type: 'integer', minimum: 2, maximum: LAW_CENTRAL_COLUMNS },
    h: { type: 'integer', minimum: 2, maximum: 40 },
  },
};

export const lawCentralLayoutSchema = {
  type: 'object', additionalProperties: false, required: ['version', 'widgets'],
  properties: {
    version: { type: 'integer', enum: [LAW_CENTRAL_LAYOUT_VERSION] },
    widgets: {
      type: 'array', minItems: LAW_CENTRAL_WIDGET_IDS.length, maxItems: LAW_CENTRAL_WIDGET_IDS.length,
      items: centralPlacementSchema,
    },
  },
};

export const defaultLawCentralLayout = () => ({
  version: LAW_CENTRAL_LAYOUT_VERSION,
  widgets: LAW_CENTRAL_WIDGET_IDS.map((id) => ({ id, visible: true, ...CENTRAL_DEFAULT_PLACEMENT[id] })),
});

/** Every widget exactly once, each inside the grid, and at least one widget visible. */
export function isLawCentralLayout(value) {
  if (!value || typeof value !== 'object' || value.version !== LAW_CENTRAL_LAYOUT_VERSION) return false;
  if (!Array.isArray(value.widgets) || value.widgets.length !== LAW_CENTRAL_WIDGET_IDS.length) return false;
  const ids = new Set();
  let anyVisible = false;
  for (const widget of value.widgets) {
    if (!widget || typeof widget !== 'object' || !LAW_CENTRAL_WIDGET_IDS.includes(widget.id) || typeof widget.visible !== 'boolean') return false;
    const { x, y, w, h } = widget;
    if (![x, y, w, h].every(Number.isInteger)) return false;
    if (x < 0 || x > LAW_CENTRAL_COLUMNS - 2 || y < 0 || y > 10000) return false;
    if (w < 2 || w > LAW_CENTRAL_COLUMNS || x + w > LAW_CENTRAL_COLUMNS || h < 2 || h > 40) return false;
    ids.add(widget.id);
    anyVisible ||= widget.visible;
  }
  return ids.size === LAW_CENTRAL_WIDGET_IDS.length && anyVisible;
}

// Painel geral (página inicial): cartões dos painéis de cada módulo, escolhidos e dispostos por cada usuário.
// Só a disposição é guardada: cada cartão pede os seus próprios dados à API, então ela nunca concede acesso.
export const LAW_HOME_CARD_IDS = [
  'exp.mine', 'exp.overdue', 'exp.dueToday', 'exp.pendingConfirmation', 'exp.deadlines', 'exp.pendencies', 'exp.expeditions',
  'proc.total', 'proc.withNews', 'proc.noSituation', 'proc.restricted', 'proc.idle', 'proc.prescription', 'proc.situations',
  'proc.active', 'exp.dueSoon', 'proc.hearings', 'exp.signatures',
  'proc.movements', 'exp.nextDeadlines', 'proc.agenda',
  'pes.total', 'pes.natural', 'pes.legal', 'pes.recent',
  'sis.members', 'sis.suspended', 'sis.withoutCpf', 'sis.profiles', 'sis.accessChanges',
];
/**
 * A versão 2 (REI-892) mede a altura em linhas de 42 px com 20 px entre elas; a 1 usava linhas de 72 px com 12 px.
 * As duas têm a mesma forma e são aceitas; `upgradeLawHomeLayout` leva a 1 para a 2.
 */
export const LAW_HOME_LAYOUT_VERSION = 2;
const HOME_LAYOUT_VERSIONS = [1, LAW_HOME_LAYOUT_VERSION];
const HOME_MAX_HEIGHT = 60;
const HOME_MAX_Y = 20000;
/** Tamanho máximo do título que o usuário dá a um cartão. */
export const LAW_HOME_TITLE_MAX = 60;

const HOME_DEFAULT_PLACEMENT = {
  'proc.active': { x: 0, y: 0, w: 3, h: 2 },
  'exp.dueSoon': { x: 3, y: 0, w: 3, h: 2 },
  'proc.hearings': { x: 6, y: 0, w: 3, h: 2 },
  'exp.signatures': { x: 9, y: 0, w: 3, h: 2 },
  'proc.movements': { x: 0, y: 2, w: 8, h: 5 },
  'proc.situations': { x: 8, y: 2, w: 4, h: 5 },
  'exp.nextDeadlines': { x: 0, y: 7, w: 8, h: 5 },
  'proc.agenda': { x: 8, y: 7, w: 4, h: 5 },
  'exp.mine': { x: 0, y: 12, w: 3, h: 3 },
  'exp.overdue': { x: 3, y: 12, w: 3, h: 3 },
  'exp.dueToday': { x: 6, y: 12, w: 3, h: 3 },
  'exp.pendingConfirmation': { x: 9, y: 12, w: 3, h: 3 },
  'exp.deadlines': { x: 0, y: 15, w: 8, h: 8 },
  'exp.pendencies': { x: 8, y: 15, w: 4, h: 5 },
  'proc.total': { x: 0, y: 23, w: 4, h: 3 },
  'proc.withNews': { x: 4, y: 23, w: 4, h: 3 },
  'pes.total': { x: 8, y: 23, w: 4, h: 3 },
};

/**
 * Cartões de número que aceitam filtro próprio e os critérios de cada um.
 * Expedições: tipo, prioridade e etapa da tarefa. Processos: situação e classe. Pessoas: tipo de documento.
 */
export const LAW_HOME_FILTER_KEYS = Object.freeze({
  'exp.mine': ['type', 'priority', 'stage'],
  'exp.overdue': ['type', 'priority', 'stage'],
  'exp.dueToday': ['type', 'priority', 'stage'],
  'exp.pendingConfirmation': ['type', 'priority', 'stage'],
  'proc.total': ['situation', 'class'],
  'proc.withNews': ['situation', 'class'],
  'proc.noSituation': ['class'],
  'proc.idle': ['situation', 'class'],
  'proc.prescription': ['situation', 'class'],
  'proc.restricted': ['situation', 'class'],
  'pes.total': ['document'],
  'pes.natural': ['document'],
  'pes.legal': ['document'],
  'pes.recent': ['document'],
});
export const LAW_HOME_FILTERABLE_CARD_IDS = Object.keys(LAW_HOME_FILTER_KEYS);

const homeCardFilterSchema = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    type: { type: 'string', minLength: 1, maxLength: 80 },
    priority: { type: 'string', enum: EXPEDITION_PRIORITIES },
    stage: { type: 'string', minLength: 1, maxLength: 80 },
    situation: { type: 'string', minLength: 1, maxLength: 120 },
    class: { type: 'string', minLength: 1, maxLength: 255 },
    // Mesma lista de LAW_PERSON_DOCUMENT_TYPES, declarada mais abaixo.
    document: { type: 'string', enum: ['cpf', 'cnpj', 'rg', 'cnh', 'passport', 'oab', 'other'] },
  },
};

const homePlacementSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'x', 'y', 'w', 'h'],
  properties: {
    id: { type: 'string', enum: LAW_HOME_CARD_IDS },
    x: { type: 'integer', minimum: 0, maximum: LAW_CENTRAL_COLUMNS - 2 },
    y: { type: 'integer', minimum: 0, maximum: HOME_MAX_Y },
    w: { type: 'integer', minimum: 2, maximum: LAW_CENTRAL_COLUMNS },
    h: { type: 'integer', minimum: 2, maximum: HOME_MAX_HEIGHT },
    title: { type: 'string', minLength: 1, maxLength: LAW_HOME_TITLE_MAX },
    filter: homeCardFilterSchema,
  },
};

export const lawHomeLayoutSchema = {
  type: 'object', additionalProperties: false, required: ['version', 'cards'],
  properties: {
    version: { type: 'integer', enum: HOME_LAYOUT_VERSIONS },
    cards: { type: 'array', maxItems: LAW_HOME_CARD_IDS.length, items: homePlacementSchema },
  },
};

export const defaultLawHomeLayout = () => ({
  version: LAW_HOME_LAYOUT_VERSION,
  cards: Object.entries(HOME_DEFAULT_PLACEMENT).map(([id, place]) => ({ id, ...place })),
});

/** Cada cartão no máximo uma vez, todos dentro da grade. A lista pode ficar vazia: o usuário adiciona de novo. */
export function isLawHomeLayout(value) {
  if (!value || typeof value !== 'object' || !HOME_LAYOUT_VERSIONS.includes(value.version)) return false;
  if (!Array.isArray(value.cards) || value.cards.length > LAW_HOME_CARD_IDS.length) return false;
  const ids = new Set();
  for (const card of value.cards) {
    if (!card || typeof card !== 'object' || !LAW_HOME_CARD_IDS.includes(card.id) || ids.has(card.id)) return false;
    const { x, y, w, h } = card;
    if (![x, y, w, h].every(Number.isInteger)) return false;
    if (x < 0 || x > LAW_CENTRAL_COLUMNS - 2 || y < 0 || y > HOME_MAX_Y) return false;
    if (w < 2 || w > LAW_CENTRAL_COLUMNS || x + w > LAW_CENTRAL_COLUMNS || h < 2 || h > HOME_MAX_HEIGHT) return false;
    if (card.title !== undefined && (typeof card.title !== 'string' || card.title.trim() !== card.title || card.title.length < 1 || card.title.length > LAW_HOME_TITLE_MAX)) return false;
    if (card.filter !== undefined && !isLawHomeCardFilter(card.filter, card.id)) return false;
    ids.add(card.id);
  }
  return true;
}

/** Passo da grade em cada versão: a altura da linha mais o espaço entre elas. */
const HOME_ROW_STEP = { 1: 84, 2: 62 };

/** A disposição na versão atual: as alturas da versão 1 viram o número de linhas da 2 que ocupa quase a mesma altura na tela. */
export function upgradeLawHomeLayout(layout) {
  if (layout.version === LAW_HOME_LAYOUT_VERSION) return layout;
  // Converte as bordas, e não a altura: cartões encostados continuam encostados, e nenhum passa por cima do outro.
  const edge = (row) => Math.round((row * HOME_ROW_STEP[1]) / HOME_ROW_STEP[2]);
  return {
    ...layout,
    version: LAW_HOME_LAYOUT_VERSION,
    cards: layout.cards.map((card) => ({ ...card, y: edge(card.y), h: edge(card.y + card.h) - edge(card.y) })),
  };
}

/** Filtro de um cartão: só nos cartões filtráveis, ao menos um critério e só os critérios daquele cartão. */
export function isLawHomeCardFilter(value, id) {
  const allowed = LAW_HOME_FILTER_KEYS[id];
  if (!allowed || !value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.some((key) => !allowed.includes(key))) return false;
  const text = (item, max) => typeof item === 'string' && item.length >= 1 && item.length <= max;
  if (value.type !== undefined && !text(value.type, 80)) return false;
  if (value.stage !== undefined && !text(value.stage, 80)) return false;
  if (value.situation !== undefined && !text(value.situation, 120)) return false;
  if (value.class !== undefined && !text(value.class, 255)) return false;
  if (value.document !== undefined && !LAW_PERSON_DOCUMENT_TYPES.includes(value.document)) return false;
  return value.priority === undefined || EXPEDITION_PRIORITIES.includes(value.priority);
}

/** Padrão da unidade: a disposição que vale para quem ainda não personalizou, e os cartões que ninguém pode remover. */
export const lawHomeUnitDefaultSchema = {
  type: 'object', additionalProperties: false, required: ['version', 'cards', 'locked'],
  properties: {
    ...lawHomeLayoutSchema.properties,
    locked: { type: 'array', maxItems: LAW_HOME_CARD_IDS.length, uniqueItems: true, items: { type: 'string', enum: LAW_HOME_CARD_IDS } },
  },
};

/** Uma disposição válida cujos cartões travados estão todos nela. */
export function isLawHomeUnitDefault(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.locked)) return false;
  if (!isLawHomeLayout({ version: value.version, cards: value.cards })) return false;
  const ids = new Set(value.cards.map((card) => card.id));
  return new Set(value.locked).size === value.locked.length && value.locked.every((id) => ids.has(id));
}

export const LAW_ORDERING_WEIGHT_MAX = 10000;

const weightSchema = { type: 'integer', minimum: 0, maximum: LAW_ORDERING_WEIGHT_MAX };
const weightMapSchema = (keys) => ({
  type: 'object', additionalProperties: false, required: [...keys],
  properties: Object.fromEntries(keys.map((key) => [key, weightSchema])),
});
const orderingScalars = ['overdue', 'overduePerDay', 'overdueDaysCap', 'dueToday', 'upcoming', 'agePerDay', 'ageDaysCap', 'legalPriorityCap'];

export const lawTaskOrderingWeightsSchema = {
  type: 'object', additionalProperties: false,
  required: [...orderingScalars, 'taskPriority', 'expeditionPriority', 'legalPriorities'],
  properties: {
    ...Object.fromEntries(orderingScalars.map((key) => [key, weightSchema])),
    taskPriority: weightMapSchema(EXPEDITION_PRIORITIES),
    expeditionPriority: weightMapSchema(EXPEDITION_PRIORITIES),
    legalPriorities: weightMapSchema(LAW_LEGAL_PRIORITY_CODES),
  },
};

/** Starting values used until the unit's lead defines its own. Legal priorities weigh nothing until then. */
export const defaultLawTaskOrderingWeights = () => ({
  overdue: 1000, overduePerDay: 10, overdueDaysCap: 60, dueToday: 600, upcoming: 0,
  taskPriority: { low: 0, medium: 50, high: 150, urgent: 300, critical: 500 },
  expeditionPriority: { low: 0, medium: 25, high: 75, urgent: 150, critical: 250 },
  agePerDay: 1, ageDaysCap: 180, legalPriorityCap: 600,
  legalPriorities: Object.fromEntries(LAW_LEGAL_PRIORITY_CODES.map((code) => [code, 0])),
});

export const LAW_ALLOCATION_ROLE_CODES = Object.freeze(['lead', 'server']);

export const lawAllocationRuleInputSchema = {
  type: 'object', additionalProperties: false, required: ['taskTypeId', 'criterion'],
  properties: {
    taskTypeId: { type: 'string', minLength: 1, maxLength: 64 },
    criterion: { type: 'string', enum: ['user', 'role'] },
    assigneeSubject: { type: 'string', minLength: 1, maxLength: 255 },
    role: { type: 'string', enum: LAW_ALLOCATION_ROLE_CODES },
  },
};

export const lawAllocationRequestSchema = {
  type: 'object', additionalProperties: false, required: ['mode'],
  properties: { mode: { type: 'string', enum: ['rule', 'lottery', 'self_claim', 'open'] } },
};

const lawProductionPersonSchema = {
  type: 'object', additionalProperties: false,
  required: ['subject', 'displayName', 'enabled', 'absent', 'productionUnits', 'pendingTasks', 'elapsedSinceLastDraw'],
  properties: {
    subject: { type: 'string', minLength: 1, maxLength: 255 },
    displayName: { type: ['string', 'null'] },
    enabled: { type: 'boolean' },
    absent: { type: 'boolean' },
    productionUnits: { type: 'integer', minimum: 0 },
    pendingTasks: { type: 'integer', minimum: 0 },
    elapsedSinceLastDraw: { type: ['integer', 'null'], minimum: 0 },
  },
};

const lawProductionCandidateSchema = {
  type: 'object', additionalProperties: false,
  required: ['subject', 'productionUnits', 'pendingTasks', 'elapsedSinceLastDraw'],
  properties: {
    subject: { type: 'string', minLength: 1, maxLength: 255 },
    productionUnits: { type: 'integer', minimum: 0 },
    pendingTasks: { type: 'integer', minimum: 0 },
    elapsedSinceLastDraw: { type: ['integer', 'null'], minimum: 0 },
  },
};

/** Status da distribuição por produção (REI-854). */
export const lawProductionDistributionStatusSchema = {
  type: 'object', additionalProperties: false,
  required: ['active', 'policyVersionId', 'countingStartsAt', 'pendingLimit', 'people'],
  properties: {
    active: { type: 'boolean' },
    policyVersionId: { type: ['string', 'null'], format: 'uuid' },
    countingStartsAt: { type: ['string', 'null'], format: 'date-time' },
    pendingLimit: { type: ['integer', 'null'], minimum: 0 },
    people: { type: 'array', maxItems: 500, items: lawProductionPersonSchema },
  },
};

/** Prévia auditável: sugere responsável sem gravar (REI-854). */
export const lawProductionDistributionPreviewSchema = {
  type: 'object', additionalProperties: false,
  required: ['suggestedSubject', 'draw', 'people'],
  properties: {
    suggestedSubject: { type: ['string', 'null'] },
    draw: {
      type: 'object', additionalProperties: false,
      required: ['seed', 'pendingLimit', 'considered', 'tied', 'subject'],
      properties: {
        seed: { type: 'string', minLength: 1 },
        pendingLimit: { type: 'integer', minimum: 0 },
        considered: { type: 'array', maxItems: 500, items: lawProductionCandidateSchema },
        tied: { type: 'array', maxItems: 500, items: lawProductionCandidateSchema },
        subject: { type: ['string', 'null'] },
      },
    },
    people: { type: 'array', maxItems: 500, items: lawProductionPersonSchema },
  },
};

export const lawProductionPolicyActivationSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'countingStartsAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    countingStartsAt: { type: 'string', format: 'date-time' },
  },
};

// Central analítica: consultas agregadas por unidade. Nenhuma dimensão identifica pessoa.
export const LAW_ANALYTICS_DIMENSIONS = ['stage', 'taskType', 'dueWindow'];
export const LAW_ANALYTICS_WIDGETS = ['indicators', 'breakdown', 'share', 'trend', 'table'];
export const LAW_ANALYTICS_DEFAULT_LAYOUT = {
  dimension: 'stage',
  widgets: [
    { id: 'indicators', visible: true },
    { id: 'breakdown', visible: true },
    { id: 'share', visible: true },
    { id: 'trend', visible: true },
    { id: 'table', visible: true },
  ],
};

export function isLawAnalyticsLayout(value) {
  if (!value || typeof value !== 'object' || !LAW_ANALYTICS_DIMENSIONS.includes(value.dimension)) return false;
  if (!Array.isArray(value.widgets) || value.widgets.length !== LAW_ANALYTICS_WIDGETS.length) return false;
  const ids = new Set();
  for (const widget of value.widgets) {
    if (!widget || !LAW_ANALYTICS_WIDGETS.includes(widget.id) || typeof widget.visible !== 'boolean') return false;
    ids.add(widget.id);
  }
  return ids.size === LAW_ANALYTICS_WIDGETS.length;
}

/** Da decisão ao cumprimento (01/01/2027): períodos, em dias até hoje, pela data do cumprimento. */
export const LAW_FULFILMENT_PERIODS = Object.freeze([30, 90, 365]);
export const lawFulfilmentQuerySchema = {
  type: 'object', additionalProperties: false,
  properties: { days: { type: 'integer', enum: LAW_FULFILMENT_PERIODS, default: 90 } },
};
const fulfilmentMedian = { type: ['number', 'null'], minimum: 0 };
const fulfilmentTimes = { completed: { type: 'integer', minimum: 0 }, measured: { type: 'integer', minimum: 0 }, total: fulfilmentMedian, opening: fulfilmentMedian, execution: fulfilmentMedian };
export const lawFulfilmentReportSchema = {
  type: 'object', additionalProperties: false, required: ['from', 'to', 'generatedAt', 'minimumGroupSize', 'overall', 'groups', 'waiting', 'unfulfilled'],
  properties: {
    from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' }, generatedAt: { type: 'string', format: 'date-time' },
    minimumGroupSize: { type: 'integer', minimum: 1 },
    overall: { type: 'object', additionalProperties: false, required: Object.keys(fulfilmentTimes), properties: fulfilmentTimes },
    groups: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'name', ...Object.keys(fulfilmentTimes)],
      properties: { id: { type: ['string', 'null'] }, name: { type: 'string' }, ...fulfilmentTimes } } },
    waiting: { type: 'object', additionalProperties: false, required: ['count', 'median'], properties: { count: { type: 'integer', minimum: 0 }, median: fulfilmentMedian } },
    unfulfilled: { type: 'integer', minimum: 0 },
  },
};

const analyticsDate = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 };
export const analyticsReportQuerySchema = {
  type: 'object', additionalProperties: false,
  properties: {
    dimension: { type: 'string', enum: LAW_ANALYTICS_DIMENSIONS },
    createdFrom: analyticsDate,
    createdTo: analyticsDate,
  },
};
export const analyticsLayoutSchema = {
  type: 'object', additionalProperties: false, required: ['dimension', 'widgets'],
  properties: {
    dimension: { type: 'string', enum: LAW_ANALYTICS_DIMENSIONS },
    widgets: {
      type: 'array', maxItems: LAW_ANALYTICS_WIDGETS.length,
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'visible'],
        properties: { id: { type: 'string', enum: LAW_ANALYTICS_WIDGETS }, visible: { type: 'boolean' } },
      },
    },
  },
};

/** Operações gerenciais de cumprimento de uma expedição (REI-520); não representam documento processual. */
export const LAW_COMPLIANCE_EVENT_KINDS = Object.freeze(['attempt', 'return', 'partial', 'complied', 'not_complied']);
export const LAW_RECIPIENT_STATUSES = Object.freeze(['pending', 'attempted', 'returned', 'partial', 'complied', 'not_complied']);
export const LAW_COMPLIANCE_CLOSURE = 'closure';

export const lawExpeditionRecipientRegistrationSchema = {
  type: 'object', additionalProperties: false, required: ['name'],
  properties: { name: { type: 'string', minLength: 1, maxLength: 200 } },
};

export const lawComplianceEventSchema = {
  type: 'object', additionalProperties: false, required: ['kind'],
  properties: {
    kind: { type: 'string', enum: [...LAW_COMPLIANCE_EVENT_KINDS] },
    reason: { type: 'string', minLength: 1, maxLength: 500 },
    observation: { type: 'string', minLength: 1, maxLength: 2000 },
    occurredAt: { type: 'string', format: 'date-time' },
  },
};

export const lawComplianceClosureSchema = {
  type: 'object', additionalProperties: false,
  properties: { observation: { type: 'string', minLength: 1, maxLength: 2000 } },
};

/**
 * Cadastro de pessoas (REI-512, REI-701): dados da própria pessoa. O papel (réu, vítima, testemunha, advogado…) não é da
 * pessoa: fica no vínculo com cada processo, porque a mesma pessoa pode ter papéis diferentes em cada um.
 */
export const LAW_PERSON_NATURES = Object.freeze(['natural', 'legal']);
export const LAW_PERSON_DOCUMENT_TYPES = Object.freeze(['cpf', 'cnpj', 'rg', 'cnh', 'passport', 'oab', 'other']);
/** Documentos aceitos por natureza: a pessoa jurídica tem CNPJ e outros registros; a física, os demais. */
export const LAW_PERSON_DOCUMENT_TYPES_BY_NATURE = Object.freeze({
  natural: Object.freeze(['cpf', 'rg', 'cnh', 'passport', 'oab', 'other']),
  legal: Object.freeze(['cnpj', 'other']),
});
export const LAW_BRAZIL_STATES = Object.freeze(['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']);
/** Quantos documentos, endereços, telefones e e-mails cada pessoa pode ter. */
export const LAW_PERSON_LIST_MAX = 10;
/** Níveis da árvore de órgãos (REI-799): do órgão de nível mais alto ao último subordinado, contando os dois. */
export const LAW_ORGAN_MAX_DEPTH = 6;
/** Separador do caminho de um órgão na busca e nas listas: "Polícia Civil › DPM › 1ª DT". */
export const LAW_ORGAN_PATH_SEPARATOR = ' › ';

const optionalText = (maxLength) => ({ anyOf: [{ type: 'string', minLength: 1, maxLength }, { type: 'null' }] });

export const lawPersonDocumentSchema = {
  type: 'object', additionalProperties: false, required: ['type', 'number'],
  properties: {
    type: { type: 'string', enum: LAW_PERSON_DOCUMENT_TYPES },
    number: { type: 'string', minLength: 1, maxLength: 40 },
    issuer: optionalText(60),
    /**
     * REI-842: a ficha devolve o número mascarado (`***.***.*47-25`) com `masked: true`; só a revelação auditada traz o
     * inteiro. Na edição, o item devolvido como veio (mascarado) mantém o número gravado.
     */
    masked: { type: 'boolean' },
  },
};

/** Origem de um contato (REI-842): quem informou, quando e se foi conferido. */
export const LAW_CONTACT_SOURCES = Object.freeze(['person', 'case_file', 'police', 'court_system', 'third_party', 'other']);
export const LAW_CONTACT_SOURCE_LABELS = Object.freeze({
  person: 'A própria pessoa', case_file: 'Autos do processo', police: 'Polícia ou inquérito', court_system: 'Sistema do tribunal',
  third_party: 'Terceiro', other: 'Outra origem',
});
export const lawContactProvenanceSchema = {
  type: 'object', additionalProperties: false, required: ['source'],
  properties: {
    source: { type: 'string', enum: LAW_CONTACT_SOURCES },
    informedBy: optionalText(120),
    informedAt: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    verifiedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
  },
};
const provenanceProperty = { anyOf: [lawContactProvenanceSchema, { type: 'null' }] };

export const lawPersonAddressSchema = {
  type: 'object', additionalProperties: false, required: ['street', 'city', 'state'],
  properties: {
    street: { type: 'string', minLength: 1, maxLength: 200 },
    number: optionalText(20),
    complement: optionalText(120),
    district: optionalText(120),
    city: { type: 'string', minLength: 1, maxLength: 120 },
    state: { type: 'string', enum: LAW_BRAZIL_STATES },
    postalCode: { anyOf: [{ type: 'string', pattern: '^[0-9]{8}$' }, { type: 'null' }] },
    provenance: provenanceProperty,
  },
};

/** Códigos DDD em uso no Brasil (REI-705). */
export const LAW_BRAZIL_DDD = ['11','12','13','14','15','16','17','18','19','21','22','24','27','28','31','32','33','34','35','37','38',
  '41','42','43','44','45','46','47','48','49','51','53','54','55','61','62','63','64','65','66','67','68','69','71','73','74','75','77','79',
  '81','82','83','84','85','86','87','88','89','91','92','93','94','95','96','97','98','99'];
export const LAW_PHONE_CATEGORIES = ['mobile', 'landline'];

/** Número brasileiro (sem "+"): DDD válido e 9 dígitos de celular (começa em 9) ou 8 de fixo (começa em 2 a 5). */
export function lawPhoneCategoryOf(number) {
  if (typeof number !== 'string' || number.startsWith('+') || !LAW_BRAZIL_DDD.includes(number.slice(0, 2))) return null;
  if (number.length === 11 && number[2] === '9') return 'mobile';
  if (number.length === 10 && /[2-5]/.test(number[2])) return 'landline';
  return null;
}

export const lawPersonPhoneSchema = {
  type: 'object', additionalProperties: false, required: ['number'],
  properties: {
    number: { type: 'string', pattern: '^\\+?[0-9]{8,15}$' },
    label: optionalText(40),
    category: { anyOf: [{ type: 'string', enum: LAW_PHONE_CATEGORIES }, { type: 'null' }] },
    primary: { type: 'boolean' },
    provenance: provenanceProperty,
  },
};

/** Canal WhatsApp do cadastro (REI-705): só registra o número; não habilita envio de mensagens. */
export const lawPersonWhatsappSchema = {
  type: 'object', additionalProperties: false, required: ['number'],
  properties: {
    number: { type: 'string', pattern: '^\\+?[0-9]{8,15}$' },
    label: optionalText(40),
    primary: { type: 'boolean' },
    provenance: provenanceProperty,
  },
};

export const lawPersonEmailSchema = {
  type: 'object', additionalProperties: false, required: ['address'],
  properties: { address: { type: 'string', minLength: 3, maxLength: 254 }, provenance: provenanceProperty },
};

/** Vínculo de uma pessoa física com uma pessoa jurídica; a função (sócio, representante…) é do vínculo. */
export const lawPersonCompanyLinkSchema = {
  type: 'object', additionalProperties: false, required: ['companyId'],
  properties: {
    companyId: { type: 'string', minLength: 1, maxLength: 64 },
    role: optionalText(80),
  },
};

const personDataProperties = {
  fullName: { type: 'string', minLength: 1, maxLength: 255 },
  tradeName: optionalText(255),
  birthDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
  birthplace: optionalText(120),
  /** Órgão superior (REI-799): id de outra pessoa jurídica da mesma unidade, ou nulo. Só a pessoa jurídica tem um. */
  parentId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 64 }, { type: 'null' }] },
  /**
   * Sigilo da pessoa (REI-842), nos graus do processo (REI-533): 0 público; 1 só servidor, chefia e magistrada; 2 a 5 só
   * quem lê todos os graus. Fora do grau, a ficha mostra só o nome, sem documentos nem contatos. Só quem lê todos os graus muda.
   */
  confidentialityLevel: { type: 'integer', minimum: 0, maximum: 5 },
};
/** Profissão e etiquetas (Jorge, 30/12/2026): nomes livres, sugeridos a partir dos já usados na unidade. A profissão é só da pessoa física. */
export const LAW_PERSON_LABEL_MAX_LENGTH = 60;
export const LAW_PROFESSION_SUGGESTIONS = Object.freeze(['Advogado(a)', 'Defensor(a) público(a)', 'Médico(a)', 'Perito(a)', 'Policial civil', 'Policial militar',
  'Promotor(a) de justiça', 'Servidor(a) público(a)']);
const personLabelsSchema = { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: { type: 'string', minLength: 1, maxLength: LAW_PERSON_LABEL_MAX_LENGTH, pattern: '^[^|]*[^|\\s][^|]*$' } };
const personLabelProperties = { professions: personLabelsSchema, tags: personLabelsSchema };
export const lawPersonLabelsSchema = {
  type: 'object', additionalProperties: false, required: ['professions', 'tags'],
  properties: { professions: { type: 'array', items: { type: 'string' } }, tags: { type: 'array', items: { type: 'string' } } },
};
const personListProperties = {
  documents: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonDocumentSchema },
  addresses: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonAddressSchema },
  phones: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonPhoneSchema },
  whatsapps: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonWhatsappSchema },
  emails: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonEmailSchema },
  companies: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonCompanyLinkSchema },
};

/**
 * Cadastro e edição. A natureza (física ou jurídica) é escolhida no cadastro e não muda na edição; sem ela, a pessoa é
 * física. Na jurídica, fullName é a razão social. Na edição, cada campo enviado substitui o anterior; listas são
 * substituídas por inteiro.
 */
export const lawPersonRegistrationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['fullName'],
  properties: { nature: { type: 'string', enum: LAW_PERSON_NATURES }, ...personDataProperties, ...personListProperties, ...personLabelProperties,
    confirmDuplicateName: { type: 'boolean' } },
};

/** Edição: os mesmos campos, menos a natureza. */
export const lawPersonUpdateSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: { ...personDataProperties, ...personListProperties, ...personLabelProperties, confirmDuplicateName: { type: 'boolean' } },
};

const personRecordProperties = {
  organizationId: { type: 'string', minLength: 1, maxLength: 64 },
  unitId: { type: 'string', minLength: 1, maxLength: 64 },
  id: { type: 'string', minLength: 1, maxLength: 64 },
  nature: { type: 'string', enum: LAW_PERSON_NATURES },
  ...personDataProperties,
  /** Status "réu preso": há ao menos uma prisão ativa (Jorge, 26/12/2026). Ausente quando a rota não o calcula. */
  detained: { type: 'boolean' },
  createdAt: { type: 'string', format: 'date-time' },
  updatedAt: { type: 'string', format: 'date-time' },
};

/** Linha da lista: sem documentos nem contatos. */
export const lawPersonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'unitId', 'id', 'nature', 'fullName', 'tradeName', 'birthDate', 'birthplace', 'parentId', 'createdAt', 'updatedAt'],
  properties: personRecordProperties,
};

/** Documento principal da pessoa na lista, já mascarado pelo servidor: nunca o número inteiro (REI-771). */
export const lawPersonMaskedDocumentSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'masked'],
  properties: { type: { type: 'string', enum: LAW_PERSON_DOCUMENT_TYPES }, masked: { type: 'string', minLength: 1, maxLength: 32 } },
};

/** Linha da lista e da busca: a pessoa, mais o documento mascarado e a cidade que a distinguem de um homônimo. */
export const lawPersonListItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: [...lawPersonSchema.required, 'document', 'city', 'parentPath'],
  properties: {
    ...personRecordProperties,
    ...personLabelProperties,
    document: { anyOf: [lawPersonMaskedDocumentSchema, { type: 'null' }] },
    city: optionalText(120),
    /** Caminho abreviado dos órgãos acima, do mais alto ao imediato ("Polícia Civil › DPM"); nulo sem órgão superior. */
    parentPath: optionalText(400),
  },
};

/** Tamanho máximo do cursor da lista de pessoas (nome de 255 + id em base64url cabem com folga). */
export const LAW_PEOPLE_CURSOR_MAX_LENGTH = 512;

/**
 * Página da lista de pessoas (etapa 3 do plano de 12/12/2026). `nextCursor` é opaco, vale só com a mesma busca e os
 * mesmos filtros, e `null` quer dizer que não há mais páginas.
 */
export const lawPeopleListPageSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['people', 'nextCursor'],
  properties: {
    people: { type: 'array', items: lawPersonListItemSchema },
    nextCursor: { anyOf: [{ type: 'string', minLength: 1, maxLength: LAW_PEOPLE_CURSOR_MAX_LENGTH }, { type: 'null' }] },
  },
};

const linkedName = { type: 'string', minLength: 1, maxLength: 255 };

/**
 * Cadastro completo de uma pessoa. `companies` traz as jurídicas a que uma pessoa física está vinculada; `members`, as
 * físicas vinculadas a uma pessoa jurídica (só leitura: o vínculo se edita na pessoa física).
 */
export const lawPersonDetailSchema = {
  type: 'object',
  additionalProperties: false,
  required: [...lawPersonSchema.required, 'documents', 'addresses', 'phones', 'whatsapps', 'emails', 'companies', 'members', 'parent'],
  properties: {
    ...personRecordProperties,
    ...personListProperties,
    ...personLabelProperties,
    /** Órgão superior com o caminho completo até ele, para o campo da ficha mostrar o nome sem nova consulta. */
    /** A pessoa tem sigilo acima do que o perfil lê: documentos e contatos vêm vazios (REI-842). */
    restricted: { type: 'boolean' },
    parent: { anyOf: [{
      type: 'object', additionalProperties: false, required: ['id', 'label'],
      properties: { id: { type: 'string', minLength: 1, maxLength: 64 }, label: { type: 'string', minLength: 1, maxLength: 400 } },
    }, { type: 'null' }] },
    companies: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['companyId', 'companyName', 'role'],
      properties: { companyId: { type: 'string', minLength: 1, maxLength: 64 }, companyName: linkedName, role: optionalText(80) },
    } },
    members: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'role'],
      properties: { personId: { type: 'string', minLength: 1, maxLength: 64 }, fullName: linkedName, role: optionalText(80) },
    } },
  },
};

/** Processo em que a pessoa atua, com o papel nele (REI-742). Só traz processos que o perfil pode ler. */
export const lawPersonProcessSchema = {
  type: 'object', additionalProperties: false, required: ['cnj', 'role', 'className', 'confidentialityLevel', 'linkedAt'],
  properties: {
    cnj: { type: 'string', minLength: 1, maxLength: 25 },
    role: { type: 'string', enum: LAW_PROCESS_PERSON_ROLES },
    /** Nome do papel pela classe do processo. */
    roleLabel: { type: 'string' },
    className: optionalText(255),
    confidentialityLevel: { type: 'integer', minimum: 0, maximum: 5 },
    linkedAt: { type: 'string', format: 'date-time' },
  },
};
export const lawPersonProcessesSchema = {
  type: 'object', additionalProperties: false, required: ['processes'],
  properties: {
    processes: { type: 'array', items: lawPersonProcessSchema },
  },
};

/**
 * Árvore de órgãos da ficha (REI-799, modelo B). Lista plana em profundidade, na ordem alfabética de cada nível, do órgão
 * de nível mais alto até o último subordinado: cada linha traz o pai (`parentId`) e o nível (1 a 6). `subordinates` conta
 * os subordinados diretos; `processes` conta os processos em que o órgão atua que o perfil pode ler, ou é nulo quando o
 * perfil não lê processos. `truncated` avisa que a árvore passou do teto de linhas e foi cortada.
 */
export const lawOrganNodeSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'parentId', 'level', 'fullName', 'tradeName', 'subordinates', 'processes'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    parentId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 64 }, { type: 'null' }] },
    level: { type: 'integer', minimum: 1, maximum: LAW_ORGAN_MAX_DEPTH },
    fullName: { type: 'string', minLength: 1, maxLength: 255 },
    tradeName: optionalText(255),
    subordinates: { type: 'integer', minimum: 0 },
    processes: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
  },
};
export const lawOrganStructureSchema = {
  type: 'object', additionalProperties: false, required: ['currentId', 'rootId', 'truncated', 'nodes'],
  properties: {
    currentId: { type: 'string', minLength: 1, maxLength: 64 },
    rootId: { type: 'string', minLength: 1, maxLength: 64 },
    truncated: { type: 'boolean' },
    nodes: { type: 'array', items: lawOrganNodeSchema },
  },
};

/**
 * Resumo da Gestão do Sistema para o Painel geral: cada número é nulo quando o perfil não tem a permissão que o protege
 * (usuários e perfis pedem profiles.read, as alterações de acesso pedem audit.read).
 */
export const lawSystemSummarySchema = {
  type: 'object', additionalProperties: false,
  required: ['members', 'suspended', 'withoutCpf', 'profiles', 'accessChanges', 'generatedAt'],
  properties: {
    members: { type: ['integer', 'null'], minimum: 0 },
    suspended: { type: ['integer', 'null'], minimum: 0 },
    withoutCpf: { type: ['integer', 'null'], minimum: 0 },
    profiles: { type: ['integer', 'null'], minimum: 0 },
    accessChanges: { type: ['integer', 'null'], minimum: 0 },
    generatedAt: { type: 'string', format: 'date-time' },
  },
};

/** Painel de Gestão de Pessoas (REI-701): contagens de todo o cadastro da unidade, calculadas no servidor. */
export const lawPeopleSummarySchema = {
  type: 'object', additionalProperties: false,
  required: ['total', 'natural', 'legal', 'recent', 'generatedAt'],
  properties: {
    total: { type: 'integer', minimum: 0 },
    natural: { type: 'integer', minimum: 0 },
    legal: { type: 'integer', minimum: 0 },
    recent: { type: 'integer', minimum: 0 },
    /** Pessoas distintas por papel nos processos (REI-707). */
    byRole: {
      type: 'object', additionalProperties: false,
      properties: Object.fromEntries(LAW_PROCESS_PERSON_ROLES.map((role) => [role, { type: 'integer', minimum: 0 }])),
    },
    generatedAt: { type: 'string', format: 'date-time' },
  },
};

const optionalString = (value, maxLength) => value === undefined || value === null || nonEmptyString(value, maxLength);
const listOf = (value, check) => value === undefined
  || (Array.isArray(value) && value.length <= LAW_PERSON_LIST_MAX && value.every(check));
const onlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Os 14 caracteres do CNPJ: desde 27/07/2026, os 12 primeiros podem ter letras; os dois verificadores são sempre números. */
const CNPJ_PATTERN = /^[0-9A-Z]{12}[0-9]{2}$/;

/** O CNPJ sem pontuação e com as letras em maiúsculas, como é gravado e comparado. */
export function lawCnpjText(text) {
  return String(text).toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** Dígitos verificadores do CNPJ, numérico ou alfanumérico: cada letra vale o seu código ASCII menos 48 (Receita Federal). */
export function isLawCnpj(value) {
  if (typeof value !== 'string' || !CNPJ_PATTERN.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const digit = (length) => {
    const weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2].slice(13 - length);
    const rest = weights.reduce((total, weight, index) => total + weight * (value.charCodeAt(index) - 48), 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return digit(12) === Number(value[12]) && digit(13) === Number(value[13]);
}

export function isLawPersonDocument(value) {
  if (!(isRecord(value) && onlyKeys(value, ['type', 'number', 'issuer', 'masked'])
    && LAW_PERSON_DOCUMENT_TYPES.includes(value.type)
    && nonEmptyString(value.number, 40)
    && optionalString(value.issuer, 60)
    && (value.masked === undefined || typeof value.masked === 'boolean'))) return false;
  // Mascarado: o número é a máscara que a ficha mostrou, e a API mantém o gravado.
  if (value.masked === true) return value.number.includes('*');
  return (value.type !== 'cpf' || /^[0-9]{11}$/.test(value.number))
    && (value.type !== 'cnpj' || CNPJ_PATTERN.test(value.number));
}

/** Origem do contato (REI-842); data de informação no formato AAAA-MM-DD, conferência como instante. */
export function isLawContactProvenance(value) {
  return isRecord(value) && onlyKeys(value, ['source', 'informedBy', 'informedAt', 'verifiedAt'])
    && LAW_CONTACT_SOURCES.includes(value.source)
    && optionalString(value.informedBy, 120)
    && (absent(value.informedAt) || isCalendarDate(value.informedAt))
    && (absent(value.verifiedAt) || isDateTime(value.verifiedAt));
}
const provenanceOk = (value) => absent(value.provenance) || isLawContactProvenance(value.provenance);

export function isLawPersonAddress(value) {
  return isRecord(value) && onlyKeys(value, ['street', 'number', 'complement', 'district', 'city', 'state', 'postalCode', 'provenance'])
    && provenanceOk(value)
    && nonEmptyString(value.street, 200)
    && optionalString(value.number, 20)
    && optionalString(value.complement, 120)
    && optionalString(value.district, 120)
    && nonEmptyString(value.city, 120)
    && LAW_BRAZIL_STATES.includes(value.state)
    && (value.postalCode === undefined || value.postalCode === null || (typeof value.postalCode === 'string' && /^[0-9]{8}$/.test(value.postalCode)));
}

const PHONE_NUMBER = /^\+?[0-9]{8,15}$/;

export function isLawPersonPhone(value) {
  if (!(isRecord(value) && onlyKeys(value, ['number', 'label', 'category', 'primary', 'provenance']) && provenanceOk(value)
    && typeof value.number === 'string' && PHONE_NUMBER.test(value.number)
    && optionalString(value.label, 40)
    && (absent(value.category) || LAW_PHONE_CATEGORIES.includes(value.category))
    && (value.primary === undefined || typeof value.primary === 'boolean'))) return false;
  // Número brasileiro: DDD válido e categoria coerente com o número.
  if (!value.number.startsWith('+')) {
    const category = lawPhoneCategoryOf(value.number);
    if (category === null) return false;
    if (!absent(value.category) && value.category !== category) return false;
  }
  return true;
}

export function isLawPersonWhatsapp(value) {
  return isRecord(value) && onlyKeys(value, ['number', 'label', 'primary', 'provenance']) && provenanceOk(value)
    && typeof value.number === 'string' && PHONE_NUMBER.test(value.number)
    && (value.number.startsWith('+') || lawPhoneCategoryOf(value.number) === 'mobile')
    && optionalString(value.label, 40)
    && (value.primary === undefined || typeof value.primary === 'boolean');
}

export function isLawPersonEmail(value) {
  return isRecord(value) && onlyKeys(value, ['address', 'provenance']) && provenanceOk(value)
    && typeof value.address === 'string' && value.address.length <= 254 && EMAIL.test(value.address);
}

export function isLawPersonCompanyLink(value) {
  return isRecord(value) && onlyKeys(value, ['companyId', 'role'])
    && nonEmptyString(value.companyId, 64)
    && optionalString(value.role, 80);
}

/** Data de nascimento válida e anterior a hoje (comparada ao dia de hoje em UTC): hoje e o futuro são recusados. */
export function isLawBirthDate(value, today = new Date().toISOString().slice(0, 10)) {
  return isCalendarDate(value) && value >= '1900-01-01' && value < today;
}

const absent = (value) => value === undefined || value === null;
const emptyList = (value) => value === undefined || (Array.isArray(value) && value.length === 0);

/** Com telefones, exatamente um é o principal; se nenhum for marcado, o primeiro vale como principal. */
function phonesPrimaryValid(phones) {
  return !Array.isArray(phones) || phones.filter((phone) => phone.primary === true).length <= 1;
}

function whatsappsPrimaryValid(channels) {
  return !Array.isArray(channels) || channels.filter((channel) => channel.primary === true).length <= 1;
}

/** A barra vertical separa os nomes na planilha, então não cabe em um deles. */
const isLawPersonLabel = (value) => nonEmptyString(value, LAW_PERSON_LABEL_MAX_LENGTH) && !value.includes('|');

function personDataValid(value) {
  return (absent(value.birthDate) || isLawBirthDate(value.birthDate))
    && optionalString(value.tradeName, 255)
    && optionalString(value.birthplace, 120)
    && listOf(value.documents, isLawPersonDocument)
    && listOf(value.addresses, isLawPersonAddress)
    && listOf(value.phones, isLawPersonPhone)
    && phonesPrimaryValid(value.phones)
    && listOf(value.whatsapps, isLawPersonWhatsapp)
    && whatsappsPrimaryValid(value.whatsapps)
    && (value.confirmDuplicateName === undefined || typeof value.confirmDuplicateName === 'boolean')
    && listOf(value.emails, isLawPersonEmail)
    && listOf(value.companies, isLawPersonCompanyLink)
    && listOf(value.professions, isLawPersonLabel)
    && listOf(value.tags, isLawPersonLabel)
    && (absent(value.parentId) || nonEmptyString(value.parentId, 64))
    && (value.confidentialityLevel === undefined || (Number.isInteger(value.confidentialityLevel)
      && value.confidentialityLevel >= 0 && value.confidentialityLevel <= 5));
}

/**
 * Campos que dependem da natureza: a jurídica não tem naturalidade nem vínculos com outras jurídicas; a física não tem
 * nome fantasia; cada uma só aceita os seus documentos.
 */
export function isLawPersonDataOfNature(value, nature) {
  if (!LAW_PERSON_NATURES.includes(nature)) return false;
  const documentsOk = value.documents === undefined
    || value.documents.every((document) => LAW_PERSON_DOCUMENT_TYPES_BY_NATURE[nature].includes(document.type));
  return documentsOk && (nature === 'legal'
    ? absent(value.birthplace) && emptyList(value.companies) && emptyList(value.professions)
    : absent(value.tradeName));
}

export function isLawPersonRegistration(value) {
  return isRecord(value)
    && onlyKeys(value, Object.keys(lawPersonRegistrationSchema.properties))
    && nonEmptyString(value.fullName, 255)
    && personDataValid(value)
    && isLawPersonDataOfNature(value, value.nature ?? 'natural');
}

/** Edição parcial: ao menos um campo; nome, se vier, não pode ser vazio. A natureza é conferida pela API. */
export function isLawPersonUpdate(value) {
  return isRecord(value)
    && Object.keys(value).length > 0
    && onlyKeys(value, Object.keys(lawPersonUpdateSchema.properties))
    && (value.fullName === undefined || nonEmptyString(value.fullName, 255))
    && personDataValid(value);
}

export function isLawPerson(value) {
  return isRecord(value)
    && onlyKeys(value, [...lawPersonSchema.required, 'confidentialityLevel', 'detained'])
    && (value.detained === undefined || typeof value.detained === 'boolean')
    && (value.confidentialityLevel === undefined || (Number.isInteger(value.confidentialityLevel)
      && value.confidentialityLevel >= 0 && value.confidentialityLevel <= 5))
    && ['organizationId', 'unitId', 'id'].every((key) => nonEmptyString(value[key], 64))
    && LAW_PERSON_NATURES.includes(value.nature)
    && nonEmptyString(value.fullName, 255)
    && (value.tradeName === null || nonEmptyString(value.tradeName, 255))
    && (value.birthDate === null || isCalendarDate(value.birthDate))
    && (value.birthplace === null || nonEmptyString(value.birthplace, 120))
    && (absent(value.parentId) || nonEmptyString(value.parentId, 64))
    && isDateTime(value.createdAt)
    && isDateTime(value.updatedAt);
}

/** Linha da lista de pessoas: a pessoa, mais o documento mascarado e a cidade (REI-771). */
export function isLawPeopleListPage(value) {
  return isRecord(value) && onlyKeys(value, ['people', 'nextCursor'])
    && Array.isArray(value.people) && value.people.every(isLawPersonListItem)
    && (value.nextCursor === null || nonEmptyString(value.nextCursor, LAW_PEOPLE_CURSOR_MAX_LENGTH));
}

/** Árvore de órgãos da ficha (REI-799): linhas planas em profundidade, cada uma ligada ao pai por `parentId`. */
export function isLawOrganNode(value) {
  return isRecord(value) && onlyKeys(value, lawOrganNodeSchema.required)
    && nonEmptyString(value.id, 64)
    && (value.parentId === null || nonEmptyString(value.parentId, 64))
    && Number.isInteger(value.level) && value.level >= 1 && value.level <= LAW_ORGAN_MAX_DEPTH
    && nonEmptyString(value.fullName, 255)
    && (value.tradeName === null || nonEmptyString(value.tradeName, 255))
    && Number.isInteger(value.subordinates) && value.subordinates >= 0
    && (value.processes === null || (Number.isInteger(value.processes) && value.processes >= 0));
}

export function isLawOrganStructure(value) {
  return isRecord(value) && onlyKeys(value, lawOrganStructureSchema.required)
    && nonEmptyString(value.currentId, 64) && nonEmptyString(value.rootId, 64)
    && typeof value.truncated === 'boolean'
    && Array.isArray(value.nodes) && value.nodes.every(isLawOrganNode);
}

export function isLawPersonListItem(value) {
  if (!isRecord(value) || !('document' in value) || !('city' in value)) return false;
  const { document, city, parentPath, professions, tags, ...person } = value;
  return isLawPerson(person)
    && [professions, tags].every((names) => names === undefined || (Array.isArray(names) && names.every(isLawPersonLabel)))
    && (city === null || nonEmptyString(city, 120))
    && (absent(parentPath) || nonEmptyString(parentPath, 400))
    && (document === null || (isRecord(document) && onlyKeys(document, ['type', 'masked'])
      && LAW_PERSON_DOCUMENT_TYPES.includes(document.type) && nonEmptyString(document.masked, 32)));
}

/**
 * Manifesto dos módulos do Fokus Law (REI-837). Um módulo se registra só aqui: o menu, a paleta, os cartões do
 * Início, a matriz de perfis, o mapa de rotas da API e os códigos de plano saem desta lista.
 *
 * - `planCodes`: códigos do catálogo do Cloud que liberam o módulo; `requires`: módulos que precisam vir junto.
 * - `apiPrefixes`: primeiro segmento das rotas da API do módulo; `apiNested`: rotas aninhadas de outro recurso
 *   (`/processes/:id/people` é de Pessoas). `segment: '*'` vale para qualquer subrecurso que nenhuma outra regra pegue.
 * - `addon`: adicional sem entrada própria no menu (Réus vive dentro de Pessoas).
 */
export const LAW_MODULE_MANIFEST = Object.freeze([
  Object.freeze({
    key: 'expedicoes', name: 'Gestão de Expedições', shortName: 'Expedições', mark: 'E', webBase: '/expedicoes', readPermission: 'work.read',
    planCodes: Object.freeze(['expedicoes', 'tarefas']), requires: Object.freeze(['processos']),
    apiPrefixes: Object.freeze(['work-items', 'ordering-weights', 'control-lists']), apiNested: Object.freeze([{ under: 'workspaces', segment: '*' }]),
    stage: 'available', audiences: Object.freeze(['judiciario', 'orgao_publico']),
    features: Object.freeze([
      Object.freeze({ key: 'expedicoes.tarefas', name: 'Tarefas, quadro e prazos' }),
      Object.freeze({ key: 'expedicoes.modelos', name: 'Atos e modelos de expedição' }),
      Object.freeze({ key: 'expedicoes.numeracao', name: 'Numeração de documentos por setor' }),
      Object.freeze({ key: 'expedicoes.listas_controle', name: 'Listas de controle com relação em PDF' }),
    ]),
  }),
  Object.freeze({
    key: 'processos', name: 'Gestão de Processos', shortName: 'Processos', mark: 'P', webBase: '/processos', readPermission: 'process.read',
    planCodes: Object.freeze(['processos']), requires: Object.freeze([]),
    apiPrefixes: Object.freeze(['processes', 'process-sectors', 'sector-move-acts', 'penal-provisions', 'penal-watch']), apiNested: Object.freeze([{ under: 'workspaces', segment: 'sectors' }]),
    stage: 'available', audiences: Object.freeze(['judiciario', 'orgao_publico']),
    features: Object.freeze([
      Object.freeze({ key: 'processos.acervo', name: 'Acervo, setores e ficha do processo' }),
      Object.freeze({ key: 'processos.datajud', name: 'Andamentos pelo DataJud' }),
      Object.freeze({ key: 'processos.parados', name: 'Alertas de processos parados' }),
      Object.freeze({ key: 'processos.prescricao', name: 'Controle de prescrição' }),
      Object.freeze({ key: 'processos.leis_penais', name: 'Acompanhamento das leis penais' }),
    ]),
  }),
  Object.freeze({
    key: 'pessoas', name: 'Gestão de Contatos', shortName: 'Pessoas', mark: 'C', webBase: '/pessoas', readPermission: 'person.read',
    planCodes: Object.freeze(['contatos']), requires: Object.freeze([]),
    apiPrefixes: Object.freeze(['people']), apiNested: Object.freeze([{ under: 'processes', segment: 'people' }]),
    stage: 'available', audiences: Object.freeze(['judiciario', 'orgao_publico']),
    features: Object.freeze([
      Object.freeze({ key: 'pessoas.cadastro', name: 'Cadastro de pessoas, telefones e endereços' }),
      Object.freeze({ key: 'pessoas.vinculos', name: 'Vínculo das pessoas com os processos' }),
    ]),
  }),
  Object.freeze({
    key: 'pessoas.reus', name: 'Réus', shortName: 'Réus', mark: 'R', webBase: '/pessoas', readPermission: 'person.read', addon: true,
    planCodes: Object.freeze(['pessoas.reus']), requires: Object.freeze(['pessoas']), apiPrefixes: Object.freeze([]), apiNested: Object.freeze([]),
    stage: 'available', audiences: Object.freeze(['judiciario']),
    features: Object.freeze([]),
  }),
]);

/**
 * Públicos do Fokus Law (plano de 29/12/2026). É o vocabulário único do catálogo, do cadastro e do site: o plano do
 * catálogo diz a qual público se destina, e cada módulo diz quais atende. `profile` é o nome da coluna do público na
 * comparação de planos do site; `segmentDefault` marca o público assumido quando o plano só informa o segmento.
 * O Law de advocacia ainda vive no portal do Cloud.
 */
export const LAW_AUDIENCES = Object.freeze([
  Object.freeze({ code: 'advocacia', label: 'Advocacia', segment: 'advocacia', profile: 'advocacia', segmentDefault: true }),
  Object.freeze({ code: 'judiciario', label: 'Judiciário', segment: 'setor_publico', profile: 'judicial', segmentDefault: false }),
  Object.freeze({ code: 'orgao_publico', label: 'Órgão público', segment: 'setor_publico', profile: 'orgao_publico', segmentDefault: true }),
]);

/**
 * Competências da unidade judiciária (Jorge, 29/12/2026). O módulo é um só; a gestão da unidade importa e remove complementos, e cada
 * um diz o que traz: recursos, listas de controle e prioridades. O nome das partes não é da competência, e sim da classe (`LAW_CLASS_ROLE_LABELS`). O que nenhuma competência cita é do modelo genérico e vale
 * para toda unidade. A competência não faz parte do plano nem muda o preço.
 *
 * - `stage`: só a `available` pode ser importada; as outras aparecem como "em preparação" até o conteúdo ficar pronto.
 * - `deadlineRule`: contagem dos prazos processuais. No Juizado Especial Criminal são dias corridos: o art. 12-A da Lei 9.099/1995
 *   está no capítulo dos juizados cíveis, e o art. 92 manda aplicar o Código de Processo Penal.
 * - `doubleTermForPublicEntity`: o ente público e o Ministério Público têm prazo em dobro (CPC, arts. 180 e 183).
 */
const competence = (code, label, deadlineRule, deadlineBasis, extra = {}) => Object.freeze({
  code, label, deadlineRule, deadlineBasis, stage: 'soon', doubleTermForPublicEntity: false,
  features: Object.freeze([]), controlLists: Object.freeze([]), legalPriorities: Object.freeze([]), ...extra,
});
export const LAW_COMPETENCES = Object.freeze([
  competence('criminal', 'Vara Criminal', 'CPP_798', 'CPP, art. 798', {
    stage: 'available', features: Object.freeze(['processos.prescricao', 'processos.leis_penais']),
    controlLists: Object.freeze(['custody', 'monitoring', 'protective', 'settlement', 'suspension', 'attendance', 'absent']),
    legalPriorities: Object.freeze(['detained_defendant', 'domestic_violence', 'detained_elsewhere']),
  }),
  competence('juri', 'Tribunal do Júri', 'CPP_798', 'CPP, art. 798', {
    stage: 'available', features: Object.freeze(['processos.prescricao', 'processos.leis_penais']),
    controlLists: Object.freeze(['custody', 'monitoring', 'attendance', 'absent', 'jury']),
    legalPriorities: Object.freeze(['detained_defendant', 'domestic_violence', 'detained_elsewhere']),
  }),
  // Sem o controle de prescrição, que é o da ação penal: a prescrição da pena já aplicada segue outra conta, que o sistema não faz.
  competence('execucao_penal', 'Execução Penal', 'CPP_798', 'CPP, art. 798, pelo art. 2º da Lei 7.210/1984', {
    stage: 'available', controlLists: Object.freeze(['monitoring', 'benefits', 'serving']),
    legalPriorities: Object.freeze(['detained_defendant', 'detained_elsewhere']),
  }),
  // Transação e suspensão condicional também existem fora do Juizado (Lei 9.099/1995, arts. 60, parágrafo único, e 89): a vara criminal recebe as duas listas.
  competence('juizado_criminal', 'Juizado Especial Criminal', 'CPP_798', 'CPP, art. 798, pelo art. 92 da Lei 9.099/1995', {
    stage: 'available', features: Object.freeze(['processos.prescricao', 'processos.leis_penais']),
    controlLists: Object.freeze(['settlement', 'suspension']),
  }),
  competence('juizado_civel', 'Juizado Especial Cível', 'CPC_219', 'Lei 9.099/1995, art. 12-A', { stage: 'available', controlLists: Object.freeze(['agreements']) }),
  competence('civel', 'Vara Cível', 'CPC_219', 'CPC, art. 219', { stage: 'available', doubleTermForPublicEntity: true, controlLists: Object.freeze(['stayed', 'unsecured']) }),
  competence('familia', 'Família e Sucessões', 'CPC_219', 'CPC, art. 219', {
    stage: 'available', doubleTermForPublicEntity: true, controlLists: Object.freeze(['stayed', 'unsecured', 'alimony_arrest', 'guardianship', 'estate']),
  }),
  competence('fazenda_publica', 'Fazenda Pública', 'CPC_219', 'CPC, arts. 183 e 219', {
    stage: 'available', doubleTermForPublicEntity: true, controlLists: Object.freeze(['stayed', 'tax_stayed', 'payment_orders']),
  }),
  competence('juizado_fazenda', 'Juizado Especial da Fazenda Pública', 'CPC_219', 'Lei 12.153/2009, arts. 7º e 27, e Lei 9.099/1995, art. 12-A', {
    stage: 'available', controlLists: Object.freeze(['agreements', 'payment_orders']),
  }),
  competence('infancia', 'Infância e Juventude', 'CPP_798', 'ECA, art. 152, § 2º', {
    stage: 'available', controlLists: Object.freeze(['sheltered', 'provisional_internment', 'youth_measures', 'adoption_stage']),
  }),
]);

/**
 * Um item (recurso, lista ou prioridade) está à disposição da unidade? Está quando nenhuma competência o cita, por ser do
 * modelo genérico, ou quando ao menos uma das que a unidade usa o traz.
 */
export function lawCompetenceOffers(kind, item, active, competences = LAW_COMPETENCES) {
  const owners = competences.filter((entry) => entry[kind].includes(item));
  return owners.length === 0 || owners.some((entry) => active.includes(entry.code));
}

/**
 * Competência sugerida pela classe do processo, na tabela unificada do CNJ. Vale o código mais próximo da classe, subindo pelas classes
 * superiores, e cada um traz as competências em ordem de preferência. Códigos conferidos em 29/12/2026 nas tabelas publicadas pelo TJDFT e
 * pelo TJMG. É sugestão: a unidade pode corrigir no processo.
 */
export const LAW_CLASS_COMPETENCES = Object.freeze({
  268: Object.freeze(['criminal', 'juri']), // Processo criminal
  282: Object.freeze(['juri', 'criminal']), // Ação penal de competência do Júri
  385: Object.freeze(['execucao_penal', 'criminal']), // Execução criminal
  12727: Object.freeze(['execucao_penal', 'criminal']), // Execução de pena de multa
  278: Object.freeze(['juizado_criminal', 'criminal']), // Termo circunstanciado
  10944: Object.freeze(['juizado_criminal', 'criminal']), // Ação penal, procedimento sumaríssimo
  547: Object.freeze(['infancia']), // Juizados da Infância e da Juventude
  2: Object.freeze(['civel', 'juizado_civel']), // Processo cível e do trabalho; o cumprimento de sentença do Juizado não tem classe própria
  436: Object.freeze(['juizado_civel']), // Procedimento do Juizado Especial Cível
  14695: Object.freeze(['juizado_fazenda']), // Procedimento do Juizado Especial da Fazenda Pública
  1116: Object.freeze(['fazenda_publica', 'civel']), // Execução fiscal
  1118: Object.freeze(['fazenda_publica', 'civel']), // Embargos à execução fiscal
  12078: Object.freeze(['fazenda_publica', 'juizado_fazenda', 'civel']), // Cumprimento de sentença contra a Fazenda Pública
  12079: Object.freeze(['fazenda_publica', 'juizado_fazenda', 'civel']), // Execução de título extrajudicial contra a Fazenda Pública
  58: Object.freeze(['familia', 'civel']), // Interdição
  61: Object.freeze(['familia', 'civel']), // Tutela e curatela, nomeação
  1122: Object.freeze(['familia', 'civel']), // Tutela e curatela, remoção e dispensa
  60: Object.freeze(['familia', 'civel']), // Separação consensual
  141: Object.freeze(['familia', 'civel']), // Separação litigiosa
  87: Object.freeze(['familia', 'civel']), // Conversão de separação em divórcio
  98: Object.freeze(['familia', 'civel']), // Divórcio consensual
  99: Object.freeze(['familia', 'civel']), // Divórcio litigioso
  69: Object.freeze(['familia', 'civel']), // Alimentos, Lei 5.478/1968
  1112: Object.freeze(['familia', 'civel']), // Execução de alimentos
  123: Object.freeze(['familia', 'civel']), // Averiguação de paternidade
  39: Object.freeze(['familia', 'civel']), // Inventário
  30: Object.freeze(['familia', 'civel']), // Arrolamento comum
  31: Object.freeze(['familia', 'civel']), // Arrolamento sumário
  51: Object.freeze(['familia', 'civel']), // Abertura, registro e cumprimento de testamento
  120: Object.freeze(['fazenda_publica', 'civel']), // Mandado de segurança cível
  119: Object.freeze(['fazenda_publica', 'civel']), // Mandado de segurança coletivo
});

/**
 * `chain` é a classe seguida das superiores. Com uma só competência em uso, é ela, qualquer que seja a classe. Com mais de uma, a
 * preferida da classe entre as que a unidade usa; nula quando a classe não diz. A classe cível comum serve a várias varas: numa unidade de
 * Família e Infância, o procedimento comum é da Família, por ser a única cível em uso.
 */
export function lawCompetenceForClass(chain, active) {
  if (active.length <= 1) return active[0] ?? null;
  const code = chain.find((entry) => entry in LAW_CLASS_COMPETENCES);
  const preferred = code === undefined ? undefined : LAW_CLASS_COMPETENCES[code].find((entry) => active.includes(entry));
  const civil = code === 2 ? active.filter((entry) => CIVIL_COMPETENCES.includes(entry)) : [];
  return preferred ?? (civil.length === 1 ? civil[0] : null);
}

/** O mesmo que `lawCompetenceOffers`, para um processo: vale a competência dele; sem ela, as da unidade. */
export function lawProcessOffers(kind, item, competence, active) {
  return lawCompetenceOffers(kind, item, competence ? active.filter((entry) => entry === competence) : active);
}

/**
 * Regra de contagem do processo. Sem competência definida, vale a regra comum às competências da unidade; se elas divergem, a de
 * dias corridos, que vence antes.
 */
export function lawCompetenceDeadlineRule(competence, active) {
  const rules = new Set(LAW_COMPETENCES.filter((entry) => (competence ? entry.code === competence : active.includes(entry.code))).map((entry) => entry.deadlineRule));
  return rules.size === 1 ? [...rules][0] : 'CPP_798';
}

/** Modelos sugeridos por competência, em arquivo próprio: `template-suggestions.js`. */
export { LAW_TEMPLATE_STAGES, LAW_TEMPLATE_SUGGESTIONS, lawTemplateSuggestions } from './template-suggestions.js';
const plainName = (name) => name.trim().toLocaleLowerCase('pt-BR');
/** A unidade já tem este modelo, com o nome da sugestão ou com outro conhecido? */
export const lawSuggestionCovered = (suggestion, names) => {
  const known = new Set([suggestion.name, ...suggestion.covers].map(plainName));
  return names.some((name) => known.has(plainName(name)));
};

export const LAW_UNIT_COMPETENCE_STATUSES = Object.freeze(['active', 'removed', 'never']);
/**
 * Como a prescrição está na unidade: `offered`, uma competência em uso a traz; `kept`, a competência saiu, mas há imputação registrada, que
 * continua acompanhada; `none`, a unidade não a usa.
 */
export const LAW_COMPETENCE_USES = Object.freeze(['offered', 'kept', 'none']);
export const lawUnitCompetencesSchema = {
  type: 'object', additionalProperties: false, required: ['competences', 'canManage', 'prescription'],
  properties: { canManage: { type: 'boolean' }, prescription: { type: 'string', enum: LAW_COMPETENCE_USES }, competences: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['code', 'label', 'stage', 'status', 'since'],
    properties: {
      code: { type: 'string', enum: LAW_COMPETENCES.map((entry) => entry.code) }, label: { type: 'string' },
      stage: { type: 'string', enum: ['available', 'beta', 'soon'] }, status: { type: 'string', enum: LAW_UNIT_COMPETENCE_STATUSES },
      since: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    },
  } } },
};

/** O que a importação ou a remoção alcança, mostrado antes da confirmação. A contagem só vai a quem lê todos os graus de sigilo. */
export const lawCompetenceImpactSchema = {
  type: 'object', additionalProperties: false, required: ['code', 'action', 'prescription', 'chargedProcesses', 'lists', 'offeredLists', 'suggestedTemplates'],
  properties: {
    code: { type: 'string', enum: LAW_COMPETENCES.map((entry) => entry.code) }, action: { type: 'string', enum: ['import', 'remove'] },
    prescription: { type: 'string', enum: LAW_COMPETENCE_USES }, chargedProcesses: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
    lists: { type: 'array', items: { type: 'string' } }, offeredLists: { type: 'array', items: { type: 'string' } }, suggestedTemplates: { type: 'array', items: { type: 'string' } },
  },
};

/** Módulos que o catálogo já conhece e o Law ainda não entrega. Aparecem como "em breve" e não podem ser publicados em plano. */
export const LAW_PLANNED_MODULES = Object.freeze([
  Object.freeze({ key: 'audiencias', name: 'Gestão de Audiências', planCodes: Object.freeze(['audiencias', 'audiencias_externo']),
    stage: 'soon', audiences: Object.freeze(['judiciario', 'orgao_publico']) }),
]);

/** O que um código do catálogo do Cloud significa para o Law: módulo entregue, módulo previsto ou código desconhecido. */
export function lawCatalogCode(code, manifest = LAW_MODULE_MANIFEST, planned = LAW_PLANNED_MODULES) {
  const entry = manifest.find((item) => item.planCodes.includes(code));
  if (entry) return { status: entry.stage ?? 'available', key: entry.key, name: entry.name };
  const later = planned.find((item) => item.planCodes.includes(code));
  return later ? { status: later.stage, key: later.key, name: later.name } : { status: 'unknown', key: null, name: null };
}

/** Núcleo da unidade (Gestão do Sistema): sempre contratado, sem código de plano. */
export const LAW_CORE_MODULE = Object.freeze({
  key: 'sistema', name: 'Gestão do Sistema', shortName: 'Sistema', mark: 'S', webBase: '/sistema', readPermission: 'profiles.read',
});

/** Primeiro segmento das rotas da API do núcleo (sessão, saúde, integração interna, unidade, perfis, agenda, Início e espaços). */
export const LAW_CORE_API_PREFIXES = Object.freeze([
  'agenda', 'auth', 'authorization', 'cnj-tables', 'health', 'home', 'internal', 'me', 'notices', 'suggestions', 'unit', 'webhooks', 'workspaces',
]);
/** Subrecursos do espaço que são da unidade (membros do espaço seguem a unidade, não um módulo). */
export const LAW_CORE_API_NESTED = Object.freeze([{ under: 'workspaces', segment: 'members' }]);

/**
 * Módulo dono de uma rota da API, pelo caminho, ou `null` para o núcleo. Ordem: subrecurso exato de um módulo, subrecurso
 * do núcleo, subrecurso curinga, prefixo do módulo.
 */
export function lawModuleForApiPath(pathname, manifest = LAW_MODULE_MANIFEST) {
  const [first, second, third] = String(pathname).split('?')[0].split('/').filter(Boolean);
  if (first && second && third) {
    const exact = manifest.find((entry) => entry.apiNested.some((rule) => rule.under === first && rule.segment === third));
    if (exact) return exact.key;
    if (LAW_CORE_API_NESTED.some((rule) => rule.under === first && rule.segment === third)) return null;
    const wildcard = manifest.find((entry) => entry.apiNested.some((rule) => rule.under === first && rule.segment === '*'));
    if (wildcard) return wildcard.key;
  }
  return manifest.find((entry) => entry.apiPrefixes.includes(first))?.key ?? null;
}

/**
 * Se a assinatura libera o módulo e os que ele exige. Sem dados do Cloud, fora da situação normal ou sem módulo
 * listado, nada é bloqueado: a habilitação do Law continua decidindo. O motivo diz qual módulo falta e por quê.
 */
export function lawModulePlanDecision(plan, key, manifest = LAW_MODULE_MANIFEST) {
  if (!plan || !['active', 'grace'].includes(plan.status) || plan.modules.length === 0) return { allowed: true };
  const byKey = new Map(manifest.map((entry) => [entry.key, entry]));
  const entry = byKey.get(key);
  if (!entry) return { allowed: true };
  for (const needed of [...entry.requires, key]) {
    const codes = byKey.get(needed)?.planCodes ?? [];
    const owned = plan.modules.filter((module) => codes.includes(module.code));
    if (owned.some((module) => module.status === 'active')) continue;
    return { allowed: false, module: needed, reason: owned.length > 0 ? 'inactive' : 'not_in_plan', status: owned[0]?.status ?? null };
  }
  return { allowed: true };
}

/** Catálogo das permissões do Law: rótulo e grupo na matriz de perfis. Sem grupo, a permissão vem do perfil base e não se edita. */
export const LAW_PERMISSION_CATALOG = Object.freeze([
  { id: 'work.read', label: 'Consultar tarefas e expedições', group: 'work' },
  { id: 'work.create', label: 'Criar tarefas e expedições', group: 'work' },
  { id: 'work.update', label: 'Atualizar tarefas e etapas', group: 'work' },
  { id: 'work.assign', label: 'Atribuir responsáveis', group: 'work' },
  { id: 'work.confirm_assignment', label: 'Confirmar atribuições', group: 'work' },
  { id: 'work.catalog.manage', label: 'Gerenciar tipos e fluxos', group: 'work' },
  { id: 'work.control_report.approve', label: 'Conferir e aprovar a relação das listas de controle', group: 'work' },
  { id: 'process.read', label: 'Consultar processos', group: 'work' },
  { id: 'process.create', label: 'Criar processos', group: 'work' },
  { id: 'process.catalog.manage', label: 'Gerenciar setores dos processos', group: 'work' },
  { id: 'process.alerts.manage', label: 'Definir os prazos dos alertas de processos', group: 'work' },
  { id: 'process.prescription.review', label: 'Conferir a conta de prescrição', group: 'work' },
  { id: 'person.delete', label: 'Excluir contatos sem vínculo com processo', group: 'work' },
  { id: 'person.document.reveal', label: 'Revelar o documento inteiro de contatos', group: 'work' },
  { id: 'person.merge', label: 'Unificar contatos duplicados', group: 'work' },
  { id: 'person.read', label: 'Consultar contatos', group: null },
  { id: 'person.manage', label: 'Cadastrar e editar contatos', group: null },
  { id: 'process.inclusions.manage', label: 'Conceder acesso a itens sigilosos', group: 'governance' },
  { id: 'profiles.read', label: 'Consultar perfis da unidade', group: 'governance' },
  { id: 'profiles.manage', label: 'Gerenciar perfis e permissões', group: 'governance' },
  { id: 'unit.policies.manage', label: 'Gerenciar políticas da unidade', group: 'governance' },
  { id: 'unit.competences.manage', label: 'Importar e remover competências da unidade', group: 'governance' },
  { id: 'subscription.read', label: 'Consultar a assinatura da unidade', group: 'governance' },
  { id: 'members.invite', label: 'Convidar e cadastrar pessoas', group: 'governance' },
  { id: 'substitutes.manage', label: 'Gerenciar substituições', group: 'governance' },
  { id: 'audit.read', label: 'Consultar a auditoria', group: 'governance' },
  { id: 'agenda.manage', label: 'Gerenciar feriados e dias sem expediente', group: 'agenda' },
  { id: 'absences.manage', label: 'Gerenciar afastamentos de servidores', group: 'agenda' },
].map((entry) => Object.freeze(entry)));
export const LAW_PERMISSION_IDS = Object.freeze(LAW_PERMISSION_CATALOG.map((entry) => entry.id));
/** Grupos da matriz de perfis, na ordem em que aparecem. */
export const LAW_PERMISSION_GROUPS = Object.freeze([
  Object.freeze({ id: 'work', title: 'Expedições, processos e tarefas' }),
  Object.freeze({ id: 'governance', title: 'Acesso e governança' }),
  Object.freeze({ id: 'agenda', title: 'Agenda da unidade' }),
]);

/**
 * Papéis do Law e correspondência com o Cloud (REI-838). O Cloud decide quem tem acesso e com qual papel; o Law aplica.
 * `cloudRoles`: perfis do Cloud projetados para o papel. A Magistrada (`judge`) é exclusiva do Law (decisão de 16/12/2026,
 * REI-838): atribuída pelo administrador da unidade nos perfis do Law, não vem da projeção. `viewer` do Cloud não recebe
 * acesso ao Law (decisão de 06/12/2026).
 * `defaultPermissions`: as permissões do perfil padrão de cada papel.
 */
export const LAW_ROLE_CATALOG = Object.freeze([
  Object.freeze({ code: 'administrator', label: 'Administrador', cloudRoles: Object.freeze(['unit_admin']),
    defaultPermissions: Object.freeze(['work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment', 'work.catalog.manage',
      'process.read', 'process.create', 'person.read', 'person.manage', 'profiles.read', 'profiles.manage', 'unit.policies.manage',
      'substitutes.manage', 'audit.read', 'agenda.manage', 'subscription.read', 'members.invite', 'process.catalog.manage', 'unit.competences.manage']) }),
  Object.freeze({ code: 'judge', label: 'Magistrada', cloudRoles: Object.freeze([]), lawOnly: true,
    defaultPermissions: Object.freeze(['work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment', 'work.catalog.manage',
      'process.read', 'process.create', 'person.read', 'person.manage', 'process.inclusions.manage', 'profiles.read', 'substitutes.manage',
      'audit.read', 'agenda.manage', 'absences.manage', 'process.catalog.manage', 'person.delete', 'person.document.reveal', 'person.merge',
      'work.control_report.approve', 'process.alerts.manage', 'process.prescription.review', 'unit.competences.manage']) }),
  Object.freeze({ code: 'lead', label: 'Chefia', cloudRoles: Object.freeze(['chief_clerk']),
    defaultPermissions: Object.freeze(['work.read', 'work.create', 'work.update', 'work.assign', 'work.confirm_assignment', 'work.catalog.manage',
      'process.read', 'process.create', 'person.read', 'person.manage', 'process.inclusions.manage', 'profiles.read', 'substitutes.manage',
      'audit.read', 'agenda.manage', 'absences.manage', 'members.invite', 'process.catalog.manage', 'person.delete', 'person.document.reveal',
      'person.merge', 'work.control_report.approve', 'process.alerts.manage', 'unit.competences.manage']) }),
  Object.freeze({ code: 'server', label: 'Servidor', cloudRoles: Object.freeze(['operator']),
    defaultPermissions: Object.freeze(['work.read', 'work.create', 'work.update', 'process.read', 'process.create', 'person.read', 'person.manage']) }),
]);
export const LAW_ROLE_CODES = Object.freeze(LAW_ROLE_CATALOG.map((role) => role.code));
/** Perfis do Cloud sem acesso ao Law: a projeção os manda como suspensos. */
export const LAW_CLOUD_ROLES_WITHOUT_ACCESS = Object.freeze(['viewer']);
/** Perfil do Cloud → papel do Law, derivado do catálogo (igual ao ROLE_MAP de LawUnitProjection.php, conferido em teste). */
export const LAW_CLOUD_ROLE_MAP = Object.freeze(Object.fromEntries(LAW_ROLE_CATALOG.flatMap((role) => role.cloudRoles.map((cloud) => [cloud, role.code]))));
/** Papéis do Law que a projeção do Cloud pode conceder. */
export const LAW_PROJECTED_ROLES = Object.freeze(LAW_ROLE_CATALOG.filter((role) => role.cloudRoles.length > 0).map((role) => role.code));

/**
 * Capacidades do portal do Cloud (`law.*`) e a permissão do Law correspondente. `null`: a capacidade é só do portal do
 * Cloud (dados da empresa, audiências do legado, notificações) e não vira permissão no Law.
 */
export const LAW_CLOUD_CAPABILITY_MAP = Object.freeze({
  'law.company.view': null, 'law.company.update': null, 'law.units.view': null, 'law.units.manage': null,
  'law.notifications.view': null, 'law.notifications.update': null,
  'law.subscription.view': 'subscription.read', 'law.subscription.manage': null,
  'law.contacts.view': 'person.read', 'law.contacts.create': 'person.manage', 'law.contacts.update': 'person.manage',
  'law.contacts.delete': 'person.delete', 'law.contacts.sensitive.view': 'person.document.reveal', 'law.contacts.merge': 'person.merge',
  'law.contacts.shared.view': null, 'law.contacts.share.manage': null,
  'law.cases.view': 'process.read', 'law.cases.create': 'process.create', 'law.cases.update': null, 'law.cases.archive': null,
  'law.cases.reopen': null, 'law.cases.configure': 'process.catalog.manage', 'law.cases.access.manage': 'process.inclusions.manage',
  'law.hearings.view': null, 'law.hearings.create': null, 'law.hearings.update': null, 'law.hearings.delete': null,
  'law.hearings.status.update': null, 'law.hearings.external_access.manage': null,
  'law.users.view': 'profiles.read', 'law.users.manage': 'members.invite', 'law.roles.view': 'profiles.read', 'law.roles.manage': 'profiles.manage',
});

/**
 * Travas de alto impacto como metadado da permissão (REI-838), aplicadas na resolução da autorização, na gravação de
 * perfis, nos ajustes por setor e na matriz de perfis:
 * - `roles` + `match`: só vale para quem tem um desses papéis (`primary`: o papel de leitura; `any`: qualquer perfil).
 * - `requires`: só vale junto com esta outra permissão.
 * - `nonDelegable`: não se concede por ajuste individual nem por setor fora dos papéis da trava.
 * - `alwaysFor`: papéis que sempre a têm (o administrador sempre gerencia perfis).
 */
export const LAW_PERMISSION_LOCKS = Object.freeze({
  'process.inclusions.manage': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'primary', nonDelegable: true }),
  'absences.manage': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'primary', nonDelegable: true }),
  'person.delete': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'primary', requires: 'process.read', nonDelegable: true }),
  // Unificar repõe vínculos com processos de qualquer grau: fica com quem lê todos os graus, como a exclusão (REI-842).
  'person.merge': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'primary', requires: 'process.read', nonDelegable: true }),
  // A relação traz processos de qualquer grau: fica com quem lê todos os graus.
  'process.alerts.manage': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'any', nonDelegable: true }),
  'work.control_report.approve': Object.freeze({ roles: Object.freeze(['judge', 'lead']), match: 'primary', requires: 'person.read', nonDelegable: true }),
  'members.invite': Object.freeze({ roles: Object.freeze(['administrator', 'lead']), match: 'any', nonDelegable: true }),
  'profiles.manage': Object.freeze({ roles: Object.freeze(['administrator']), match: 'any', nonDelegable: true, alwaysFor: Object.freeze(['administrator']) }),
  'unit.policies.manage': Object.freeze({ roles: Object.freeze(['administrator']), match: 'any', nonDelegable: true }),
  'unit.competences.manage': Object.freeze({ roles: Object.freeze(['administrator', 'judge', 'lead']), match: 'any', nonDelegable: true }),
  'subscription.read': Object.freeze({ roles: Object.freeze(['administrator']), match: 'any', nonDelegable: true }),
});

/** Se a trava deixa a permissão valer para estes papéis (`primary`, o papel de leitura; `roles`, todos os da pessoa). */
export function lawPermissionLockAllows(permission, primary, roles, permissions = []) {
  const lock = LAW_PERMISSION_LOCKS[permission];
  if (!lock) return true;
  const roleOk = lock.match === 'primary' ? lock.roles.includes(primary) : roles.some((role) => lock.roles.includes(role));
  return roleOk && (!lock.requires || permissions.includes(lock.requires));
}

/** Se um perfil com este papel base pode trazer a permissão (gravação de perfis e matriz da tela). */
export function lawProfileMayHold(baseRole, permission) {
  const lock = LAW_PERMISSION_LOCKS[permission];
  return !lock || lock.roles.includes(baseRole);
}

/**
 * Central de avisos (REI-840). Avisos do sistema vêm de eventos de domínio (`emit` na API); `tasks` reúne os avisos de
 * tarefas, que já existiam e são calculados a partir do trabalho. O sino do shell lê os dois.
 */
export const LAW_SYSTEM_NOTICE_TYPES = Object.freeze(['invite', 'permission_changed', 'deadline_adjusted', 'calendar_changed', 'consultation_failed', 'control_report', 'access_lifecycle', 'test', 'prescription', 'idle_process', 'custody_signal', 'message_credits', 'suggestion', 'beta_reminder']);
export const LAW_NOTICE_PREFERENCE_TYPES = Object.freeze([...LAW_SYSTEM_NOTICE_TYPES, 'tasks']);
export const LAW_PLATFORM_NOTICE_KINDS = Object.freeze(['manutencao', 'instabilidade', 'comunicado']);
export const LAW_NOTICE_CHANNELS = Object.freeze(['email', 'telegram', 'whatsapp']);
export const LAW_NOTICE_FREQUENCIES = Object.freeze(['immediate', 'digest', 'off']);
export const LAW_NOTICE_TYPE_LABELS = Object.freeze({
  invite: 'Convites para a unidade', permission_changed: 'Mudanças nos seus perfis e permissões', deadline_adjusted: 'Prazos ajustados pelo calendário',
  calendar_changed: 'Mudanças na agenda da unidade', consultation_failed: 'Falhas de consulta ao tribunal', control_report: 'Relações à espera de conferência', prescription: 'Risco de prescrição e mudanças na lei penal', idle_process: 'Processos parados', custody_signal: 'Prisão ou soltura sem registro', message_credits: 'Saldo de créditos do WhatsApp',
  access_lifecycle: 'Validade do acesso e sessões', test: 'Aviso de teste', tasks: 'Avisos de tarefas',
  suggestion: 'Andamento das suas sugestões', beta_reminder: 'Lembretes do período beta',
});
/** Padrão sem preferência gravada: e-mail e WhatsApp em resumo (cada mensagem do WhatsApp gasta um crédito), Telegram na hora. Tarefas só vão no envio diário (sem `immediate`). */
export function lawDefaultNoticeFrequency(type, channel) {
  if (type === 'tasks') return 'digest';
  return channel === 'telegram' ? 'immediate' : 'digest';
}
export function lawNoticeFrequencyAllowed(type, frequency) {
  return LAW_NOTICE_FREQUENCIES.includes(frequency) && !(type === 'tasks' && frequency === 'immediate');
}

/** Validade do código que confirma o e-mail dos avisos (Jorge, 30/12/2026). */
export const LAW_NOTICE_CONTACT_CODE_MINUTES = 15;
export const lawNoticeContactInputSchema = { type: 'object', additionalProperties: false, required: ['address'], properties: { address: { type: 'string', maxLength: 254, pattern: '^[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9-]{1,63}\\.)+[A-Za-z]{2,24}$' } } };
export const lawNoticeContactCodeSchema = { type: 'object', additionalProperties: false, required: ['code'], properties: { code: { type: 'string', pattern: '^\\d{6}$' } } };
export const lawNoticeContactSchema = {
  type: 'object', additionalProperties: false, required: ['available', 'email', 'source', 'account', 'pending'],
  properties: {
    available: { type: 'boolean' }, email: { type: ['string', 'null'] },
    source: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['account', 'typed'] }] }, account: { type: ['string', 'null'] },
    pending: { type: ['object', 'null'], additionalProperties: false, required: ['address', 'expiresAt', 'resendAt'], properties: {
      address: { type: 'string' }, expiresAt: { type: 'string', format: 'date-time' }, resendAt: { type: 'string', format: 'date-time' } } },
  },
};

/** Avisos pelo WhatsApp (Jorge, 01/01/2027): o número da pessoa, mascarado, e a situação do canal na unidade. */
export const LAW_WHATSAPP_LINK_MINUTES = 15;
export const LAW_WHATSAPP_DAILY_LIMIT_MAX = 20;
export const LAW_WHATSAPP_AUDIENCES = Object.freeze(['all', 'chosen']);
/** Sem `audience` nem `members`, quem recebe continua como está. */
export const lawWhatsAppSettingsInputSchema = { type: 'object', additionalProperties: false, required: ['enabled', 'dailyLimit'], properties: {
  enabled: { type: 'boolean' }, dailyLimit: { type: 'integer', minimum: 1, maximum: LAW_WHATSAPP_DAILY_LIMIT_MAX },
  audience: { type: 'string', enum: LAW_WHATSAPP_AUDIENCES }, members: { type: 'array', maxItems: 500, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 255 } } } };
/** As pessoas da unidade, para quem escolhe. Diz se há número conectado, nunca qual. */
export const lawWhatsAppMembersSchema = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['subject', 'name', 'connected', 'chosen'], properties: {
  subject: { type: 'string' }, name: { type: ['string', 'null'] }, connected: { type: 'boolean' }, chosen: { type: 'boolean' } } } };
export const lawWhatsAppSchema = {
  type: 'object', additionalProperties: false, required: ['available', 'connected', 'pending', 'link', 'allowed', 'unit'],
  properties: {
    available: { type: 'boolean' }, connected: { type: ['string', 'null'] }, pending: { type: ['string', 'null'] }, link: { type: ['string', 'null'] }, allowed: { type: 'boolean' },
    unit: { type: 'object', additionalProperties: false, required: ['enabled', 'dailyLimit', 'audience', 'balance', 'ready', 'canManage'], properties: {
      enabled: { type: 'boolean' }, dailyLimit: { type: 'integer' }, audience: { type: 'string', enum: LAW_WHATSAPP_AUDIENCES }, balance: { type: 'integer', minimum: 0 }, ready: { type: 'boolean' }, canManage: { type: 'boolean' } } },
  },
};

/** Saldo e extrato dos créditos pré-pagos do WhatsApp na unidade (Jorge, 01/01/2027). Um crédito vale uma mensagem. */
export const lawMessageCreditsSchema = {
  type: 'object', additionalProperties: false, required: ['sending', 'balance', 'granted', 'nextExpiry', 'usedLast30Days', 'entries'],
  properties: {
    sending: { type: 'boolean' }, balance: { type: 'integer', minimum: 0 }, granted: { type: 'integer', minimum: 0 }, usedLast30Days: { type: 'integer', minimum: 0 },
    nextExpiry: { type: ['object', 'null'], additionalProperties: false, required: ['day', 'amount'], properties: { day: { type: 'string', format: 'date' }, amount: { type: 'integer', minimum: 1 } } },
    entries: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['day', 'kind', 'amount'], properties: {
      day: { type: 'string', format: 'date' }, kind: { type: 'string', enum: ['courtesy', 'top_up', 'monthly', 'use', 'expired', 'refund'] }, amount: { type: 'integer', minimum: 1 } } } },
  },
};

/** Compra de créditos do WhatsApp pelo administrador da unidade (Jorge, 02/01/2027). Preços, pagamentos e regras são do Fokus Cloud. */
export const LAW_MESSAGE_CREDIT_ORDER_STATUSES = Object.freeze(['aguardando_pagamento', 'pago', 'devolvendo', 'devolvido', 'estornado']);
const creditAmount = { type: 'object', additionalProperties: false, required: ['credits', 'amount'], properties: { credits: { type: 'integer', minimum: 1 }, amount: { type: 'number', minimum: 0 } } };
export const lawMessageCreditSalesSchema = {
  type: 'object', additionalProperties: false, required: ['open', 'refundDays', 'topUpMonths', 'monthlyMonths', 'sizes', 'monthlyRefusal', 'pack', 'orders'],
  properties: {
    open: { type: 'boolean' }, refundDays: { type: 'integer' }, topUpMonths: { type: 'integer' }, monthlyMonths: { type: 'integer' }, sizes: { type: 'array', items: creditAmount },
    monthlyRefusal: { type: ['string', 'null'] }, pack: { ...creditAmount, type: ['object', 'null'] },
    orders: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'kind', 'credits', 'amount', 'status', 'createdAt', 'paidAt', 'expiresAt', 'checkoutUrl', 'refundable', 'refundAmount'], properties: {
      id: { type: 'string' }, kind: { type: 'string', enum: ['top_up', 'monthly'] }, credits: { type: 'integer' }, amount: { type: 'number' }, status: { type: 'string', enum: LAW_MESSAGE_CREDIT_ORDER_STATUSES },
      createdAt: { type: 'string' }, paidAt: { type: ['string', 'null'] }, expiresAt: { type: ['string', 'null'] }, checkoutUrl: { type: ['string', 'null'] }, refundable: { type: 'boolean' }, refundAmount: { type: ['number', 'null'] } } } },
  },
};
export const lawMessageCreditOrderInputSchema = { type: 'object', additionalProperties: false, required: ['credits', 'requestId'], properties: { credits: { type: 'integer', minimum: 1, maximum: 100000 }, requestId: { type: 'string', format: 'uuid' } } };
export const lawMessageCreditPackInputSchema = { type: 'object', additionalProperties: false, required: ['credits'], properties: { credits: { anyOf: [{ type: 'integer', minimum: 1, maximum: 100000 }, { type: 'null' }] } } };
export const lawMessageCreditPackResultSchema = { type: 'object', additionalProperties: false, required: ['confirmed', 'sales'], properties: { confirmed: { type: 'boolean' }, sales: lawMessageCreditSalesSchema } };
export const lawMessageCreditRefundSchema = { type: 'object', additionalProperties: false, required: ['result', 'amount', 'credits', 'sales'], properties: {
  result: { type: 'string', enum: ['refunded', 'in_progress', 'nothing_left'] }, amount: { type: ['number', 'null'] }, credits: { type: ['integer', 'null'] }, sales: lawMessageCreditSalesSchema } };

/**
 * Sugestões, problemas e pedidos enviados pelo Law e respondidos no backoffice do Fokus Cloud (Jorge, 29/12/2026). Os códigos são os do
 * Cloud (LawSuggestions.php). O que o autor escreveu só ele e a equipe leem; os demais veem o texto público.
 */
export const LAW_SUGGESTION_KINDS = Object.freeze(['problema', 'melhoria', 'funcionalidade']);
export const LAW_SUGGESTION_KIND_LABELS = Object.freeze({ problema: 'Problema', melhoria: 'Melhoria', funcionalidade: 'Nova funcionalidade' });
export const LAW_SUGGESTION_MODULE_LABELS = Object.freeze({
  inicio: 'Início', expedicoes: 'Expedições', processos: 'Processos', pessoas: 'Pessoas', sistema: 'Gestão do Sistema', geral: 'O sistema todo', novo: 'Um módulo novo',
});
export const LAW_SUGGESTION_MODULES = Object.freeze(Object.keys(LAW_SUGGESTION_MODULE_LABELS));
export const LAW_SUGGESTION_STATUSES = Object.freeze(['recebida', 'em_analise', 'planejada', 'em_desenvolvimento', 'concluida', 'rejeitada', 'repetida']);
/** O nome da situação. Concluída é "Corrigida" no problema e "Implementada" nos demais. */
export function lawSuggestionStatusLabel(status, kind) {
  if (status === 'concluida') return kind === 'problema' ? 'Corrigida' : 'Implementada';
  return { recebida: 'Recebida', em_analise: 'Em análise', planejada: 'Planejada', em_desenvolvimento: 'Em desenvolvimento', rejeitada: 'Rejeitada', repetida: 'Unida a outra' }[status];
}
export const LAW_BETA_RATINGS = Object.freeze(['ajudando', 'pode_melhorar', 'atrapalhando']);

const CASE_NUMBER_IN_TEXT = /(?<!\d)\d{7}[-.\s]?\d{2}[-.\s]?\d{4}[-.\s]?\d[-.\s]?\d{2}[-.\s]?\d{4}(?!\d)/;
const CPF_IN_TEXT = /(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}(?!\d)/g;
/** Número de processo ou CPF em texto livre, em palavras, ou nulo. O Cloud confere de novo com o mesmo critério (SensitiveText.php). */
export function lawSensitiveText(text) {
  if (CASE_NUMBER_IN_TEXT.test(text)) return 'número de processo';
  const isCpf = (value) => {
    const digits = value.replace(/\D/g, '');
    if (/^(\d)\1{10}$/.test(digits)) return false;
    return [9, 10].every((length) => {
      const sum = [...digits.slice(0, length)].reduce((total, digit, index) => total + Number(digit) * (length + 1 - index), 0);
      return Number(digits[length]) === ((sum * 10) % 11) % 10;
    });
  };
  return (text.match(CPF_IN_TEXT) ?? []).some(isCpf) ? 'CPF' : null;
}

/**
 * Tipos de vínculo da lotação (REI-845, Decisão 3). O Cloud decide a validade; os temporários a exigem por padrão. A mesma
 * lista está em apps/cloud/app/Support/LawBondTypes.php, conferida em teste.
 */
export const LAW_BOND_TYPES = Object.freeze(['effective', 'commissioned', 'intern', 'resident', 'seconded', 'volunteer', 'outsourced']);
export const LAW_TEMPORARY_BOND_TYPES = Object.freeze(['intern', 'resident', 'seconded', 'volunteer', 'outsourced']);
export const LAW_BOND_TYPE_LABELS = Object.freeze({
  effective: 'Efetivo', commissioned: 'Comissionado', intern: 'Estagiário', resident: 'Residente', seconded: 'Cedido',
  volunteer: 'Voluntário', outsourced: 'Terceirizado',
});

/**
 * Motor de prazos (REI-841). CPP_798: dias corridos, o vencimento em dia sem prazo vai ao próximo dia em que o prazo corre
 * (CPP, art. 798, § 3º). CPC_219: só os dias em que o prazo corre são contados (CPC, art. 219), sem o dia do começo (art. 224).
 */
export const LAW_DEADLINE_RULES = Object.freeze(['CPP_798', 'CPC_219']);
export const LAW_DEADLINE_RULE_LABELS = Object.freeze({ CPP_798: 'Dias corridos (CPP, art. 798)', CPC_219: 'Dias úteis (CPC, art. 219)' });
/** O modelo de tarefa escolhe uma regra ou deixa que a competência do processo a decida, na criação da tarefa (Jorge, 29/12/2026). */
export const LAW_TASK_DEADLINE_RULES = Object.freeze(['COMPETENCE', ...LAW_DEADLINE_RULES]);
export const LAW_TASK_DEADLINE_RULE_LABELS = Object.freeze({ COMPETENCE: 'Conforme a competência do processo', ...LAW_DEADLINE_RULE_LABELS });
/**
 * O recesso registrado na Agenda suspende também os dias corridos, salvo no processo que corre nele (CPP, art. 798-A): réu preso, Lei Maria da
 * Penha (prioridade ou classe 1268, medidas protetivas de urgência) ou decisão do juiz (`deadlinesRunInRecess`).
 */
export const LAW_RECESS_PRIORITY_CODES = Object.freeze(['detained_defendant', 'domestic_violence']);
export const LAW_RECESS_CLASS_CODE = 1268;
/** A exceção é do CPP: na competência de dias úteis, o recesso suspende todos os prazos (CPC, art. 220). Sem competência, vale a do crime. */
export const lawRecessHasExceptions = (competence) => !competence
  || LAW_COMPETENCES.find((entry) => entry.code === competence)?.deadlineRule !== 'CPC_219';
/** Por que o prazo do processo corre no recesso, ou nulo quando ele fica suspenso. */
export function lawRecessReason({ legalPriorities, classCode, deadlinesRunInRecess, competence }) {
  if (!lawRecessHasExceptions(competence)) return null;
  if (legalPriorities.includes('detained_defendant')) return 'detained';
  if (legalPriorities.includes('domestic_violence') || classCode === LAW_RECESS_CLASS_CODE) return 'domestic_violence';
  return deadlinesRunInRecess ? 'court_order' : null;
}
/**
 * Política de suspensão (REI-841): o evento da Agenda diz se suspende os prazos. Sem valor gravado, suspende quem fecha o
 * expediente inteiro; meio expediente não suspende. É dado do evento, nunca exceção no código.
 */
export function lawEventSuspendsDeadlines(event) {
  return typeof event.suspendsDeadlines === 'boolean' ? event.suspendsDeadlines : event.coverage === 'full';
}

const pad2 = (value) => String(value).padStart(2, '0');
const shiftCivilDay = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

/** Domingo de Páscoa (calendário gregoriano), pelo algoritmo de Meeus, Jones e Butcher. */
export function lawEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Catálogo de feriados nacionais de um ano (REI-716, servidor desde REI-841): fixos (Lei 662/1949, Lei 6.802/1980,
 * Lei 14.759/2023) e móveis pela Páscoa. É sugestão: a chefia revisa e importa para a unidade; estaduais e municipais
 * da comarca são cadastrados à mão.
 */
export function lawNationalHolidays(year) {
  const easter = lawEasterSunday(year);
  const one = (startsOn, description, kind = 'national_holiday', coverage = 'full') => ({ startsOn, endsOn: startsOn, kind, description, coverage });
  const list = [
    one(`${year}-01-01`, 'Confraternização Universal'),
    one(shiftCivilDay(easter, -48), 'Carnaval (segunda-feira)', 'optional_point'),
    one(shiftCivilDay(easter, -47), 'Carnaval (terça-feira)', 'optional_point'),
    one(shiftCivilDay(easter, -46), 'Quarta-feira de Cinzas (até as 14h)', 'optional_point', 'half'),
    one(shiftCivilDay(easter, -2), 'Sexta-feira Santa'),
    one(`${year}-04-21`, 'Tiradentes'),
    one(`${year}-05-01`, 'Dia do Trabalho'),
    one(shiftCivilDay(easter, 60), 'Corpus Christi', 'optional_point'),
    one(`${year}-09-07`, 'Independência do Brasil'),
    one(`${year}-10-12`, 'Nossa Senhora Aparecida'),
    one(`${year}-11-02`, 'Finados'),
    one(`${year}-11-15`, 'Proclamação da República'),
    one(`${year}-11-20`, 'Dia da Consciência Negra'),
    one(`${year}-12-25`, 'Natal'),
    { startsOn: `${year}-12-20`, endsOn: `${year + 1}-01-06`, kind: 'recess', description: 'Recesso forense', coverage: 'full', optional: true },
    // Volta o expediente, mas os prazos seguem suspensos até 20 de janeiro (CPC, art. 220; CPP, art. 798-A).
    { startsOn: `${year + 1}-01-07`, endsOn: `${year + 1}-01-20`, kind: 'recess', description: 'Prazos suspensos, com expediente', coverage: 'half', suspendsDeadlines: true, optional: true },
  ];
  return list.sort((left, right) => left.startsOn.localeCompare(right.startsOn));
}

/** Motivo do sinal de possível duplicata (REI-842); o sinal nunca bloqueia o cadastro. */
export const LAW_PERSON_DUPLICATE_REASONS = Object.freeze(['same_name', 'name_birth_date', 'document_hint']);
export const LAW_PERSON_DUPLICATE_REASON_LABELS = Object.freeze({
  same_name: 'Mesmo nome', name_birth_date: 'Mesmo primeiro e último nome e mesma data de nascimento',
  document_hint: 'Documento com o mesmo final',
});
export const lawPersonDuplicatesSchema = {
  type: 'object', additionalProperties: false, required: ['duplicates'],
  properties: {
    duplicates: { type: 'array', maxItems: 10, items: {
      type: 'object', additionalProperties: false, required: ['id', 'fullName', 'birthDate', 'document', 'reasons'],
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 64 },
        fullName: { type: 'string', minLength: 1, maxLength: 255 },
        birthDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
        document: { anyOf: [lawPersonMaskedDocumentSchema, { type: 'null' }] },
        reasons: { type: 'array', minItems: 1, items: { type: 'string', enum: LAW_PERSON_DUPLICATE_REASONS } },
      },
    } },
  },
};

/**
 * Revisão de duplicados de toda a unidade (Jorge, 30/12/2026): pares de contatos parecidos, pelos mesmos sinais da ficha. O par
 * marcado como "não são a mesma pessoa" sai da lista e pode voltar.
 */
export const LAW_PERSON_DUPLICATE_PAIRS_LIMIT = 50;
const duplicatePersonSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'fullName', 'nature', 'birthDate', 'document', 'city', 'processes', 'createdAt'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    fullName: { type: 'string', minLength: 1, maxLength: 255 },
    nature: { type: 'string', enum: LAW_PERSON_NATURES },
    birthDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    document: { anyOf: [lawPersonMaskedDocumentSchema, { type: 'null' }] },
    city: optionalText(120),
    processes: { type: 'integer', minimum: 0 },
    createdAt: { type: 'string', format: 'date-time' },
  },
};
export const lawPersonDuplicatePairsSchema = {
  type: 'object', additionalProperties: false, required: ['pairs', 'more', 'dismissed'],
  properties: {
    pairs: { type: 'array', maxItems: LAW_PERSON_DUPLICATE_PAIRS_LIMIT, items: {
      type: 'object', additionalProperties: false, required: ['people', 'reasons'],
      properties: {
        people: { type: 'array', minItems: 2, maxItems: 2, items: duplicatePersonSchema },
        reasons: { type: 'array', minItems: 1, items: { type: 'string', enum: LAW_PERSON_DUPLICATE_REASONS } },
      },
    } },
    /** Há mais pares além dos mostrados. */
    more: { type: 'boolean' },
    /** Quantos pares estão marcados como pessoas diferentes. */
    dismissed: { type: 'integer', minimum: 0 },
  },
};
export const lawPersonDuplicatePairInputSchema = {
  type: 'object', additionalProperties: false, required: ['personIds'],
  properties: { personIds: { type: 'array', minItems: 2, maxItems: 2, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 36 } } },
};

/** Busca pelo CPF ou CNPJ inteiro (Jorge, 30/12/2026): vai no corpo, para o número não ficar no endereço nem nos registros do servidor. */
export const lawPeopleTaxIdSearchSchema = {
  type: 'object', additionalProperties: false, required: ['taxId'],
  properties: { taxId: { type: 'string', pattern: '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$' }, nature: { type: 'string', enum: LAW_PERSON_NATURES },
    /** Deixa de fora este órgão e os seus subordinados, na busca do campo Órgão superior. */
    excludeSubtreeOf: { type: 'string', minLength: 1, maxLength: 36 },
    profession: { type: 'string', minLength: 1, maxLength: LAW_PERSON_LABEL_MAX_LENGTH }, tag: { type: 'string', minLength: 1, maxLength: LAW_PERSON_LABEL_MAX_LENGTH } },
};
/** O CPF ou o CNPJ, se o texto for só um deles (com ou sem pontuação); senão, nulo. Com letras, só vale com os verificadores certos: pode ser um nome. */
export function lawTaxIdQuery(text) {
  if (typeof text !== 'string') return null;
  if (/^[0-9A-Z.\-/]+$/i.test(text.trim()) && isLawCnpj(lawCnpjText(text))) return lawCnpjText(text);
  if (!/^[\d\s.\-/]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14 ? digits : null;
}

/**
 * Importação e exportação de contatos em CSV (Jorge, 30/12/2026). As colunas são as mesmas nos dois sentidos: o arquivo exportado
 * pode ser corrigido e importado. A importação só cadastra; nunca altera quem já existe.
 */
export const LAW_PEOPLE_IMPORT_MAX_ROWS = 500;
export const LAW_PEOPLE_IMPORT_MAX_CHARS = 700_000;
export const LAW_PEOPLE_EXPORT_MAX = 5000;
export const LAW_PEOPLE_TRANSFER_COLUMNS = Object.freeze(['Natureza', 'Nome', 'Nome fantasia', 'CPF', 'CNPJ', 'Nascimento', 'Naturalidade',
  'Profissão', 'Etiquetas', 'Telefones', 'WhatsApp', 'E-mails', 'CEP', 'Logradouro', 'Número', 'Complemento', 'Bairro', 'Cidade', 'UF']);
/** `ready`: entra; `same_name`: entra só se confirmada; `existing`: o CPF ou CNPJ já está no cadastro ou se repete no arquivo; `invalid`: precisa de correção. */
export const LAW_PEOPLE_IMPORT_STATUSES = Object.freeze(['ready', 'same_name', 'existing', 'invalid']);
export const LAW_PEOPLE_IMPORT_PROBLEMS = Object.freeze({
  name: 'falta o nome', nature: 'natureza deve ser física ou jurídica', cpf: 'CPF inválido', cnpj: 'CNPJ inválido', birth_date: 'data de nascimento inválida',
  phone: 'telefone inválido', whatsapp: 'WhatsApp inválido (use celular com DDD)', email: 'e-mail inválido', address: 'endereço incompleto (logradouro, cidade e UF)',
  postal_code: 'CEP inválido', nature_fields: 'campos que não valem para esta natureza', too_long: 'texto longo demais ou lista com mais de 10 itens',
  tax_id_registered: 'já está no cadastro', tax_id_repeated: 'CPF ou CNPJ repetido no arquivo', not_saved: 'não foi possível gravar',
});
export const lawPeopleImportInputSchema = {
  type: 'object', additionalProperties: false, required: ['content'],
  properties: {
    content: { type: 'string', minLength: 1, maxLength: LAW_PEOPLE_IMPORT_MAX_CHARS },
    /** Linhas de nome repetido que a pessoa conferiu e quer cadastrar mesmo assim. */
    confirmedLines: { type: 'array', maxItems: LAW_PEOPLE_IMPORT_MAX_ROWS, items: { type: 'integer', minimum: 2 } },
  },
};
const importRowSchema = {
  type: 'object', additionalProperties: false, required: ['line', 'fullName', 'nature', 'document', 'status', 'problems'],
  properties: {
    /** Linha do arquivo, contando o cabeçalho, como a planilha mostra. */
    line: { type: 'integer', minimum: 2 },
    fullName: { type: 'string', maxLength: 255 },
    nature: { type: 'string', enum: LAW_PERSON_NATURES },
    document: { anyOf: [lawPersonMaskedDocumentSchema, { type: 'null' }] },
    status: { type: 'string', enum: LAW_PEOPLE_IMPORT_STATUSES },
    problems: { type: 'array', items: { type: 'string', enum: Object.keys(LAW_PEOPLE_IMPORT_PROBLEMS) } },
  },
};
export const lawPeopleImportPreviewSchema = {
  type: 'object', additionalProperties: false, required: ['rows', 'counts', 'ignoredColumns'],
  properties: {
    rows: { type: 'array', maxItems: LAW_PEOPLE_IMPORT_MAX_ROWS, items: importRowSchema },
    counts: { type: 'object', additionalProperties: false, required: LAW_PEOPLE_IMPORT_STATUSES,
      properties: Object.fromEntries(LAW_PEOPLE_IMPORT_STATUSES.map((status) => [status, { type: 'integer', minimum: 0 }])) },
    /** Colunas do arquivo que o Fokus Law não conhece e deixou de lado. */
    ignoredColumns: { type: 'array', maxItems: 60, items: { type: 'string', maxLength: 80 } },
  },
};
export const lawPeopleImportResultSchema = {
  type: 'object', additionalProperties: false, required: ['created', 'left'],
  properties: { created: { type: 'integer', minimum: 0 }, left: { type: 'array', maxItems: LAW_PEOPLE_IMPORT_MAX_ROWS, items: importRowSchema } },
};
export const lawPeopleExportInputSchema = {
  type: 'object', additionalProperties: false, required: ['documents'],
  properties: {
    /** Inclui CPF e CNPJ inteiros. Sem eles, as colunas saem vazias. */
    documents: { type: 'boolean' },
    nature: { type: 'string', enum: LAW_PERSON_NATURES },
    query: { type: 'string', maxLength: 255 },
    /** A lista filtrada por um CPF ou CNPJ exporta só essa pessoa. */
    taxId: { type: 'string', pattern: '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$' },
    profession: { type: 'string', minLength: 1, maxLength: LAW_PERSON_LABEL_MAX_LENGTH }, tag: { type: 'string', minLength: 1, maxLength: LAW_PERSON_LABEL_MAX_LENGTH },
  },
};
export const lawPeopleExportSchema = {
  type: 'object', additionalProperties: false, required: ['content', 'exported', 'withheld'],
  properties: {
    content: { type: 'string' }, exported: { type: 'integer', minimum: 0 },
    /** Pessoas fora do arquivo por terem sigilo acima do perfil. */
    withheld: { type: 'integer', minimum: 0 },
  },
};

/** Unificação manual (REI-842): a pessoa da rota fica; a absorvida sai, com todos os vínculos repostos na que fica. */
export const lawPersonMergeInputSchema = {
  type: 'object', additionalProperties: false, required: ['absorbedId', 'reason'],
  properties: { absorbedId: { type: 'string', minLength: 1, maxLength: 64 }, reason: { type: 'string', minLength: 5, maxLength: 500 } },
};
export const lawPersonMergeSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'survivorId', 'absorbedId', 'absorbedName', 'reason', 'mergedAt', 'undoneAt', 'moved'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    survivorId: { type: 'string', minLength: 1, maxLength: 64 },
    absorbedId: { type: 'string', minLength: 1, maxLength: 64 },
    absorbedName: { type: 'string', minLength: 1, maxLength: 255 },
    reason: { type: 'string', minLength: 1, maxLength: 500 },
    mergedAt: { type: 'string', format: 'date-time' },
    undoneAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    /** Quantos itens foram repostos na pessoa que fica, por tipo. */
    moved: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } },
  },
};
export const lawPersonMergesSchema = {
  type: 'object', additionalProperties: false, required: ['merges'],
  properties: { merges: { type: 'array', maxItems: 50, items: lawPersonMergeSchema } },
};
export const lawPersonRevealedDocumentsSchema = {
  type: 'object', additionalProperties: false, required: ['documents'],
  properties: { documents: { type: 'array', maxItems: LAW_PERSON_LIST_MAX, items: lawPersonDocumentSchema } },
};

/** Prisões do réu (Jorge, 26/12/2026): o status "réu preso" é da pessoa; em cada processo ela está presa ou solta. */
export const LAW_CUSTODY_TYPES = Object.freeze(['flagrante', 'temporary', 'preventive', 'sentence', 'other']);
export const LAW_CUSTODY_TYPE_LABELS = Object.freeze({
  flagrante: 'Prisão em flagrante', temporary: 'Prisão temporária', preventive: 'Prisão preventiva', sentence: 'Prisão por condenação', other: 'Outra prisão',
});
export const LAW_CUSTODY_END_REASONS = Object.freeze(['release', 'revocation', 'relaxation', 'substitution', 'sentence_served', 'transfer', 'mistake', 'other']);
export const LAW_CUSTODY_END_REASON_LABELS = Object.freeze({
  release: 'Soltura', revocation: 'Revogação da prisão', relaxation: 'Relaxamento da prisão', substitution: 'Substituição por medida cautelar',
  sentence_served: 'Cumprimento da pena', transfer: 'Prisão passou a outro juízo', mistake: 'Registro feito por engano', other: 'Outro motivo',
});
/**
 * Histórico da prisão (Jorge, 31/12/2026). `start` é o início, com o tipo; `earlier`, a última decisão de quando só a data era registrada.
 * Os demais são as decisões que a tela oferece.
 */
export const LAW_CUSTODY_DECISION_KINDS = Object.freeze(['decree', 'conversion', 'temporary_extension', 'sentence', 'review_kept', 'release_denied', 'kept_judgment', 'flagrante_approved', 'transfer', 'other']);
export const LAW_CUSTODY_EVENT_KINDS = Object.freeze(['start', 'earlier', ...LAW_CUSTODY_DECISION_KINDS]);
export const LAW_CUSTODY_EVENT_LABELS = Object.freeze({
  start: 'Início da prisão', earlier: 'Decisão registrada só com a data', decree: 'Decretação da preventiva', conversion: 'Conversão em preventiva', temporary_extension: 'Prorrogação da temporária',
  sentence: 'Início da prisão por condenação', review_kept: 'Mantida na revisão de 90 dias', release_denied: 'Pedido de liberdade negado', kept_judgment: 'Mantida na pronúncia ou na sentença',
  flagrante_approved: 'Homologação do flagrante', transfer: 'Transferência de unidade', other: 'Outra decisão',
});
/** Tipo de prisão que a decisão faz valer. */
export const LAW_CUSTODY_EVENT_TYPES = Object.freeze({ decree: 'preventive', conversion: 'preventive', sentence: 'sentence' });
/** Se a decisão reinicia a revisão periódica (CPP, art. 316, parágrafo único): sempre, ou conforme a escolha, já marcada (`yes`) ou não (`no`). */
export const LAW_CUSTODY_REVIEW_RESTART = Object.freeze({ decree: 'always', conversion: 'always', review_kept: 'always', release_denied: 'yes', kept_judgment: 'yes', other: 'no' });
const civilDateSchema = { type: 'string', format: 'date' };
const nullableOf = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const customText = (max) => ({ type: 'string', minLength: 1, maxLength: max, pattern: '\\S' });

export const lawCustodyInputSchema = {
  type: 'object', additionalProperties: false, required: ['origin', 'type', 'startedOn'],
  properties: {
    origin: { type: 'string', enum: ['process', 'external'] },
    type: { type: 'string', enum: LAW_CUSTODY_TYPES },
    startedOn: civilDateSchema,
    /** Data da última decisão que decretou ou manteve a prisão; sem ela, vale a data da prisão. */
    reviewBaseOn: nullableOf(civilDateSchema),
    facility: nullableOf(customText(160)),
    externalProcess: nullableOf(customText(40)),
    externalCourt: nullableOf(customText(160)),
  },
};
export const lawCustodyUpdateSchema = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    type: { type: 'string', enum: LAW_CUSTODY_TYPES }, startedOn: civilDateSchema, reviewBaseOn: civilDateSchema, facility: nullableOf(customText(160)),
    /** Tipo no início da prisão. `type`, sem ele, só vale enquanto nenhuma decisão mudou o tipo. */
    initialType: { type: 'string', enum: LAW_CUSTODY_TYPES },
    externalProcess: nullableOf(customText(40)), externalCourt: customText(160),
    /** Prisão de outro juízo: dia em que alguém conferiu que ela continua. */
    checkedOn: civilDateSchema,
  },
};
export const lawCustodyEndSchema = {
  type: 'object', additionalProperties: false, required: ['endedOn', 'reason'],
  properties: { endedOn: civilDateSchema, reason: { type: 'string', enum: LAW_CUSTODY_END_REASONS } },
};
export const lawCustodyDecisionInputSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'on'],
  properties: {
    kind: { type: 'string', enum: LAW_CUSTODY_DECISION_KINDS }, on: civilDateSchema,
    /** Só na transferência. */
    facility: nullableOf(customText(160)),
    restartsReview: { type: 'boolean' },
    fromType: { type: 'string', enum: ['flagrante', 'temporary'] },
    /** Ato do processo no DataJud (`GET /processes/:cnj/acts`). */
    actKey: nullableOf({ type: 'string', minLength: 1, maxLength: 255 }),
    note: nullableOf(customText(200)),
  },
};
const lawCustodyEventSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'kind', 'on', 'type', 'facility', 'restartsReview', 'act', 'note', 'by', 'removable'],
  properties: {
    id: nullableOf({ type: 'string' }), kind: { type: 'string', enum: LAW_CUSTODY_EVENT_KINDS }, on: civilDateSchema, type: nullableOf({ type: 'string', enum: LAW_CUSTODY_TYPES }), facility: nullableOf({ type: 'string' }),
    restartsReview: { type: 'boolean' }, act: nullableOf({ type: 'string' }), note: nullableOf({ type: 'string' }), by: nullableOf({ type: 'string' }), removable: { type: 'boolean' },
  },
};
export const lawCustodySchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'origin', 'cnj', 'type', 'startedOn', 'reviewBaseOn', 'facility', 'externalProcess', 'externalCourt', 'checkedOn', 'endedOn', 'endReason', 'events'],
  properties: {
    id: { type: 'string' },
    /** Por este processo, por outro da unidade ou por outro juízo. */
    origin: { type: 'string', enum: ['process', 'other_process', 'external'] },
    cnj: nullableOf({ type: 'string' }),
    type: { type: 'string', enum: LAW_CUSTODY_TYPES }, startedOn: civilDateSchema, reviewBaseOn: civilDateSchema, facility: nullableOf({ type: 'string' }),
    externalProcess: nullableOf({ type: 'string' }), externalCourt: nullableOf({ type: 'string' }), checkedOn: nullableOf(civilDateSchema),
    endedOn: nullableOf(civilDateSchema), endReason: nullableOf({ type: 'string', enum: LAW_CUSTODY_END_REASONS }),
    /** Vazio na prisão de outro juízo. */
    events: { type: 'array', items: lawCustodyEventSchema },
  },
};
export const lawPersonCustodiesSchema = {
  type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'detained', 'situation', 'custodies', 'restrictedActive', 'reviewDays'],
  properties: {
    personId: { type: 'string' }, fullName: { type: 'string' }, detained: { type: 'boolean' },
    situation: { type: 'string', enum: ['detained', 'released'] },
    custodies: { type: 'array', items: lawCustodySchema },
    /** Há prisão ativa por processo que o perfil não pode abrir: aparece só a existência dela. */
    restrictedActive: { type: 'boolean' },
    /** Prazo da revisão periódica, da lista de réus presos. Nulo: a unidade não tem a lista, ou ela não tem prazo. */
    reviewDays: nullableOf({ type: 'integer' }),
  },
};

/**
 * Processos ligados (Jorge, 31/12/2026). `succession`: a fase seguinte recebeu outro número (flagrante, inquérito, ação penal), e a anterior é
 * arquivada e apensada. `severance`: o desmembramento (CPP, art. 80), e os dois seguem. `support`: o processo só empresta dados e continua ativo,
 * como a medida protetiva, que vale enquanto houver risco (Lei 11.340/2006, art. 19, §§ 5º e 6º).
 */
export const LAW_PROCESS_LINK_KINDS = Object.freeze(['succession', 'severance', 'support']);
/** O que o outro processo é deste: de onde veio, o que saiu dele, o desmembrado, o de mesma origem ou o de apoio. */
export const LAW_PROCESS_LINK_RELATIONS = Object.freeze(['origin', 'severed_from', 'current', 'result', 'severed', 'sibling', 'support', 'supported']);
export const LAW_SEVERANCE_REASONS = Object.freeze(['absent', 'detained', 'circumstances', 'other']);
export const LAW_SEVERANCE_REASON_LABELS = Object.freeze({
  absent: 'Réu não localizado, suspenso (CPP, art. 366)', detained: 'Réus presos ou grande número de acusados (CPP, art. 80)',
  circumstances: 'Fatos em tempo ou lugar diferentes (CPP, art. 80)', other: 'Outro motivo relevante (CPP, art. 80)',
});
const linkText = (maxLength) => ({ type: 'string', minLength: 1, maxLength });
const linkIds = (maxItems) => ({ type: 'array', maxItems, uniqueItems: true, items: linkText(64) });
/** Por que a pessoa não entra no outro processo: o papel não existe nele, ou o réu é menor de 18 anos. */
const linkRefusal = nullableOf({ type: 'string', enum: ['role', 'underage'] });
const linkedCustody = nullableOf({ type: 'object', additionalProperties: false, required: ['type', 'startedOn'], properties: { type: { type: 'string', enum: LAW_CUSTODY_TYPES }, startedOn: { type: 'string', format: 'date' } } });

/** A família do processo, na ordem dos fatos. O que o perfil não pode abrir vem sem número, classe, situação nem pessoas. */
export const lawProcessLinksSchema = {
  type: 'object', additionalProperties: false, required: ['items', 'suggestions'], properties: {
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['linkId', 'relation', 'cnj', 'className', 'situation', 'people', 'reason', 'since'], properties: {
      /** Só na ligação direta com este processo, que pode ser desfeita. */
      linkId: nullableOf(linkText(64)), relation: { type: 'string', enum: LAW_PROCESS_LINK_RELATIONS }, cnj: nullableOf(linkText(25)),
      className: nullableOf({ type: 'string' }), situation: nullableOf({ type: 'string' }), people: { type: 'array', items: { type: 'string' } },
      reason: nullableOf({ type: 'string', enum: LAW_SEVERANCE_REASONS }), since: nullableOf({ type: 'string', format: 'date-time' }),
    } } },
    /** Processos de fase anterior, ou de apoio, com as mesmas pessoas. */
    suggestions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['cnj', 'className', 'kind', 'common'], properties: {
      cnj: linkText(25), className: nullableOf({ type: 'string' }), kind: { type: 'string', enum: LAW_PROCESS_LINK_KINDS }, common: { type: 'integer', minimum: 1 },
    } } },
  },
};

/** O que dá para trazer do outro processo, antes de confirmar. */
export const lawProcessImportPreviewSchema = {
  type: 'object', additionalProperties: false, required: ['cnj', 'className', 'situation', 'kind', 'kinds', 'people', 'subjects', 'priorities', 'secrecy'], properties: {
    cnj: linkText(25), className: nullableOf({ type: 'string' }), situation: nullableOf({ type: 'string' }), kind: { type: 'string', enum: LAW_PROCESS_LINK_KINDS },
    /** Mais de um: a classe não diz qual processo veio antes, e a unidade escolhe. */
    kinds: { type: 'array', items: { type: 'string', enum: LAW_PROCESS_LINK_KINDS } },
    people: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'from', 'to', 'linked', 'refusal', 'custody', 'lists', 'charges'], properties: {
      personId: linkText(64), fullName: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, linked: { type: 'boolean' },
      refusal: linkRefusal,
      custody: linkedCustody, lists: { type: 'array', items: { type: 'string' } },
      charges: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'title', 'reference', 'factOn', 'exists'], properties: {
        id: linkText(64), title: { type: 'string' }, reference: { type: 'string' }, factOn: nullableOf({ type: 'string', format: 'date' }), exists: { type: 'boolean' } } } },
    } } },
    subjects: { type: 'array', items: { type: 'string' } }, priorities: { type: 'array', items: { type: 'string', enum: LAW_LEGAL_PRIORITY_CODES } },
    /** Nulo: o outro processo não é mais sigiloso que este. */
    secrecy: nullableOf({ type: 'integer', minimum: 1, maximum: 5 }),
  },
};
export const lawProcessImportInputSchema = {
  type: 'object', additionalProperties: false, required: ['cnj', 'kind', 'people', 'charges', 'archive', 'subjects', 'priorities', 'secrecy', 'shownSecrecy'], properties: {
    shownSecrecy: nullableOf({ type: 'integer', minimum: 1, maximum: 5 }),
    cnj: linkText(25), kind: { type: 'string', enum: ['succession', 'support'] }, people: linkIds(200), charges: linkIds(500), archive: { type: 'boolean' }, subjects: { type: 'boolean' }, priorities: { type: 'boolean' }, secrecy: { type: 'boolean' },
  },
};

/** O que o desmembramento pode separar. */
export const lawProcessSeveranceViewSchema = {
  type: 'object', additionalProperties: false, required: ['defendants', 'others', 'lists', 'today'], properties: {
    defendants: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'custody', 'lists', 'charges', 'refusal'], properties: {
      personId: linkText(64), fullName: { type: 'string' }, custody: linkedCustody, lists: { type: 'array', items: { type: 'string' } }, charges: { type: 'integer', minimum: 0 }, refusal: linkRefusal } } },
    /** `suggested`: quem costuma ir para os dois. Advogado e Defensor ficam de fora, porque defendem réus certos. */
    others: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'role', 'suggested', 'refusal'], properties: {
      personId: linkText(64), fullName: { type: 'string' }, role: { type: 'string' }, suggested: { type: 'boolean' }, refusal: linkRefusal } } },
    /** Listas de controle da unidade que guardam registros; `suggested` marca a dos suspensos por citação em edital. */
    lists: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'name', 'suggested'], properties: { id: linkText(64), name: { type: 'string' }, suggested: { type: 'boolean' } } } },
    today: { type: 'string', format: 'date' },
  },
};
export const lawProcessSeveranceInputSchema = {
  type: 'object', additionalProperties: false, required: ['cnj', 'reason', 'defendants', 'others', 'suspended'], properties: {
    cnj: linkText(25), reason: { type: 'string', enum: LAW_SEVERANCE_REASONS }, defendants: { ...linkIds(200), minItems: 1 }, others: linkIds(200),
    /** Réus com o processo e a prescrição suspensos (CPP, art. 366), de um lado ou do outro, e a lista em que entram. */
    suspended: { type: 'array', maxItems: 200, items: { type: 'object', additionalProperties: false, required: ['personId', 'startedOn', 'listId'], properties: {
      personId: linkText(64), startedOn: { type: 'string', format: 'date' }, listId: nullableOf(linkText(64)) } } },
  },
};

/** Listas de controle (Jorge, 26/12/2026): a chefia cria as da unidade. "custody" mostra as prisões; "manual" guarda registros. */
export const LAW_CONTROL_LIST_FIELD_TYPES = Object.freeze(['date', 'text', 'option', 'boolean']);
export const LAW_CONTROL_LIST_FIELD_TYPE_LABELS = Object.freeze({ date: 'Data', text: 'Texto curto', option: 'Opção', boolean: 'Sim ou não' });
export const LAW_CONTROL_LIST_MAX_FIELDS = 8;
export const LAW_CONTROL_LIST_PAGE_SIZE = 50;
/** Modelos prontos: preenchem o formulário da lista nova, e a unidade ajusta o que quiser. */
export const LAW_CONTROL_LIST_TEMPLATES = Object.freeze([
  Object.freeze({ key: 'custody', name: 'Réus presos', description: 'Presos vinculados aos processos da unidade.', source: 'custody', reviewDays: 90, alertDays: 15, fields: Object.freeze([]), closeReasons: Object.freeze([]) }),
  Object.freeze({
    key: 'monitoring', name: 'Monitoramento eletrônico', description: 'Pessoas monitoradas por decisão da unidade.', source: 'manual', reviewDays: 90, alertDays: 15,
    fields: Object.freeze([]), closeReasons: Object.freeze(['Revogação da medida', 'Término da medida', 'Conversão em prisão']),
  }),
  Object.freeze({
    key: 'protective', name: 'Medidas protetivas', description: 'Medidas protetivas expedidas pela unidade.', source: 'manual', reviewDays: null, alertDays: null,
    fields: Object.freeze([Object.freeze({ label: 'Data do envio ao Cejusc', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Revogação da medida', 'Término da medida']),
  }),
  Object.freeze({
    key: 'settlement', name: 'Transações penais em cumprimento', description: 'Acordos homologados que ainda não terminaram (Lei 9.099/1995, art. 76).', source: 'manual', reviewDays: 90, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Pena aplicada', type: 'option', options: Object.freeze(['Restritiva de direitos', 'Multa']) }), Object.freeze({ label: 'Cumprir até', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Cumprimento', 'Descumprimento']),
  }),
  Object.freeze({
    key: 'suspension', name: 'Suspensões condicionais do processo', description: 'Períodos de prova em curso, com comparecimento mensal (Lei 9.099/1995, art. 89).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Fim do período de prova', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Condições', type: 'text', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Fim do período sem revogação', 'Revogação da suspensão']),
  }),
  Object.freeze({
    key: 'attendance', name: 'Comparecimento periódico em juízo', description: 'Quem informa e justifica atividades no prazo fixado pelo juiz (CPP, art. 319, I).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Periodicidade', type: 'option', options: Object.freeze(['Mensal', 'Bimestral', 'Trimestral', 'Outra']) }), Object.freeze({ label: 'Próximo comparecimento', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Revogação da medida', 'Término da medida', 'Conversão em prisão']),
  }),
  Object.freeze({
    key: 'absent', name: 'Suspensos por citação em edital', description: 'Processo e prescrição suspensos porque o citado por edital não apareceu nem constituiu advogado (CPP, art. 366). A revisão lembra de procurar o réu.', source: 'manual', reviewDays: 180, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Suspenso desde', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Última busca de endereço', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Comparecimento do réu', 'Citação pessoal', 'Extinção da punibilidade']),
  }),
  Object.freeze({
    key: 'stayed', name: 'Processos suspensos', description: 'Suspensão de até 6 meses por acordo das partes, ou de até 1 ano à espera de outra causa ou prova (CPC, art. 313, § 4º).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Motivo', type: 'option', options: Object.freeze(['Acordo das partes', 'Espera de outra causa ou prova', 'Morte ou incapacidade', 'Outro']) }), Object.freeze({ label: 'Fim da suspensão', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Retomada do processo', 'Extinção do processo']),
  }),
  Object.freeze({
    key: 'unsecured', name: 'Execuções sem devedor ou bens', description: 'Suspensas por 1 ano; depois, arquivadas, com a prescrição em curso (CPC, art. 921).', source: 'manual', reviewDays: 180, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Ciência da primeira tentativa frustrada', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Fim da suspensão de 1 ano', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Devedor ou bens encontrados', 'Pagamento', 'Prescrição intercorrente']),
  }),
  Object.freeze({
    key: 'agreements', name: 'Acordos em cumprimento', description: 'Acordos homologados com parcela a vencer (Lei 9.099/1995, art. 22, § 1º).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Última parcela', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Forma de pagamento', type: 'text', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Cumprimento', 'Descumprimento']),
  }),
  Object.freeze({
    key: 'jury', name: 'Pronunciados à espera do plenário', description: 'Réus pronunciados sem julgamento. Passados 6 meses da preclusão da pronúncia, o excesso de serviço permite pedir o desaforamento (CPP, art. 428).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Preclusão da pronúncia', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Sessão designada', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Julgamento em plenário', 'Desaforamento', 'Extinção da punibilidade']),
  }),
  Object.freeze({
    key: 'benefits', name: 'Benefícios da execução a vencer', description: 'Datas que a unidade copia do cálculo da pena, conferidas na revisão mensal. O sistema não calcula benefício.', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Benefício', type: 'option', options: Object.freeze(['Progressão de regime', 'Livramento condicional', 'Saída temporária', 'Término da pena']) }), Object.freeze({ label: 'Data prevista', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Concessão', 'Indeferimento', 'Mudança no cálculo da pena']),
  }),
  Object.freeze({
    key: 'serving', name: 'Penas em meio aberto', description: 'Regime aberto, livramento, suspensão da pena e penas restritivas em fiscalização, com relatório mensal na prestação de serviços (Lei 7.210/1984, art. 150).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Modalidade', type: 'option', options: Object.freeze(['Regime aberto', 'Livramento condicional', 'Suspensão condicional da pena', 'Prestação de serviços à comunidade', 'Outra pena restritiva']) }), Object.freeze({ label: 'Término previsto', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Cumprimento', 'Revogação ou conversão']),
  }),
  Object.freeze({
    key: 'alimony_arrest', name: 'Prisões civis por alimentos', description: 'Prisão de 1 a 3 meses, suspensa com o pagamento (CPC, art. 528, §§ 3º a 6º).', source: 'manual', reviewDays: 15, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Fim do prazo da prisão', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Débito atualizado', type: 'text', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Pagamento', 'Cumprimento do prazo', 'Revogação da ordem']),
  }),
  Object.freeze({
    key: 'guardianship', name: 'Curatelas em curso', description: 'Curadores nomeados, com prestação de contas anual (Lei 13.146/2015, art. 84, § 4º).', source: 'manual', reviewDays: 365, alertDays: 30,
    fields: Object.freeze([Object.freeze({ label: 'Curador', type: 'text', options: Object.freeze([]) }), Object.freeze({ label: 'Última prestação de contas', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Levantamento da curatela', 'Substituição do curador', 'Morte do curatelado']),
  }),
  Object.freeze({
    key: 'estate', name: 'Inventários em curso', description: 'O inventário deve terminar em 12 meses da abertura, prazo que o juiz pode prorrogar (CPC, art. 611).', source: 'manual', reviewDays: 90, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Fase', type: 'option', options: Object.freeze(['Primeiras declarações', 'Citações e impugnações', 'Avaliação e imposto', 'Partilha']) }), Object.freeze({ label: 'Fim do prazo de 12 meses', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Partilha homologada', 'Extinção do processo']),
  }),
  Object.freeze({
    key: 'tax_stayed', name: 'Execuções fiscais suspensas', description: 'Suspensas por 1 ano sem devedor ou bens; depois, arquivadas (Lei 6.830/1980, art. 40).', source: 'manual', reviewDays: 180, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Ciência da Fazenda', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Fim da suspensão de 1 ano', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Devedor ou bens encontrados', 'Pagamento', 'Prescrição intercorrente']),
  }),
  Object.freeze({
    key: 'payment_orders', name: 'Requisições de pagamento', description: 'Pequeno valor: 2 meses pelo CPC (art. 535, § 3º) e 60 dias no Juizado da Fazenda (Lei 12.153/2009, art. 13).', source: 'manual', reviewDays: 30, alertDays: 5,
    fields: Object.freeze([Object.freeze({ label: 'Tipo', type: 'option', options: Object.freeze(['Pequeno valor', 'Precatório']) }), Object.freeze({ label: 'Entrega ao ente público', type: 'date', options: Object.freeze([]) }), Object.freeze({ label: 'Pagar até', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Pagamento', 'Sequestro do valor', 'Cancelamento da requisição']),
  }),
  Object.freeze({
    key: 'sheltered', name: 'Crianças e adolescentes acolhidos', description: 'Reavaliação no máximo a cada 3 meses e limite de 18 meses, salvo necessidade fundamentada (ECA, art. 19, §§ 1º e 2º).', source: 'manual', reviewDays: 90, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Entidade ou família acolhedora', type: 'text', options: Object.freeze([]) }), Object.freeze({ label: 'Limite de 18 meses', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Volta à família', 'Colocação em família substituta', 'Adoção', 'Maioridade']),
  }),
  Object.freeze({
    key: 'provisional_internment', name: 'Internações provisórias', description: 'No máximo 45 dias, contados da apreensão (ECA, arts. 108 e 183).', source: 'manual', reviewDays: 45, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Unidade', type: 'text', options: Object.freeze([]) }), Object.freeze({ label: 'Fim dos 45 dias', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Sentença', 'Liberação', 'Fim do prazo']),
  }),
  Object.freeze({
    key: 'youth_measures', name: 'Medidas socioeducativas em execução', description: 'Reavaliação no máximo a cada 6 meses (Lei 12.594/2012, art. 42) e internação de até 3 anos (ECA, art. 121, § 3º).', source: 'manual', reviewDays: 180, alertDays: 30,
    fields: Object.freeze([Object.freeze({ label: 'Medida', type: 'option', options: Object.freeze(['Internação', 'Semiliberdade', 'Liberdade assistida', 'Prestação de serviços à comunidade']) }), Object.freeze({ label: 'Término previsto', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Cumprimento', 'Substituição da medida', 'Extinção da medida']),
  }),
  Object.freeze({
    key: 'adoption_stage', name: 'Estágios de convivência', description: 'Até 90 dias, prorrogáveis por igual período (ECA, art. 46).', source: 'manual', reviewDays: 90, alertDays: 15,
    fields: Object.freeze([Object.freeze({ label: 'Pretendentes', type: 'text', options: Object.freeze([]) }), Object.freeze({ label: 'Fim do estágio', type: 'date', options: Object.freeze([]) })]),
    closeReasons: Object.freeze(['Adoção', 'Interrupção do estágio']),
  }),
]);
/** Colunas fixas que a relação em PDF pode trazer. As próprias da lista entram pelo id. */
export const LAW_CONTROL_REPORT_COLUMNS = Object.freeze(['cnj', 'person', 'accused', 'victim', 'entered', 'reason', 'closing']);
export const LAW_CONTROL_REPORT_COLUMN_LABELS = Object.freeze({ cnj: 'Processo', person: 'Pessoa', accused: 'Réu: nome, CPF, telefone e endereço', victim: 'Vítima: nome, CPF, telefone e endereço', entered: 'Data-base', reason: 'Motivo da inclusão', closing: 'Encerramento' });
/** Na unidade só com competências cíveis, a coluna de quem pede traz o autor. Nas demais, o nome não muda. */
export const lawControlReportColumnLabels = (active) => (active.length > 0 && active.every((code) => CIVIL_COMPETENCES.includes(code))
  ? { ...LAW_CONTROL_REPORT_COLUMN_LABELS, victim: 'Autor: nome, CPF, telefone e endereço' } : LAW_CONTROL_REPORT_COLUMN_LABELS);
export const LAW_CONTROL_REPORT_STATUS_LABELS = Object.freeze({ pending: 'Aguarda conferência', returned: 'Devolvida', replaced: 'Substituída', approved: 'Aprovada' });
export const LAW_CONTROL_REPORT_DELIVERY_LABELS = Object.freeze({ queued: 'Envio em andamento', sending: 'Envio em andamento', sent: 'Enviada', failed: 'Não enviada', unknown: 'Envio não confirmado' });
/** Meses de guarda do PDF aprovado, contados do envio ou, sem envio, da aprovação (Jorge, 27/12/2026). */
export const LAW_CONTROL_REPORT_KEEP_MONTHS = 3;
/** Um só endereço, sem nome, espaço ou quebra de linha. */
export const LAW_CONTROL_REPORT_EMAIL_PATTERN = '^[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9-]{1,63}\\.)+[A-Za-z]{2,24}$';
const reportEmail = { type: ['string', 'null'], maxLength: 254, pattern: LAW_CONTROL_REPORT_EMAIL_PATTERN };
const controlReportConfig = {
  type: ['object', 'null'], additionalProperties: false, required: ['recipient', 'day', 'columns'], properties: {
    recipient: customText(120), email: reportEmail, day: { type: ['integer', 'null'], minimum: 1, maximum: 28 },
    columns: { type: 'array', minItems: 1, maxItems: LAW_CONTROL_LIST_MAX_FIELDS + LAW_CONTROL_REPORT_COLUMNS.length, uniqueItems: true, items: { type: 'string', pattern: '^[a-z0-9]{3,8}$' } } },
};
const controlListFieldInput = {
  type: 'object', additionalProperties: false, required: ['label', 'type'],
  properties: {
    /** Coluna que já existe; sem id, é nova. O tipo de uma coluna gravada não muda. */
    id: { type: 'string', pattern: '^[a-z0-9]{8}$' }, label: customText(60), type: { type: 'string', enum: LAW_CONTROL_LIST_FIELD_TYPES },
    options: { type: 'array', maxItems: 20, items: customText(60) },
  },
};
export const lawControlListInputSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'description', 'source', 'reviewDays', 'alertDays', 'fields', 'closeReasons'],
  properties: {
    name: customText(80), description: nullableOf(customText(300)), source: { type: 'string', enum: ['manual', 'custody'] },
    /** Tipo duplo, e não anyOf: com a conversão de tipos do Fastify, o zero viraria nulo em vez de ser recusado. */
    reviewDays: { type: ['integer', 'null'], minimum: 1, maximum: 3650 }, alertDays: { type: ['integer', 'null'], minimum: 0, maximum: 365 },
    fields: { type: 'array', maxItems: LAW_CONTROL_LIST_MAX_FIELDS, items: controlListFieldInput },
    closeReasons: { type: 'array', maxItems: 12, items: customText(80) },
    reviewSector: { type: ['object', 'null'], additionalProperties: false, required: ['spaceId', 'id'], properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 }, id: { type: 'string', minLength: 1, maxLength: 64 } } },
    report: controlReportConfig,
  },
};
export const lawControlListSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'name', 'description', 'source', 'reviewDays', 'alertDays', 'reviewSector', 'report', 'fields', 'closeReasons', 'archived', 'counts'],
  properties: {
    id: { type: 'string' }, name: { type: 'string' }, description: nullableOf({ type: 'string' }), source: { type: 'string', enum: ['manual', 'custody'] },
    reviewDays: nullableOf({ type: 'integer' }), alertDays: nullableOf({ type: 'integer' }),
    reviewSector: nullableOf({ type: 'object', additionalProperties: false, required: ['spaceId', 'id', 'name'], properties: { spaceId: { type: 'string' }, id: { type: 'string' }, name: { type: 'string' } } }),
    report: controlReportConfig,
    fields: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'label', 'type', 'options'], properties: {
      id: { type: 'string' }, label: { type: 'string' }, type: { type: 'string', enum: LAW_CONTROL_LIST_FIELD_TYPES }, options: { type: 'array', items: { type: 'string' } } } } },
    closeReasons: { type: 'array', items: { type: 'string' } }, archived: { type: 'boolean' },
    /** Só o que o perfil pode ver. */
    counts: { type: 'object', additionalProperties: false, required: ['active', 'overdue', 'upcoming'], properties: {
      active: { type: 'integer' }, overdue: { type: 'integer' }, upcoming: { type: 'integer' } } },
  },
};
export const lawControlListsSchema = { type: 'object', additionalProperties: false, required: ['lists'], properties: { lists: { type: 'array', items: lawControlListSchema } } };
const controlListValuesSchema = { type: 'object', maxProperties: LAW_CONTROL_LIST_MAX_FIELDS, propertyNames: { pattern: '^[a-z0-9]{8}$' },
  additionalProperties: { type: ['string', 'boolean', 'null'], maxLength: 200 } };
export const lawControlListRecordInputSchema = {
  type: 'object', additionalProperties: false, required: ['cnj', 'personId', 'baseOn', 'reason', 'values'],
  properties: { cnj: { type: 'string', minLength: 1, maxLength: 25 }, personId: { type: 'string', minLength: 1, maxLength: 64 }, baseOn: civilDateSchema,
    reason: customText(200), values: controlListValuesSchema },
};
export const lawControlListRecordUpdateSchema = {
  type: 'object', additionalProperties: false, minProperties: 1, properties: { baseOn: civilDateSchema, values: controlListValuesSchema },
};
export const lawControlListRecordCloseSchema = {
  type: 'object', additionalProperties: false, required: ['closedOn', 'reason'], properties: { closedOn: civilDateSchema, reason: customText(80) },
};
export const lawControlReportInputSchema = { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: { from: civilDateSchema, to: civilDateSchema } };
export const lawControlReportApprovalSchema = { type: 'object', additionalProperties: false, required: ['pdfHash'], properties: { pdfHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  /** O que a tela mostrou a quem aprovou: se a aprovação envia o e-mail. Ausente: não envia. */
  send: { type: 'boolean' } } };
export const lawControlReportSendSchema = { type: 'object', additionalProperties: false, required: ['pdfHash'], properties: { pdfHash: { type: 'string', pattern: '^[0-9a-f]{64}$' } } };
export const lawControlReportReturnSchema = { type: 'object', additionalProperties: false, required: ['reason'], properties: { reason: customText(300) } };
export const lawControlReportSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'from', 'to', 'monthly', 'version', 'rectifies', 'status', 'latest', 'outdated', 'recipient', 'columns', 'records', 'restricted', 'pdfHash', 'preparedBy', 'preparedAt', 'decidedBy', 'decidedAt', 'returnReason', 'documents', 'email', 'delivery', 'expiredAt'],
  properties: {
    id: { type: 'string' }, from: civilDateSchema, to: civilDateSchema, monthly: { type: 'boolean' }, version: { type: 'integer' }, rectifies: nullableOf({ type: 'integer' }),
    status: { type: 'string', enum: ['pending', 'returned', 'replaced', 'approved'] }, latest: { type: 'boolean' }, outdated: { type: 'boolean' }, recipient: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } },
    records: { type: 'integer' }, restricted: { type: 'integer' }, pdfHash: nullableOf({ type: 'string' }), preparedBy: { type: 'string' }, preparedAt: { type: 'string', format: 'date-time' },
    decidedBy: nullableOf({ type: 'string' }), decidedAt: nullableOf({ type: 'string', format: 'date-time' }), returnReason: nullableOf({ type: 'string' }),
    documents: { type: 'boolean' }, email: nullableOf({ type: 'string' }), expiredAt: nullableOf({ type: 'string', format: 'date-time' }),
    delivery: nullableOf({ type: 'object', additionalProperties: false, required: ['status', 'sentAt', 'code'], properties: {
      status: { type: 'string', enum: ['queued', 'sending', 'sent', 'failed', 'unknown'] }, sentAt: nullableOf({ type: 'string', format: 'date-time' }), code: nullableOf({ type: 'string' }) } }),
  },
};
export const lawControlReportsSchema = { type: 'object', additionalProperties: false, required: ['today', 'sender', 'headerMissing', 'reports'], properties: { today: civilDateSchema, sender: nullableOf({ type: 'string' }),
  /** Dados da unidade que faltam no cabeçalho do PDF. */
  headerMissing: { type: 'array', items: { type: 'string' } }, reports: { type: 'array', items: lawControlReportSchema } } };
export const lawControlListRecordRenewSchema = { type: 'object', additionalProperties: false, required: ['decidedOn'], properties: { decidedOn: civilDateSchema } };
/** As propriedades ficam fora da condição, como em lawControlEntrySchema. */
export const lawControlReviewDecisionSchema = {
  type: 'object', additionalProperties: false, required: ['outcome', 'decidedOn'],
  properties: { outcome: { type: 'string', enum: ['renewed', 'closed'] }, decidedOn: civilDateSchema, reason: customText(80) },
  if: { properties: { outcome: { const: 'closed' } } }, then: { required: ['reason'] }, else: { not: { required: ['reason'] } },
};
export const lawControlReviewPreviewSchema = { type: 'object', additionalProperties: false, required: ['review'], properties: { review: nullableOf({
  type: 'object', additionalProperties: false, required: ['list', 'kind', 'cnj', 'personName', 'baseOn', 'nextReviewOn', 'today', 'reasons', 'allowed'], properties: {
    list: { type: 'object', additionalProperties: false, required: ['name', 'reviewDays'], properties: { name: { type: 'string' }, reviewDays: nullableOf({ type: 'integer' }) } },
    kind: { type: 'string', enum: ['record', 'custody'] }, cnj: { type: 'string' }, personName: nullableOf({ type: 'string' }), baseOn: civilDateSchema, nextReviewOn: nullableOf(civilDateSchema), today: civilDateSchema,
    reasons: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['code', 'label'], properties: { code: { type: 'string' }, label: { type: 'string' } } } }, allowed: { type: 'boolean' },
    /** O que a tarefa revisa passou para um processo ligado que o perfil não abre. */
    restricted: { type: 'boolean' },
  } }) } };
export const lawControlListRecordSchema = {
  type: 'object', additionalProperties: false,
  required: ['id', 'cnj', 'personId', 'personName', 'baseOn', 'nextReviewOn', 'reason', 'values', 'closedOn', 'closeReason'],
  properties: {
    id: { type: 'string' }, cnj: { type: 'string' }, personId: { type: 'string' }, personName: { type: 'string' }, baseOn: civilDateSchema,
    nextReviewOn: nullableOf(civilDateSchema), reason: { type: 'string' }, values: { type: 'object', additionalProperties: { type: ['string', 'boolean', 'null'] } },
    closedOn: nullableOf(civilDateSchema), closeReason: nullableOf({ type: 'string' }), reviewTaskId: nullableOf({ type: 'string' }), reviewBy: nullableOf(civilDateSchema),
  },
};
export const lawControlListDetaineeSchema = {
  type: 'object', additionalProperties: false, required: ['personId', 'personName', 'birthDate', 'detainedSince', 'processes', 'external', 'restrictedActive', 'nextReviewOn'],
  properties: {
    personId: { type: 'string' }, personName: { type: 'string' }, birthDate: nullableOf(civilDateSchema), detainedSince: nullableOf(civilDateSchema),
    processes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['cnj', 'situation', 'type', 'startedOn', 'facility', 'nextReviewOn', 'reviewTaskId', 'reviewBy', 'charges', 'startType', 'lastDecision'], properties: {
      cnj: { type: 'string' }, situation: { type: 'string', enum: ['detained', 'released'] }, type: nullableOf({ type: 'string', enum: LAW_CUSTODY_TYPES }),
      startedOn: nullableOf(civilDateSchema), facility: nullableOf({ type: 'string' }), nextReviewOn: nullableOf(civilDateSchema), reviewTaskId: nullableOf({ type: 'string' }), reviewBy: nullableOf(civilDateSchema),
      startType: nullableOf({ type: 'string', enum: LAW_CUSTODY_TYPES }), lastDecision: nullableOf({ type: 'object', additionalProperties: false, required: ['kind', 'on'], properties: { kind: { type: 'string', enum: LAW_CUSTODY_EVENT_KINDS }, on: civilDateSchema } }),
      charges: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'reference', 'receivedOn', 'stage', 'expectedSentenceOn', 'sentenceKind', 'sentenceOn', 'appliedDays', 'fineOnly', 'regime', 'prescriptionOn'], properties: {
        title: { type: 'string' }, reference: { type: 'string' }, receivedOn: nullableOf(civilDateSchema), stage: nullableOf({ type: 'string' }), expectedSentenceOn: nullableOf(civilDateSchema), sentenceKind: nullableOf({ type: 'string' }),
        sentenceOn: nullableOf(civilDateSchema), appliedDays: nullableOf({ type: 'integer' }), fineOnly: { type: 'boolean' }, regime: nullableOf({ type: 'string' }), prescriptionOn: nullableOf(civilDateSchema) } } } } } },
    external: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['process', 'court', 'type', 'startedOn', 'facility', 'checkedOn'], properties: {
      startedOn: civilDateSchema, facility: nullableOf({ type: 'string' }),
      process: nullableOf({ type: 'string' }), court: { type: 'string' }, type: { type: 'string', enum: LAW_CUSTODY_TYPES }, checkedOn: civilDateSchema } } },
    restrictedActive: { type: 'boolean' }, nextReviewOn: nullableOf(civilDateSchema),
  },
};
/** As propriedades ficam fora das alternativas: o Fastify retira o que a primeira não conhece, e a segunda nunca seria aceita. */
export const lawControlEntrySchema = {
  type: 'object', additionalProperties: false,
  properties: {
    personIds: { type: 'array', minItems: 1, maxItems: 50, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 64 } }, baseOn: civilDateSchema, values: controlListValuesSchema,
    skipReason: customText(200),
  },
  oneOf: [{ required: ['personIds', 'baseOn', 'values'] }, { required: ['skipReason'] }],
};
export const lawControlEntryPreviewSchema = { type: 'object', additionalProperties: false, required: ['control'], properties: { control: nullableOf({
  type: 'object', additionalProperties: false, required: ['list', 'entered', 'today', 'cnj', 'people'], properties: {
    list: { type: 'object', additionalProperties: false, required: ['id', 'name', 'reviewDays', 'fields'], properties: {
      id: { type: 'string' }, name: { type: 'string' }, reviewDays: lawControlListSchema.properties.reviewDays, fields: lawControlListSchema.properties.fields } },
    entered: { type: 'boolean' }, today: civilDateSchema, cnj: { type: 'string' },
    people: nullableOf({ type: 'array', items: { type: 'object', additionalProperties: false, required: ['personId', 'fullName', 'role', 'active'], properties: {
      personId: { type: 'string' }, fullName: { type: 'string' }, role: { type: 'string' }, roleLabel: { type: 'string' }, active: { type: 'boolean' } } } }),
  } }) } };
export const lawProcessControlRecordsSchema = { type: 'object', additionalProperties: false, required: ['today', 'records'], properties: { today: civilDateSchema, records: { type: 'array', items: {
  type: 'object', additionalProperties: false, required: ['id', 'listId', 'list', 'archived', 'personName', 'baseOn', 'nextReviewOn', 'closedOn', 'closeReason'], properties: {
    id: { type: 'string' }, listId: { type: 'string' }, list: { type: 'string' }, archived: { type: 'boolean' }, personName: { type: 'string' }, baseOn: civilDateSchema,
    nextReviewOn: nullableOf(civilDateSchema), closedOn: nullableOf(civilDateSchema), closeReason: nullableOf({ type: 'string' }) } } } } };
const controlListPage = (item) => ({ type: 'object', additionalProperties: false, required: ['list', 'total', 'page', 'pageSize', 'today', 'items'], properties: {
  list: lawControlListSchema, total: { type: 'integer' }, page: { type: 'integer' }, pageSize: { type: 'integer' }, today: civilDateSchema, items: { type: 'array', items: item } } });
export const lawControlListRecordsSchema = controlListPage(lawControlListRecordSchema);
export const lawControlListDetaineesSchema = controlListPage(lawControlListDetaineeSchema);
export const lawControlListHistorySchema = { type: 'object', additionalProperties: false, required: ['events'], properties: { events: { type: 'array', items: {
  type: 'object', additionalProperties: false, required: ['id', 'action', 'actor', 'at', 'changes'], properties: {
    id: { type: 'string' }, action: { type: 'string', enum: ['included', 'updated', 'renewed', 'closed'] }, actor: { type: 'string' }, at: { type: 'string', format: 'date-time' },
    changes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'before', 'after'], properties: {
      label: { type: 'string' }, before: nullableOf({ type: 'string' }), after: nullableOf({ type: 'string' }) } } } } } } } };

/** Servidor na tela: nome e último sobrenome, em duas palavras (Jorge, 24 e 31/12/2026). Assinatura e documento seguem com o nome inteiro. */
export function lawShortName(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  return words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : words.join(' ');
}
