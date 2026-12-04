import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import {
  expeditionWorkspacePreset,
  EXPEDITION_PRIORITIES,
  lawExpeditionRegistrationSchema,
  initialTaskCatalogPreset,
  TASK_ASSIGNMENT_MODES,
  isLawWorkItem,
  isLawTaskWorkItem,
  lawWorkItemSchema,
  lawTaskWorkItemSchema,
  isWorkItemConfidentialityLevel,
  isWorkItemCustomFieldValue,
} from '@fokus/contracts';

const validItem = {
  organizationId: 'synthetic-org-a',
  unitId: 'synthetic-unit-a',
  spaceId: 'space-a',
  id: 'item-a',
  typeId: 'task-type',
  typeCode: 'task',
  workflowId: 'workflow-a',
  stageId: 'stage-open',
  parentId: 'item-parent',
  title: 'Conferência sintética',
  confidentialityLevel: 2,
  assignee: { issuer: 'https://fokuscloud.example', subject: 'synthetic-user-a' },
  dueAt: '2026-12-10T12:00:00.000Z',
};

describe('work management schema and contracts', () => {
  it('accepts tenant-scoped work items only with valid per-item confidentiality', () => {
    assert.equal(isLawWorkItem(validItem), true);
    assert.equal(isLawTaskWorkItem(validItem), true);
    for (const level of [0, 1, 2, 3, 4, 5]) assert.equal(isWorkItemConfidentialityLevel(level), true);
    const missingTypeCode: Record<string, unknown> = { ...validItem };
    delete missingTypeCode.typeCode;
    assert.equal(isLawWorkItem(missingTypeCode), false);
    assert.equal(isLawWorkItem({ ...validItem, typeCode: null }), false);
    assert.equal(isLawWorkItem({ ...validItem, typeCode: ['task'] }), false);
    assert.equal(isLawWorkItem({ ...validItem, confidentialityLevel: 6 }), false);
    assert.equal(isLawWorkItem({ ...validItem, unitId: '' }), false);
    assert.equal(isLawWorkItem({ ...validItem, assignee: { subject: 'synthetic-user-a' } }), false);
    assert.equal(isLawTaskWorkItem({ ...validItem, assignee: null }), false);
    assert.equal(isLawTaskWorkItem({ ...validItem, dueAt: null }), false);
    assert.equal(isLawWorkItem({ ...validItem, dueAt: 'not-a-date' }), false);
    assert.equal(isLawWorkItem({ ...validItem, attachedDocument: 'not allowed in this contract' }), false);
    assert.equal(isLawWorkItem({ ...validItem, customFieldValues: [
      { fieldId: 'field-a', fieldType: 'integer', value: 3 },
    ] }), true);
    assert.equal(isLawWorkItem({ ...validItem, customFieldValues: [
      { fieldId: 'field-a', fieldType: 'integer', value: '3' },
    ] }), false);
  });

  it('validates custom field values against their configured field type', () => {
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'integer', value: 3 }), true);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'integer', value: 3.1 }), false);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'date', value: '2026-02-28' }), true);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'date', value: '2026-02-31' }), false);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'multi_select', value: ['a', 'b'] }), true);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'multi_select', value: ['a', 2] }), false);
    assert.equal(isWorkItemCustomFieldValue({ fieldId: 'field-a', fieldType: 'text', value: 'x', extra: true }), false);
  });

  it('exposes a Fastify-compatible strict JSON schema for work items', async () => {
    const app = Fastify();
    app.post('/items', { schema: { body: lawWorkItemSchema } }, async (request) => request.body);
    app.post('/tasks', { schema: { body: lawTaskWorkItemSchema } }, async (request) => request.body);
    await app.ready();
    try {
      assert.equal((await app.inject({ method: 'POST', url: '/items', payload: validItem })).statusCode, 200);
      assert.equal((await app.inject({
        method: 'POST', url: '/items',
        payload: { ...validItem, customFieldValues: [{ fieldId: 'field-a', fieldType: 'integer', value: 3 }] },
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: 'POST', url: '/items',
        payload: { ...validItem, customFieldValues: [{ fieldId: 'field-a', fieldType: 'integer', value: 'not-an-integer' }] },
      })).statusCode, 400);
      assert.equal((await app.inject({
        method: 'POST', url: '/items', payload: { ...validItem, confidentialityLevel: 6 },
      })).statusCode, 400);
      const extraProperty = await app.inject({
        method: 'POST', url: '/items', payload: { ...validItem, extra: 'rejected' },
      });
      assert.equal(extraProperty.statusCode, 200);
      assert.equal('extra' in extraProperty.json(), false);
      assert.equal((await app.inject({
        method: 'POST', url: '/tasks', payload: { ...validItem, assignee: null },
      })).statusCode, 400);
      assert.equal((await app.inject({
        method: 'POST', url: '/tasks', payload: { ...validItem, dueAt: null },
      })).statusCode, 400);
    } finally {
      await app.close();
    }
  });

  it('describes the first expedition workspace without provisioning tenant data', () => {
    const expedition = expeditionWorkspacePreset.itemTypes.find((type) => type.code === 'expedition')!;
    const task = expeditionWorkspacePreset.itemTypes.find((type) => type.code === 'task')!;
    const determination = expeditionWorkspacePreset.itemTypes.find((type) => type.code === 'determination')!;
    assert.deepEqual(expeditionWorkspacePreset.hierarchy, [
      {
        parentTypeCode: 'expedition', childTypeCode: 'determination', relationshipCode: 'contains_determination',
        minChildren: 1, maxChildren: 1,
      },
      {
        parentTypeCode: 'expedition', childTypeCode: 'task', relationshipCode: 'contains_task',
        minChildren: 1, maxChildren: null,
      },
    ]);
    assert.equal(expedition.completionPolicy, 'all_children_of_type_terminal');
    assert.equal(expedition.completionChildTypeCode, 'task');
    assert.equal(task.requiresAssignee, true);
    assert.equal(task.requiresDueDate, true);
    assert.equal(task.defaultAssignmentMode, 'rule');
    assert.equal(determination.completionPolicy, 'manual');
    assert.ok(expeditionWorkspacePreset.workflow.stages.some((stage) => stage.terminal));
    assert.deepEqual(expeditionWorkspacePreset.workflow.stages.map((stage) => stage.code), [
      'pending', 'in_progress', 'awaiting_signature', 'completed', 'cancelled',
    ]);
    assert.deepEqual(expeditionWorkspacePreset.workflow.transitions.map((transition) => transition.code), [
      'start', 'complete-pending', 'complete-active', 'cancel-pending', 'cancel-active',
      'request-signature-pending', 'request-signature', 'return-signature', 'sign', 'cancel-signature',
    ]);
    assert.equal(expeditionWorkspacePreset.boards.some((board) => board.kind === 'backlog'), true);
    assert.deepEqual(expeditionWorkspacePreset.boards.find((board) => board.kind === 'kanban')!.columns,
      ['pending', 'in_progress', 'awaiting_signature', 'completed']);
    assert.deepEqual(TASK_ASSIGNMENT_MODES, ['manual', 'rule', 'lottery', 'self_claim']);
  });

  it('defines a strict expedition registration contract with an approved operational priority vocabulary', async () => {
    expect(EXPEDITION_PRIORITIES).toEqual(['low', 'medium', 'high', 'urgent', 'critical']);
    const app = Fastify();
    app.post('/expeditions', { schema: { body: lawExpeditionRegistrationSchema } }, async (request) => request.body);
    await app.ready();
    try {
      const valid = {
        processCnj: '0000832-36.1997.8.19.0001', origin: 'Audiência', priority: 'high',
        determinationTitle: 'Expedir intimação',
        tasks: [{ title: 'Preparar mandado', assigneeSubject: 'user-a', dueAt: '2027-01-15T12:00:00.000Z' }],
      };
      expect((await app.inject({ method: 'POST', url: '/expeditions', payload: valid })).statusCode).toBe(200);
      expect((await app.inject({ method: 'POST', url: '/expeditions', payload: { ...valid, priority: 'p0' } })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/expeditions', payload: { ...valid, tasks: [] } })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/expeditions', payload: { ...valid, origin: '   ' } })).statusCode).toBe(400);
    } finally { await app.close(); }
  });

  it('defines a controlled initial task catalog with no database seeding side effect', async () => {
    expect(initialTaskCatalogPreset.version).toBe(1);
    expect(initialTaskCatalogPreset.types).toEqual([{
      code: 'task', name: 'Tarefa', workflowCode: 'ciclo-operacional', defaultAssignmentMode: 'rule',
    }]);
    const migration = await readFile(new URL('../database/migrations/005_processes_and_task_catalog.sql', import.meta.url), 'utf8');
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS law_processes/);
    expect(migration).toMatch(/UNIQUE KEY law_processes_cnj \(organization_id, unit_id, cnj_digits\)/);
    expect(migration).toMatch(/confidentiality_level BETWEEN 0 AND 5/);
    expect(migration).toMatch(/default_assignment_mode ENUM\('manual', 'rule', 'lottery', 'self_claim'\)/);
    expect(migration).not.toMatch(/INSERT INTO/i);
  });

  it('keeps every persisted work table scoped by organization and unit', async () => {
    const migration = await readFile(new URL('../database/migrations/002_work_management.sql', import.meta.url), 'utf8');
    const tableBodies = [...migration.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\) ENGINE=InnoDB/g)];
    assert.equal(tableBodies.length, 12);
    for (const [, , body] of tableBodies) {
      assert.match(body!, /organization_id VARCHAR\(64\).*NOT NULL/);
      assert.match(body!, /unit_id VARCHAR\(64\).*NOT NULL/);
      assert.match(body!, /PRIMARY KEY \(organization_id, unit_id/);
    }
    assert.match(migration, /confidentiality_level TINYINT UNSIGNED NOT NULL/);
    assert.match(migration, /confidentiality_level BETWEEN 0 AND 5/);
    assert.match(migration, /REFERENCES law_units \(organization_id, unit_id\)/);
    assert.match(migration, /REFERENCES law_user_unit_assignments \(issuer, subject, organization_id, unit_id\)/);
  });
});
