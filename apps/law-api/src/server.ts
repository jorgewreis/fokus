import type { RowDataPacket } from 'mysql2/promise';
import { CnjTableService, registerCnjTableRoutes, registerProcessPreviewRoute } from './cnj-tables.js';
import { createSupportTicketGate, supportAccessLimit } from './support-tickets.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { randomBytes } from 'node:crypto';
import { healthResponseSchema } from '@fokus/contracts';
import { createCloudOidcVerifier } from '@fokus/auth/oidc';
import { DEFAULT_AUTH_RATE_LIMITS, registerLawAuthentication } from './auth.js';
import { registerAuthorization } from './authorization-routes.js';
import { ModuleAccessService, registerModuleGate } from './module-access.js';
import { registerProcessRoutes } from './process-routes.js';
import { registerPeopleRoutes } from './people.js';
import { registerTaskCatalogRoutes } from './task-catalog.js';
import { registerExpeditionRoutes } from './expedition-routes.js';
import { registerComplianceRoutes } from './compliance.js';
import { registerHierarchyRuleRoutes } from './hierarchy-rules.js';
import { registerTaskModelRoutes } from './task-models.js';
import { registerAgendaRoutes } from './agenda.js';
import { DeadlineAdjuster } from './unit-calendar.js';
import { registerSectorRoutes } from './sectors.js';
import { registerTaskStageRoutes } from './task-stages.js';
import { registerExpeditionOptionRoutes } from './expedition-options.js';
import { registerWorkListingRoutes } from './work-listing.js';
import { registerOrderingRoutes } from './ordering.js';
import { registerAllocationRoutes } from './allocation.js';
import { registerSignatureRoutes } from './signatures.js';
import { registerNotificationRoutes } from './notifications.js';
import { registerMessageRoutes } from './messages.js';
import { registerMovementLinkRoutes } from './movement-links.js';
import { CourtConsultationService, registerCourtConsultationRoutes } from './court-consultations.js';
import { courtSourcesFromEnv } from './court-sources.js';
import { registerAuditTrailRoutes } from './audit-trail.js';
import { registerAnalyticsRoutes } from './analytics.js';
import { CentralSnapshotService, msUntilBahiaTime } from './central-snapshots.js';
import { TaskEscalationService } from './task-escalation.js';
import { registerCentralHistoryRoutes } from './central-history.js';
import { registerCentralDeadlinesRoutes } from './central-deadlines.js';
import { registerSpaceConfigurationRoutes } from './space-configuration.js';
import { lawFastifyOptions, parseTrustProxy, registerErrorBoundary, registerSecurityHeaders } from './observability.js';
import { readRateLimit } from './rate-limit.js';
import { createLawDatabase, readLawDatabaseConfig } from './database.js';
import { registerUnitProjectionRoutes } from './unit-projection.js';
import { parseCloudServiceConfig, registerUnitInvitationRoutes, UnitInvitationService } from './unit-invitations.js';
import { registerUnitAuditRoutes } from './unit-audit.js';
import { registerUnitPolicyRoutes } from './unit-policies.js';
import { registerUnitSummaryIngestRoute, registerUnitSummaryRoutes } from './unit-summary.js';
import { MysqlLawSessionStore } from './mysql-session-store.js';
import { createMysqlTenantScopedRepository, MysqlLawProfileStore, MysqlTenantContextResolver } from './tenancy.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const trustProxy = parseTrustProxy(process.env.LAW_TRUST_PROXY);
const app = Fastify(lawFastifyOptions(true, trustProxy));
registerErrorBoundary(app);
registerSecurityHeaders(app);
if (nodeEnv === 'production' && trustProxy === false) {
  app.log.warn('LAW_TRUST_PROXY não definido: atrás de um proxy reverso todos os clientes dividem o mesmo limite de tentativas de login.');
}
const corsOrigin = process.env.CORS_ORIGIN;

if (corsOrigin) {
  const origin = new URL(corsOrigin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== corsOrigin) {
    throw new Error('CORS_ORIGIN deve ser uma origem HTTP(S) válida, sem caminho.');
  }
}

