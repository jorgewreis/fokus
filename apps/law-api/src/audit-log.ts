import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LawSession } from '@fokus/auth';
import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';

/**
 * Registro de auditoria central (REI-839). Toda gravação em `law_audit_events` passa por `recordAudit`, que preenche o
 * contexto da requisição (request id do log da API, IP parcial e navegador resumido) e calcula o antes e o depois com
 * redação dos campos sensíveis. `test/audit-log.test.ts` falha se outro arquivo gravar na tabela.
 */
export type AuditActor = { organizationId: string; unitId: string; issuer: string; subject: string };
export type AuditEntry = {
  action: string;
  resourceType: string;
  resourceId: string;
  /** Dados do evento, gravados como estão (os textos da auditoria leem estes campos). */
  data?: Record<string, unknown>;
  /** Estado antes e depois: só os campos que mudaram entram em `changes`, com os sensíveis redigidos. */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
};
export type AuditRequestContext = { requestId: string | null; clientIp: string | null; userAgent: string | null };

type Queryable = Pick<Pool, 'execute'> | Pick<PoolConnection, 'execute'>;

const storage = new AsyncLocalStorage<AuditRequestContext>();

/** Contexto da requisição em curso; fora de requisição (jobs, workers) os três campos ficam nulos. */
export function auditRequestContext(): AuditRequestContext {
  return storage.getStore() ?? { requestId: null, clientIp: null, userAgent: null };
}

export function runWithAuditContext<T>(context: AuditRequestContext, operation: () => T): T {
  return storage.run(context, operation);
}

/**
 * Liga o contexto de auditoria a cada requisição. O request id é o mesmo `reqId` do log da API (gerado em
 * `lawFastifyOptions`), o que permite correlacionar o evento com as linhas de log, que já redigem identificadores.
 */
export function registerAuditContext(app: FastifyInstance): void {
  app.addHook('onRequest', (request, _reply, done) => {
    storage.run({ requestId: String(request.id), clientIp: partialIp(request.ip), userAgent: summarizeUserAgent(request.headers['user-agent']) }, done);
  });
}

/** IP parcial: o último octeto do IPv4 e os 80 bits finais do IPv6 saem, o bastante para rede e operadora, não para a pessoa. */
export function partialIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const value = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(value);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.x`;
  if (value.includes(':')) {
    const groups = value.split('::')[0]!.split(':').filter(Boolean).slice(0, 3);
    return groups.length ? `${groups.join(':')}::x` : null;
  }
  return null;
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/Firefox\/(\d+)/, 'Firefox'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+).*Safari/, 'Safari'],
];
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/Windows/, 'Windows'], [/Android/, 'Android'], [/iPhone|iPad|iOS/, 'iOS'], [/Mac OS X|Macintosh/, 'macOS'], [/Linux/, 'Linux'],
];

/** Navegador e sistema, sem a assinatura completa (que ajuda a identificar o aparelho). */
export function summarizeUserAgent(value: string | string[] | undefined): string | null {
  const agent = Array.isArray(value) ? value[0] : value;
  if (!agent) return null;
  const browser = BROWSERS.map(([pattern, name]) => { const match = pattern.exec(agent); return match ? `${name} ${match[1]}` : null; }).find(Boolean);
  const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1];
  const summary = [browser ?? 'Outro cliente', system].filter(Boolean).join(' · ');
  return summary.slice(0, 120);
}

/** Campos que nunca aparecem no antes e depois: documentos, contatos, endereço, motivos e observações. */
const SENSITIVE_FIELD = /cpf|rg\b|document|contact|contato|email|e_mail|phone|telefone|celular|birth|nascimento|address|endereco|street|reason|motivo|note|observ|secret|token|password|senha/i;
export const REDACTED = '[protegido]';

export type AuditFieldChange = { from: unknown; to: unknown };

/** Campos que mudaram entre o antes e o depois, com os sensíveis redigidos e valores comparados por JSON. */
export function auditDiff(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined): Record<string, AuditFieldChange> {
  const changes: Record<string, AuditFieldChange> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const key of [...keys].sort()) {
    const from = before?.[key] ?? null;
    const to = after?.[key] ?? null;
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    changes[key] = SENSITIVE_FIELD.test(key) ? { from: from === null ? null : REDACTED, to: to === null ? null : REDACTED } : { from, to };
  }
  return changes;
}

export function auditActorOf(actor: LawSession | AuditActor): AuditActor {
  if ('tenant' in actor) return { organizationId: actor.tenant.organizationId, unitId: actor.tenant.unitId, issuer: actor.issuer, subject: actor.subject };
  return actor;
}

function eventData(entry: AuditEntry): string {
  const data: Record<string, unknown> = { ...entry.data };
  if (entry.before !== undefined || entry.after !== undefined) {
    const changes = auditDiff(entry.before, entry.after);
    if (Object.keys(changes).length) data.changes = changes;
  }
  if (entry.reason) data.reason = entry.reason;
  return JSON.stringify(data);
}

/**
 * Grava um ou mais eventos de auditoria do mesmo autor, numa única instrução. Use a conexão da transação da mudança, para
 * o evento sair junto com ela ou não sair. Devolve o resultado do INSERT, para quem confere `affectedRows`.
 */
export async function recordAudit(database: Queryable, actor: LawSession | AuditActor, entries: AuditEntry | readonly AuditEntry[]): Promise<ResultSetHeader> {
  const list = Array.isArray(entries) ? entries as readonly AuditEntry[] : [entries as AuditEntry];
  if (!list.length) return { affectedRows: 0 } as ResultSetHeader;
  const who = auditActorOf(actor);
  const context = auditRequestContext();
  const [result] = await database.execute<ResultSetHeader>(`INSERT INTO law_audit_events
    (event_id, organization_id, unit_id, actor_issuer, actor_subject, action_code, resource_type, resource_id, event_data, request_id, client_ip, user_agent)
    VALUES ${list.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
  list.flatMap((entry) => [randomUUID(), who.organizationId, who.unitId, who.issuer, who.subject, entry.action, entry.resourceType,
    entry.resourceId, eventData(entry), context.requestId, context.clientIp, context.userAgent]));
  return result;
}
