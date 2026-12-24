import type { LawSession } from '@fokus/auth';
import type { LawExpeditionTemplateDraft, LawExpeditionTemplateDraftContent } from '@fokus/contracts';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { recordAudit } from './audit-log.js';
import { ExpeditionTemplateNotFoundError, ExpeditionWorkspaceNotFoundError } from './expedition-errors.js';
import { registerDomainErrors } from './http-errors.js';
import { lawContext } from './permission-gate.js';

export class TemplateDraftConflictError extends Error {}

/** Rascunhos de modelo de expedição. Um modelo publicado tem no máximo um; nada é conferido até publicar. */
export class TemplateDraftService {
  constructor(private readonly pool: Pool) {}

  async list(session: LawSession, spaceId: string): Promise<LawExpeditionTemplateDraft[]> {
    const [rows] = await this.pool.execute<Array<RowDataPacket & { id: string; templateId: string | null; content: LawExpeditionTemplateDraftContent; updatedAt: Date }>>(`SELECT draft_id AS id,
        template_id AS templateId, content, updated_at AS updatedAt FROM law_expedition_template_drafts
      WHERE organization_id = ? AND unit_id = ? AND space_id = ? ORDER BY updated_at DESC, draft_id`, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    return rows.map((row) => ({ id: row.id, templateId: row.templateId, content: row.content, updatedAt: new Date(row.updatedAt).toISOString() }));
  }

  async save(session: LawSession, spaceId: string, draftId: string, templateId: string | null, content: LawExpeditionTemplateDraftContent): Promise<void> {
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const [spaces] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND status = 'active' LIMIT 1`, scope);
    if (!spaces.length) throw new ExpeditionWorkspaceNotFoundError();
    if (templateId) {
      const [templates] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_templates WHERE organization_id = ? AND unit_id = ? AND space_id = ?
        AND template_id = ? AND status = 'active' LIMIT 1`, [...scope, templateId]);
      if (!templates.length) throw new ExpeditionTemplateNotFoundError();
    }
    // Outro rascunho do mesmo modelo, aberto em outra aba ou por outra pessoa, não é trocado em silêncio.
    const [others] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_template_drafts WHERE organization_id = ? AND unit_id = ? AND space_id = ?
      AND ((template_id = ? AND draft_id <> ?) OR (draft_id = ? AND NOT template_id <=> ?)) LIMIT 1`, [...scope, templateId, draftId, draftId, templateId]);
    if (others.length) throw new TemplateDraftConflictError();
    await this.pool.execute(`INSERT INTO law_expedition_template_drafts (organization_id, unit_id, space_id, draft_id, template_id, content, updated_by_issuer, updated_by_subject)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), updated_by_issuer = VALUES(updated_by_issuer), updated_by_subject = VALUES(updated_by_subject)`,
    [...scope, draftId, templateId, JSON.stringify(content), session.issuer, session.subject]);
  }

  async discard(session: LawSession, spaceId: string, draftId: string): Promise<void> {
    await this.pool.execute('DELETE FROM law_expedition_template_drafts WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND draft_id = ?',
      [session.tenant.organizationId, session.tenant.unitId, spaceId, draftId]);
    await recordAudit(this.pool, session, { action: 'work.expedition_template.draft_discarded', resourceType: 'expedition_template', resourceId: draftId, data: { spaceId } });
  }
}

const space = { spaceId: { type: 'string', minLength: 1, maxLength: 64 } } as const;
const draftParams = { type: 'object', additionalProperties: false, required: ['spaceId', 'draftId'], properties: { ...space, draftId: { type: 'string', format: 'uuid' } } } as const;
const text = (maxLength: number) => ({ type: 'string', maxLength });
const contentSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'tasks', 'questions'], properties: {
    name: text(160), act: text(120),
    minimumPriority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent', 'critical'] }, overdueDaysPerLevel: { type: 'integer', minimum: 1, maximum: 90 },
    tasks: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['title', 'dueInDays'], properties: {
      title: text(500), dueInDays: { type: 'integer', minimum: 0, maximum: 3650 }, taskModelId: { type: 'string', format: 'uuid' },
      entry: { type: 'string', enum: ['always', 'optional', 'conditional'] }, startsWithPrevious: { type: 'boolean' },
      conditions: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['question', 'option'], properties: {
        question: { type: 'integer', minimum: 1, maximum: 20 }, option: { type: 'integer', minimum: 1, maximum: 10 }, join: { type: 'string', enum: ['and', 'or'] } } } },
    } } },
    questions: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['text', 'options'], properties: {
      text: text(200), options: { type: 'array', maxItems: 10, items: text(80) } } } },
  },
} as const;

export function registerTemplateDraftRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new TemplateDraftService(pool);
  registerDomainErrors(app, [[TemplateDraftConflictError, 409, 'template_draft_conflict']]);
  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-template-drafts', {
    schema: { params: { type: 'object', additionalProperties: false, required: ['spaceId'], properties: space } }, config: { permission: 'work.catalog.manage' },
  }, async (request) => service.list(lawContext(request).session, request.params.spaceId));
  app.put<{ Params: { spaceId: string; draftId: string }; Body: { templateId: string | null; content: LawExpeditionTemplateDraftContent } }>('/workspaces/:spaceId/expedition-template-drafts/:draftId', {
    schema: { params: draftParams, body: { type: 'object', additionalProperties: false, required: ['templateId', 'content'], properties: {
      templateId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] }, content: contentSchema } } }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.save(lawContext(request).session, request.params.spaceId, request.params.draftId, request.body.templateId, request.body.content);
    return reply.code(204).send();
  });
  app.delete<{ Params: { spaceId: string; draftId: string } }>('/workspaces/:spaceId/expedition-template-drafts/:draftId', {
    schema: { params: draftParams }, config: { permission: 'work.catalog.manage' },
  }, async (request, reply) => {
    await service.discard(lawContext(request).session, request.params.spaceId, request.params.draftId);
    return reply.code(204).send();
  });
}
