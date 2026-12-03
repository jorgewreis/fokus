export const healthResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'service'],
  properties: {
    status: { type: 'string', const: 'ok' },
    service: { type: 'string', const: 'law-api' },
  },
};

export const WORK_ITEM_CONFIDENTIALITY_LEVELS = Object.freeze([0, 1, 2, 3, 4, 5]);
export const WORK_ITEM_FIELD_TYPES = Object.freeze([
  'text', 'integer', 'decimal', 'date', 'boolean', 'single_select', 'multi_select',
]);
export const WORKFLOW_STAGE_CATEGORIES = Object.freeze(['open', 'active', 'completed', 'cancelled']);

export const lawWorkItemCustomFieldValueSchema = {
  oneOf: [
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'text' }, value: { type: 'string' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'integer' }, value: { type: 'integer' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'decimal' }, value: { type: 'number' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'date' }, value: { type: 'string', format: 'date' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'boolean' }, value: { type: 'boolean' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'single_select' }, value: { type: 'string' } } },
    { type: 'object', additionalProperties: false, required: ['fieldId', 'fieldType', 'value'], properties: { fieldId: { type: 'string', minLength: 1, maxLength: 64 }, fieldType: { const: 'multi_select' }, value: { type: 'array', items: { type: 'string' } } } },
  ],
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
    customFieldValues: { type: 'array', items: lawWorkItemCustomFieldValueSchema },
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
    'parentId', 'title', 'confidentialityLevel', 'assignee', 'dueAt', 'customFieldValues',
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
  if (value.customFieldValues !== undefined && (!Array.isArray(value.customFieldValues)
    || !value.customFieldValues.every(isWorkItemCustomFieldValue))) return false;
  return true;
};

export const isLawTaskWorkItem = (value) => isLawWorkItem(value)
  && value.typeCode === 'task' && value.assignee !== null && value.dueAt !== null;

export const isWorkItemCustomFieldValue = (value) => {
  if (!isRecord(value) || !nonEmptyString(value.fieldId, 64)
    || !WORK_ITEM_FIELD_TYPES.includes(value.fieldType)) return false;
  if (Object.keys(value).some((key) => !['fieldId', 'fieldType', 'value'].includes(key))) return false;
  switch (value.fieldType) {
    case 'text':
    case 'single_select':
      return typeof value.value === 'string';
    case 'date':
      return isCalendarDate(value.value);
    case 'integer':
      return Number.isSafeInteger(value.value);
    case 'decimal':
      return typeof value.value === 'number' && Number.isFinite(value.value);
    case 'boolean':
      return typeof value.value === 'boolean';
    case 'multi_select':
      return Array.isArray(value.value) && value.value.every((item) => typeof item === 'string');
    default:
      return false;
  }
};

/** A code-level preset only; applying it to a unit requires an explicit provisioning action. */
export const expeditionWorkspacePreset = deepFreeze({
  code: 'gestao-expedicoes',
  name: 'Gestão de Expedições',
  version: 1,
  workflow: {
    code: 'ciclo-operacional',
    name: 'Ciclo operacional',
    stages: [
      { code: 'todo', name: 'A fazer', category: 'open', terminal: false },
      { code: 'in_progress', name: 'Em andamento', category: 'active', terminal: false },
      { code: 'done', name: 'Concluída', category: 'completed', terminal: true },
    ],
    transitions: [
      { code: 'start', fromStageCode: 'todo', toStageCode: 'in_progress' },
      { code: 'complete', fromStageCode: 'in_progress', toStageCode: 'done' },
    ],
  },
  itemTypes: [
    {
      code: 'task', name: 'Tarefa', workflowCode: 'ciclo-operacional',
      requiresAssignee: true, requiresDueDate: true, completionPolicy: 'manual',
    },
    {
      code: 'determination', name: 'Determinação', workflowCode: 'ciclo-operacional',
      requiresAssignee: false, requiresDueDate: false, completionPolicy: 'manual',
    },
    {
      code: 'expedition', name: 'Expedição', workflowCode: 'ciclo-operacional',
      requiresAssignee: false, requiresDueDate: false,
      completionPolicy: 'all_children_of_type_terminal', completionChildTypeCode: 'task',
    },
  ],
  hierarchy: [
    {
      parentTypeCode: 'expedition', childTypeCode: 'determination', relationshipCode: 'contains_determination',
      minChildren: 1, maxChildren: 1,
    },
    {
      parentTypeCode: 'expedition', childTypeCode: 'task', relationshipCode: 'contains_task',
      minChildren: 1, maxChildren: null,
    },
  ],
  boards: [
    { code: 'backlog', name: 'Backlog', kind: 'backlog' },
    { code: 'operational-board', name: 'Quadro operacional', kind: 'kanban', columns: ['todo', 'in_progress', 'done'] },
  ],
  customFields: [],
});