const csrfSecret = process.env.LAW_CSRF_SECRET || randomBytes(32).toString('base64url');
const cpfIdentitySecret = process.env.LAW_CPF_IDENTITY_SECRET;
if (!cpfIdentitySecret || Buffer.byteLength(cpfIdentitySecret) < 32) {
  throw new Error('LAW_CPF_IDENTITY_SECRET deve conter ao menos 32 bytes e permanecer estável entre reinicializações.');
}
const oidcIssuer = process.env.CLOUD_OIDC_ISSUER;
const oidcAudience = process.env.CLOUD_OIDC_AUDIENCE;
if (Boolean(oidcIssuer) !== Boolean(oidcAudience)) {
  throw new Error('CLOUD_OIDC_ISSUER e CLOUD_OIDC_AUDIENCE devem ser configurados juntos.');
}
const oidcVerifier = oidcIssuer && oidcAudience
  ? createCloudOidcVerifier({ issuer: oidcIssuer, audience: oidcAudience, allowLoopbackHttp: nodeEnv !== 'production' })
  : undefined;

const database = createLawDatabase(readLawDatabaseConfig());
await database.query('SELECT 1');
app.addHook('onClose', async () => database.end());
app.decorate('tenantScopedRepository', createMysqlTenantScopedRepository(database));

await app.register(cors, {
  origin: corsOrigin || false,
  credentials: Boolean(corsOrigin),
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['content-type', 'x-csrf-token'],
  maxAge: 600,
});
registerLawAuthentication(app, {
  store: new MysqlLawSessionStore(database),
  tenantContextResolver: new MysqlTenantContextResolver(database, cpfIdentitySecret),
  profileStore: new MysqlLawProfileStore(database),
  csrfSecret,
  cpfIdentitySecret,
  allowedOrigin: corsOrigin || null,
  secureCookies: nodeEnv === 'production',
  rateLimits: {
    perIp: readRateLimit(process.env.LAW_AUTH_RATE_LIMIT_PER_IP, DEFAULT_AUTH_RATE_LIMITS.perIp),
    perAccount: readRateLimit(process.env.LAW_AUTH_RATE_LIMIT_PER_ACCOUNT, DEFAULT_AUTH_RATE_LIMITS.perAccount),
  },
  oidcVerifier,
  supportUnitResolver: async (tenant) => {
    const [rows] = await database.execute<RowDataPacket[]>(`SELECT 1 FROM law_units AS u
      JOIN law_organizations AS o ON o.organization_id = u.organization_id AND o.status = 'active'
      WHERE u.organization_id = ? AND u.unit_id = ? AND u.status = 'active' LIMIT 1`, [tenant.organizationId, tenant.unitId]);
    return rows.length > 0;
  },
  supportTicketGate: createSupportTicketGate(database, supportAccessLimit(process.env.LAW_SUPPORT_MAX_ACCESSES)),
});
registerAuthorization(app, database, cpfIdentitySecret);
registerModuleGate(app, new ModuleAccessService(database));
registerPeopleRoutes(app, database, cpfIdentitySecret);
registerTaskCatalogRoutes(app, database);
registerExpeditionRoutes(app, database);
registerComplianceRoutes(app, database);
registerHierarchyRuleRoutes(app, database);
registerTaskModelRoutes(app, database);
registerSectorRoutes(app, database);
const deadlineAdjuster = new DeadlineAdjuster(database);
registerAgendaRoutes(app, database, cpfIdentitySecret, (scope) => deadlineAdjuster.run(scope));
registerTaskStageRoutes(app, database);
registerExpeditionOptionRoutes(app, database);
registerWorkListingRoutes(app, database);
registerOrderingRoutes(app, database);
registerSpaceConfigurationRoutes(app, database);
registerAllocationRoutes(app, database);
registerSignatureRoutes(app, database);
registerNotificationRoutes(app, database);
registerMessageRoutes(app, database);
// Sources exist only when configured in the environment; without them consultations answer as unavailable.
const courtService = new CourtConsultationService(database, courtSourcesFromEnv());
registerCourtConsultationRoutes(app, database, courtService);
const courtIntervalMs = Number(process.env.LAW_COURT_WORKER_INTERVAL_MS ?? 0);
if (Number.isInteger(courtIntervalMs) && courtIntervalMs >= 1000) {
  const tick = () => { courtService.runDue().catch((error) => app.log.error(error)); };
  setInterval(tick, courtIntervalMs);
}
// Tabelas unificadas de classes e assuntos do CNJ: cópia local, carregada na primeira vez e renovada quando antiga.
// Em produção (que inclui o DEV) vale o endereço público da TPU, salvo LAW_TPU_SYNC=off. Fora dela, só se LAW_TPU_URL estiver definido.
const tpuUrl = process.env.LAW_TPU_SYNC === 'off' ? null
  : process.env.LAW_TPU_URL ?? (process.env.NODE_ENV === 'production' ? 'https://gateway.cloud.pje.jus.br/tpu/api/v1/publico/download' : null);
