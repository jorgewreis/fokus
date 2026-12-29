import type { FastifyInstance } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { LawSession } from '@fokus/auth';
import {
  LAW_BETA_RATINGS, LAW_SUGGESTION_KINDS, LAW_SUGGESTION_MODULES, LAW_SUGGESTION_STATUSES, lawSensitiveText, lawSuggestionStatusLabel,
  type LawBetaRating, type LawSuggestion, type LawSuggestionKind, type LawSuggestionModule, type LawSuggestionPage, type LawSuggestionStatus,
} from '@fokus/contracts';
import { AuthorizationDeniedError } from './authorization.js';
import { emit } from './domain-events.js';
import { registerDomainErrors } from './http-errors.js';
import { recordCheckin, replaceBetaUnits, type BetaUnit } from './law-beta.js';
import { lawContext } from './permission-gate.js';
import { CloudUnavailableError, InvitationsUnavailableError, postToCloud, type CloudServiceConfig } from './unit-invitations.js';

/**
 * Sugestões de quem usa o Law (Jorge, 29/12/2026). Tudo fica no Fokus Cloud, onde a equipe responde: o Law envia e consulta em nome da
 * pessoa, pela credencial de serviço, e busca a cada cinco minutos as mudanças que viram aviso no sino. Nada do texto é guardado aqui.
 */
const PATH = '/api/internal/law/suggestions';
const VIEWS = ['todas', 'minhas', 'novidades'] as const;
type Dependencies = { fetch?: typeof fetch; now?: () => Date };

export class SensitiveSuggestionError extends Error {
  constructor(readonly found: string) { super('sensitive_text'); }
}

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Uma resposta fora do combinado conta como Cloud indisponível, em vez de chegar quebrada à tela. */
function toSuggestion(value: unknown): LawSuggestion {
  if (!isRecord(value) || !Number.isSafeInteger(value.id) || typeof value.code !== 'string' || typeof value.title !== 'string' || typeof value.text !== 'string'
    || !oneOf(LAW_SUGGESTION_KINDS, value.kind) || !oneOf(LAW_SUGGESTION_MODULES, value.module) || !oneOf(LAW_SUGGESTION_STATUSES, value.status)
    || typeof value.created_at !== 'string' || typeof value.status_at !== 'string') throw new CloudUnavailableError();
  const original = isRecord(value.original) ? { title: String(value.original.title), text: String(value.original.text) } : null;
  return {
    id: value.id as number, code: value.code, kind: value.kind, module: value.module, status: value.status, title: value.title, text: value.text, original,
    reply: textOrNull(value.reply), mine: value.mine === true, published: value.published === true, votes: Number(value.votes) || 1, wanted: value.wanted === true,
    mergedInto: textOrNull(value.merged_into), createdAt: value.created_at, statusAt: value.status_at,
  };
}

const actorOf = (session: LawSession) => ({ organization_id: session.tenant.organizationId, unit_id: session.tenant.unitId, actor_subject: session.subject });

