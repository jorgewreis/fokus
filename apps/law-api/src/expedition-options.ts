import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import { registerDomainErrors, type DomainErrorMapping } from './http-errors.js';
import { lawContext } from './permission-gate.js';

export type ExpeditionOptionKind = 'origin';
export interface ExpeditionOptions { origins: string[] }

export class ExpeditionOptionsInvalidError extends Error {}
export class ExpeditionOptionsSpaceNotFoundError extends Error {}

/** Listas iniciais do espaço, na ordem aprovada. Gravadas na primeira leitura de um espaço que ainda não tem lista. */
export const DEFAULT_ORIGINS = ['Despacho', 'Decisão', 'Audiência', 'Petição', 'Ofício', 'Interno da unidade'] as const;

const MAX_OPTIONS = 100;
const MAX_LABEL = 120;

export function validateOptions(options: readonly string[]): void {
  if (options.length < 1 || options.length > MAX_OPTIONS) throw new ExpeditionOptionsInvalidError();
  const seen = new Set<string>();
  for (const label of options) {
    const key = label.toLocaleLowerCase('pt-BR');
    if (!label.trim() || label !== label.trim().replace(/\s+/g, ' ') || label.length > MAX_LABEL || seen.has(key)) throw new ExpeditionOptionsInvalidError();
    seen.add(key);
  }
}

export class ExpeditionOptionService {
  constructor(private readonly pool: Pool) {}

  private async requireSpace(session: LawSession, spaceId: string): Promise<void> {
    const [spaces] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_work_spaces WHERE organization_id = ? AND unit_id = ?
      AND space_id = ? AND status = 'active' LIMIT 1`, [session.tenant.organizationId, session.tenant.unitId, spaceId]);
    if (!spaces.length) throw new ExpeditionOptionsSpaceNotFoundError();
  }

  async list(session: LawSession, spaceId: string): Promise<ExpeditionOptions> {
    await this.requireSpace(session, spaceId);
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    for (const [kind, defaults] of [['origin', DEFAULT_ORIGINS]] as const) {
      const [existing] = await this.pool.execute<RowDataPacket[]>(`SELECT 1 FROM law_expedition_options
        WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND kind = ? LIMIT 1`, [...scope, kind]);
      if (existing.length) continue;
      // Duas leituras ao mesmo tempo gravam a mesma lista; a chave primária faz a segunda ser ignorada.
      for (const [index, label] of defaults.entries()) {
        await this.pool.execute(`INSERT IGNORE INTO law_expedition_options (organization_id, unit_id, space_id, kind, position, label)
          VALUES (?, ?, ?, ?, ?, ?)`, [...scope, kind, index + 1, label]);
      }
    }
    const [rows] = await this.pool.execute<Array<RowDataPacket & { kind: ExpeditionOptionKind; label: string }>>(`SELECT kind, label
      FROM law_expedition_options WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND kind = 'origin' ORDER BY position`, scope);
    return { origins: rows.map((row) => row.label) };
  }

  /** Troca a lista inteira, na ordem dada: incluir, alterar e excluir chegam como a nova lista. */
  async replace(session: LawSession, spaceId: string, kind: ExpeditionOptionKind, options: readonly string[]): Promise<ExpeditionOptions> {
    validateOptions(options);
    await this.requireSpace(session, spaceId);
    const scope = [session.tenant.organizationId, session.tenant.unitId, spaceId];
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(`DELETE FROM law_expedition_options WHERE organization_id = ? AND unit_id = ? AND space_id = ? AND kind = ?`, [...scope, kind]);
      for (const [index, label] of options.entries()) {
        await connection.execute(`INSERT INTO law_expedition_options (organization_id, unit_id, space_id, kind, position, label)
          VALUES (?, ?, ?, ?, ?, ?)`, [...scope, kind, index + 1, label]);
      }
      await connection.execute(`INSERT INTO law_audit_events
        (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data)
        VALUES (?, ?, ?, ?, ?, 'work.expedition_options.replaced', 'work_space', ?, ?)`, [randomUUID(), session.tenant.organizationId,
        session.tenant.unitId, session.issuer, session.subject, spaceId, JSON.stringify({ kind, options })]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    return this.list(session, spaceId);
  }
}

const params = {
  type: 'object', additionalProperties: false, required: ['spaceId'],
  properties: { spaceId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

/** Erros do serviço de listas; o espaço ausente responde como nos demais módulos de trabalho. */
export const expeditionOptionErrors: readonly DomainErrorMapping[] = [
  [ExpeditionOptionsInvalidError, 422, 'invalid_expedition_options'],
  [ExpeditionOptionsSpaceNotFoundError, 404, 'workspace_not_found'],
];

export function registerExpeditionOptionRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new ExpeditionOptionService(pool);
  registerDomainErrors(app, expeditionOptionErrors);

  app.get<{ Params: { spaceId: string } }>('/workspaces/:spaceId/expedition-options', { schema: { params }, config: { permission: 'work.read' } },
    async (request) => service.list(lawContext(request).session, request.params.spaceId));

  app.put<{ Params: { spaceId: string; kind: ExpeditionOptionKind }; Body: { options: string[] } }>('/workspaces/:spaceId/expedition-options/:kind', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['spaceId', 'kind'], properties: {
        spaceId: { type: 'string', minLength: 1, maxLength: 64 }, kind: { type: 'string', enum: ['origin'] } } },
      body: { type: 'object', additionalProperties: false, required: ['options'], properties: {
        options: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 120 } } } },
    },
    config: { permission: 'work.catalog.manage' },
  }, async (request) => service.replace(lawContext(request).session, request.params.spaceId, request.params.kind, request.body.options));
}