const cnjTables = new CnjTableService(database, tpuUrl);
registerCnjTableRoutes(app, cnjTables);
registerProcessPreviewRoute(app, courtService, cnjTables);
registerMovementLinkRoutes(app, database, cnjTables);
registerProcessRoutes(app, database, cpfIdentitySecret, { tables: cnjTables, court: courtService });
if (tpuUrl) {
  const syncTables = () => { cnjTables.syncDue().catch((error) => app.log.error(error)); };
  setTimeout(syncTables, 5000);
  setInterval(syncTables, Number(process.env.LAW_TPU_SYNC_INTERVAL_MS ?? 6 * 60 * 60 * 1000));
}
registerAuditTrailRoutes(app, database);
registerAnalyticsRoutes(app, database);
// Retrato diário da Central: uma gravação por dia, às 00:05 de Salvador. Repetir no mesmo dia não duplica (ON DUPLICATE KEY).
const centralSnapshots = new CentralSnapshotService(database);
const scheduleCentralSnapshot = (): void => {
  setTimeout(() => {
    centralSnapshots.runDaily(new Date())
      .catch((error) => app.log.error(error))
      .finally(scheduleCentralSnapshot);
  }, msUntilBahiaTime(new Date(), 0, 5));
};
scheduleCentralSnapshot();
// Subida de prioridade por atraso das tarefas de modelo: ao subir o servidor e depois todo dia às 00:10 de Salvador.
const taskEscalation = new TaskEscalationService(database);
const runEscalation = (): void => { taskEscalation.runDue().catch((error) => app.log.error(error)); };
const scheduleEscalation = (): void => {
  setTimeout(() => { runEscalation(); scheduleEscalation(); }, msUntilBahiaTime(new Date(), 0, 10));
};
setTimeout(runEscalation, 20_000);
scheduleEscalation();
// Prazos e Agenda (REI-717): ao subir o servidor e depois todo dia às 00:05 de Salvador, leva ao dia útil as tarefas abertas que vencem em dia sem expediente.
const runDeadlineAdjustment = (): void => { deadlineAdjuster.run().catch((error) => app.log.error(error)); };
const scheduleDeadlineAdjustment = (): void => {
  setTimeout(() => { runDeadlineAdjustment(); scheduleDeadlineAdjustment(); }, msUntilBahiaTime(new Date(), 0, 5));
};
setTimeout(runDeadlineAdjustment, 15_000);
scheduleDeadlineAdjustment();
registerCentralHistoryRoutes(app, database);
registerCentralDeadlinesRoutes(app, database);

const unitProjectionSecret = process.env.LAW_UNIT_PROJECTION_SECRET;
if (unitProjectionSecret) {
  if (Buffer.byteLength(unitProjectionSecret) < 32) throw new Error('LAW_UNIT_PROJECTION_SECRET deve conter ao menos 32 bytes.');
  if (!oidcIssuer) throw new Error('CLOUD_OIDC_ISSUER é obrigatório para a projeção de lotação.');
  registerUnitProjectionRoutes(app, database, { secret: unitProjectionSecret, issuer: oidcIssuer });
  registerUnitSummaryIngestRoute(app, database, { secret: unitProjectionSecret, issuer: oidcIssuer });
}
// Endereço do portal do Fokus Cloud, por ambiente, para o botão "Gerenciar no portal" (REI-719).
registerUnitSummaryRoutes(app, database, process.env.LAW_CLOUD_PORTAL_URL?.replace(/\/+$/, '') || null);
registerUnitPolicyRoutes(app, database);
// Convite e cadastro de pessoas pelo Law (REI-727): chama o Cloud por credencial de serviço. Sem LAW_SERVICE_SECRET e
// LAW_CLOUD_SERVICE_URL o recurso fica indisponível (503) e a interface esconde os botões.
registerUnitInvitationRoutes(app, new UnitInvitationService(database, (session) => app.authorizationService.resolve(session),
  parseCloudServiceConfig(process.env, nodeEnv !== 'production')));
registerUnitAuditRoutes(app, database);

app.get('/health', {
  config: { auth: 'public' },
  schema: { response: { 200: healthResponseSchema } },
}, async () => ({
  status: 'ok' as const,
  service: 'law-api' as const,
}));

const port = Number(process.env.PORT ?? 3401);
const host = process.env.HOST ?? '127.0.0.1';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT deve ser um inteiro entre 1 e 65535.');
}

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