/** Página de sugestões: consultar, enviar, dizer "também preciso" e opinar no período beta. */
export function registerSuggestionRoutes(app: FastifyInstance, pool: Pool, cloud: CloudServiceConfig | null, dependencies: Dependencies = {}): void {
  // As recusas do Cloud já estão na tabela dos convites, registrada para a API inteira.
  registerDomainErrors(app, [[SensitiveSuggestionError, (error) => ({ statusCode: 422, body: { error: 'sensitive_text', reason: (error as SensitiveSuggestionError).found } })]]);
  const send = async (action: string, session: LawSession, payload: Record<string, string | null>): Promise<unknown> => {
    if (!cloud) throw new InvitationsUnavailableError();
    const response = await postToCloud(cloud, `${PATH}/${action}`, { ...actorOf(session), ...payload }, dependencies);
    if (!response.ok) throw new CloudUnavailableError();
    return response.status === 204 ? null : response.json().catch(() => null);
  };
  // A conta de suporte consulta, mas não fala em nome da unidade.
  const writer = (session: LawSession): LawSession => { if (session.support) throw new AuthorizationDeniedError(); return session; };
  const refuseSensitive = (...texts: string[]) => { for (const text of texts) { const found = lawSensitiveText(text); if (found) throw new SensitiveSuggestionError(found); } };
  const one = (body: unknown): LawSuggestion => toSuggestion(isRecord(body) ? body.suggestion : null);

  app.get<{ Querystring: { view?: (typeof VIEWS)[number]; kind?: LawSuggestionKind; status?: LawSuggestionStatus; search?: string; page?: number } }>('/suggestions', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: {
      view: { type: 'string', enum: [...VIEWS] }, kind: { type: 'string', enum: [...LAW_SUGGESTION_KINDS] },
      status: { type: 'string', enum: LAW_SUGGESTION_STATUSES.filter((status) => status !== 'repetida') }, search: { type: 'string', maxLength: 120 }, page: { type: 'integer', minimum: 1, maximum: 1000 },
    } } },
    config: { permission: 'authorized' },
  }, async (request, reply): Promise<LawSuggestionPage> => {
    const { view = 'todas', kind, status, search, page = 1 } = request.query;
    const body = await send('list', lawContext(request).session, { view, kind: kind ?? null, status: status ?? null, search: search?.trim() || null, page: String(page) });
    if (!isRecord(body) || !Array.isArray(body.data) || !isRecord(body.meta)) throw new CloudUnavailableError();
    reply.header('Cache-Control', 'no-store');
    return { items: body.data.map(toSuggestion), total: Number(body.meta.total) || 0, page: Number(body.meta.current_page) || 1, lastPage: Number(body.meta.last_page) || 1 };
  });

  app.post<{ Body: { requestId: string; kind: LawSuggestionKind; module: LawSuggestionModule; title: string; text: string; pagePath?: string; appVersion?: string } }>('/suggestions', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['requestId', 'kind', 'module', 'title', 'text'], properties: {
      requestId: { type: 'string', format: 'uuid' }, kind: { type: 'string', enum: [...LAW_SUGGESTION_KINDS] }, module: { type: 'string', enum: [...LAW_SUGGESTION_MODULES] },
      title: { type: 'string', minLength: 5, maxLength: 120 }, text: { type: 'string', minLength: 10, maxLength: 2000 },
      pagePath: { type: 'string', maxLength: 200, pattern: '^/' }, appVersion: { type: 'string', maxLength: 64 },
    } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    const session = writer(lawContext(request).session);
    const { requestId, kind, module, title, text, pagePath, appVersion } = request.body;
    refuseSensitive(title, text);
    // A tela e a versão só ajudam a encontrar um problema. A tela que traz número de processo no endereço vai sem ele.
    const technical = kind === 'problema' ? { page_path: pagePath?.replace(/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/g, '…') ?? null, app_version: appVersion ?? null } : { page_path: null, app_version: null };
    return reply.code(201).send(one(await send('create', session, { request_id: requestId, kind, module, title: title.trim(), text: text.trim(), ...technical })));
  });

  app.put<{ Params: { suggestionId: number }; Body: { wanted: boolean } }>('/suggestions/:suggestionId/vote', {
    schema: {
      params: { type: 'object', required: ['suggestionId'], properties: { suggestionId: { type: 'integer', minimum: 1 } } },
      body: { type: 'object', additionalProperties: false, required: ['wanted'], properties: { wanted: { type: 'boolean' } } },
    },
    config: { permission: 'authorized' },
  }, async (request) => one(await send('vote', writer(lawContext(request).session), { id: String(request.params.suggestionId), wanted: request.body.wanted ? '1' : '0' })));

  app.post<{ Body: { requestId: string; rating: LawBetaRating; comment?: string } }>('/suggestions/beta', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['requestId', 'rating'], properties: {
      requestId: { type: 'string', format: 'uuid' }, rating: { type: 'string', enum: [...LAW_BETA_RATINGS] }, comment: { type: 'string', maxLength: 1000 },
    } } },
    config: { permission: 'authorized' },
  }, async (request, reply) => {
    const session = writer(lawContext(request).session);
    const { requestId, rating, comment } = request.body;
    refuseSensitive(comment ?? '');
    await send('checkin', session, { request_id: requestId, rating, comment: comment?.trim() || null });
    await recordCheckin(pool, { issuer: session.issuer, subject: session.subject, ...session.tenant });
    return reply.code(204).send();
  });
}

type Person = { subject: string; organizationId: string; unitId: string };
type Change = { id: number; code: string; kind: LawSuggestionKind; status: LawSuggestionStatus; revision: number; author: Person; voters: Person[] };

function toPerson(value: unknown): Person | null {
  if (!isRecord(value) || typeof value.subject !== 'string' || typeof value.organization_id !== 'string' || typeof value.unit_id !== 'string') return null;
  return { subject: value.subject, organizationId: value.organization_id, unitId: value.unit_id };
}
function toChange(value: unknown): Change | null {
  if (!isRecord(value) || !Number.isSafeInteger(value.id) || !Number.isSafeInteger(value.revision) || typeof value.code !== 'string'
    || !oneOf(LAW_SUGGESTION_KINDS, value.kind) || !oneOf(LAW_SUGGESTION_STATUSES, value.status) || !Array.isArray(value.voters)) return null;
  const author = toPerson(value.author);
  if (!author) return null;
  return { id: value.id as number, code: value.code, kind: value.kind, status: value.status, revision: value.revision as number, author,
    voters: value.voters.map(toPerson).filter((person): person is Person => person !== null) };
}
const CIVIL_DAY = /^\d{4}-\d{2}-\d{2}$/;
function toBetaUnit(value: unknown): BetaUnit | null {
  if (!isRecord(value) || typeof value.organization_id !== 'string' || typeof value.unit_id !== 'string') return null;
  const { starts_on: startsOn, ends_on: endsOn } = value;
  if (typeof startsOn !== 'string' || typeof endsOn !== 'string' || !CIVIL_DAY.test(startsOn) || !CIVIL_DAY.test(endsOn)) return null;
  return { organizationId: value.organization_id, unitId: value.unit_id, startsOn, endsOn };
}

/** Busca no Cloud as mudanças das sugestões e as unidades no beta. O aviso é um por revisão, então repetir a busca não repete aviso. */
export class SuggestionSync {
  constructor(private readonly pool: Pool, private readonly cloud: CloudServiceConfig, private readonly issuer: string, private readonly dependencies: Dependencies = {}) {}

  async run(): Promise<number> {
    let created = 0;
    let after = 0;
    for (let page = 1; ; page += 1) {
      const response = await postToCloud(this.cloud, `${PATH}/sync`, { after: String(after) }, this.dependencies);
      if (!response.ok) throw new CloudUnavailableError();
      const body: unknown = await response.json().catch(() => null);
      if (!isRecord(body) || !Array.isArray(body.changes) || !Array.isArray(body.beta)) throw new CloudUnavailableError();
      if (page === 1) await replaceBetaUnits(this.pool, body.beta.map(toBetaUnit).filter((unit): unit is BetaUnit => unit !== null));
      const changes = body.changes.map(toChange).filter((change): change is Change => change !== null);
      created += await this.warnAbout(changes);
      const last = Math.max(after, ...changes.map(({ id }) => id));
      // Sem avanço, uma resposta repetida prenderia a busca aqui para sempre.
      if (body.more !== true || last === after) return created;
      after = last;
    }
  }

  private async warnAbout(changes: readonly Change[]): Promise<number> {
    let created = 0;
    for (const change of changes) {
      const situation = lawSuggestionStatusLabel(change.status, change.kind).toLowerCase();
      created += await this.warn(change, change.author, `Sua sugestão ${change.code} teve resposta. Situação: ${situation}.`, 'minhas');
      for (const voter of change.voters) created += await this.warn(change, voter, `A sugestão ${change.code}, que você também pediu, foi ${situation}.`, 'novidades');
    }
    return created;
  }

  private warn(change: Change, { subject, organizationId, unitId }: Person, title: string, view: string): Promise<number> {
    return emit(this.pool, { type: 'suggestion', organizationId, unitId, recipients: [{ issuer: this.issuer, subject }], title, link: `/sugestoes?ver=${view}`, dedupeKey: `suggestion:${change.id}:${change.revision}` });
  }
}
