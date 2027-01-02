/**
 * Composição das rotas da law-api (etapa 3 do plano de 12/12/2026), separada de `server.ts` para que testes e a geração
 * do OpenAPI montem a aplicação inteira sem ambiente nem banco. `server.ts` continua dono do ambiente, dos jobs e do
 * ciclo de vida; aqui só entra o que registra rotas, na ordem que a produção usa.
 */
import type { Pool } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { CnjTableService, registerCnjTableRoutes, registerProcessPreviewRoute } from './cnj-tables.js';
import { registerHealthRoutes } from './health.js';
import { registerAuthorization } from './authorization-routes.js';
import { ModuleAccessService, registerModuleGate } from './module-access.js';
import { registerProcessRoutes } from './process-routes.js';
import { registerProductionRoutes } from './production-routes.js';
import { registerPeopleRoutes } from './people.js';
import { registerPostalCodeRoutes } from './postal-codes.js';
import { registerTaskCatalogRoutes } from './task-catalog.js';
import { registerControlReportRoutes } from './control-reports.js';
import { registerControlReviewRoutes } from './control-reviews.js';
import { registerControlListRoutes, type OpenReviews } from './control-lists.js';
import { registerDocumentNumberRoutes } from './document-numbers.js';
import { registerTemplateDraftRoutes } from './template-drafts.js';
import { registerExpeditionRoutes } from './expedition-routes.js';
import { registerComplianceRoutes } from './compliance.js';
import { registerHierarchyRuleRoutes } from './hierarchy-rules.js';
import { registerTaskModelRoutes } from './task-models.js';
import { registerAgendaRoutes } from './agenda.js';
import { registerSectorRoutes } from './sectors.js';
import { registerTaskStageRoutes } from './task-stages.js';
import { registerWorkListingRoutes } from './work-listing.js';
import { registerOrderingRoutes } from './ordering.js';
import { registerAllocationRoutes } from './allocation.js';
import { registerSignatureRoutes } from './signatures.js';
import { registerNotificationRoutes } from './notifications.js';
import { registerMessageRoutes } from './messages.js';
import { registerNoticeContactRoutes } from './notice-contact.js';
import { registerNoticeRoutes } from './system-notices.js';
import { registerMovementLinkRoutes } from './movement-links.js';
import { registerExpeditionMovementRoutes } from './expedition-movements.js';
import { CourtConsultationService, registerCourtConsultationRoutes } from './court-consultations.js';
import { registerIntegrationRoutes, type IntegrationRefreshPolicy } from './integrations.js';
import { registerSessionDeviceRoutes, SessionDeviceService } from './session-devices.js';
import { registerAuditTrailRoutes } from './audit-trail.js';
import { registerAnalyticsRoutes } from './analytics.js';
import { registerFulfilmentRoutes } from './fulfilment-times.js';
import { registerCentralHistoryRoutes } from './central-history.js';
import { registerCentralDeadlinesRoutes } from './central-deadlines.js';
import { registerSpaceConfigurationRoutes } from './space-configuration.js';
import { registerUnitProjectionRoutes } from './unit-projection.js';
import { parseCloudServiceConfig, registerUnitInvitationRoutes, UnitInvitationService } from './unit-invitations.js';
import { registerSupportRevocationRoute } from './support-revocation.js';
import { registerSupportTicketAccessesRoute } from './support-ticket-accesses.js';
import { registerUnitAuditRoutes } from './unit-audit.js';
import { registerUnitConsultationStatusRoute } from './unit-consultation-status.js';
import { registerMessageCreditSalesRoutes } from './message-credit-sales.js';
import { registerMessageCreditIngestRoute, registerMessageCreditRoutes } from './message-credits.js';
import { registerUnitDirectoryRoute } from './unit-directory.js';
import { registerPlatformNoticeRoute } from './platform-notices.js';
import { registerSuggestionRoutes } from './suggestions.js';
import { registerAlertLimitRoutes } from './alert-limits.js';
import { registerUnitCompetenceRoutes } from './unit-competences.js';
import { registerPenalWatchRoutes } from './penal-watch.js';
import { unitToday } from './unit-calendar.js';
import { registerUnitPolicyRoutes } from './unit-policies.js';
import { registerUnitProfileRoutes } from './unit-profile.js';
import { registerWhatsAppRoutes, type WhatsAppConfig } from './whatsapp.js';
import { registerWhatsAppWebhook } from './whatsapp-webhook.js';
import { registerUnitSummaryIngestRoute, registerUnitSummaryRoutes } from './unit-summary.js';

export type LawRouteDependencies = {
  database: Pool;
  cpfIdentitySecret: string;
  /** Consultas aos tribunais; sem fontes configuradas respondem como indisponíveis. */
  courtService: CourtConsultationService;
  /** Tabelas unificadas de classes e assuntos do CNJ (cópia local). */
  cnjTables: CnjTableService;
  /** Leva ao dia útil as tarefas que vencem em dia sem expediente; a Agenda chama ao mudar o calendário. */
  /** Abre as revisões das listas de controle que acabaram de ficar devidas. */
  openReviews?: OpenReviews;
  adjustDeadlines: Parameters<typeof registerAgendaRoutes>[3];
  /** Endereço do portal do Fokus Cloud para "Gerenciar no portal" (REI-719), ou null. */
  portalUrl: string | null;
  /** Projeção de lotação e resumo da unidade assinados pelo Cloud; null desliga as duas ingestões. */
  unitProjection: { secret: string; issuer: string; supportAccessLimit: number } | null;
  /** Credencial de serviço para convidar pessoas pelo Cloud (REI-727); sem ela o recurso responde 503. */
  cloudService: ReturnType<typeof parseCloudServiceConfig>;
  /** Conta do WhatsApp na Meta; sem ela, a entrada da Meta não existe. */
  whatsApp?: WhatsAppConfig | null;
  pingDatabase: () => Promise<unknown>;
  /** Sistema › Integrações (REI-843): se a TPU tem endereço e a política de nova consulta em vigor. */
  integrations?: { tpuConfigured: boolean; refresh: IntegrationRefreshPolicy };
};

/**
 * Registra toda rota autenticada e pública da API. Pressupõe que `registerErrorBoundary`, CORS, o limite global e
 * `registerLawAuthentication` já estão na instância: a autorização (e com ela o gate de permissão) vem primeiro,
 * depois o gate de plano, depois os módulos.
 */
export function registerLawRoutes(app: FastifyInstance, deps: LawRouteDependencies): void {
  const { database, cpfIdentitySecret } = deps;
  registerAuthorization(app, database, cpfIdentitySecret);
  registerModuleGate(app, new ModuleAccessService(database));
  registerPeopleRoutes(app, database, cpfIdentitySecret);
  registerPostalCodeRoutes(app);
  registerTaskCatalogRoutes(app, database);
  registerExpeditionRoutes(app, database);
  registerTemplateDraftRoutes(app, database);
  registerDocumentNumberRoutes(app, database);
  registerControlListRoutes(app, database, deps.openReviews);
  registerControlReviewRoutes(app, database);
  registerControlReportRoutes(app, database, cpfIdentitySecret);
  registerComplianceRoutes(app, database);
  registerHierarchyRuleRoutes(app, database);
  registerTaskModelRoutes(app, database);
  registerSectorRoutes(app, database);
  registerAgendaRoutes(app, database, cpfIdentitySecret, deps.adjustDeadlines);
  registerTaskStageRoutes(app, database);
  registerWorkListingRoutes(app, database);
  registerOrderingRoutes(app, database);
  registerSpaceConfigurationRoutes(app, database);
  registerAllocationRoutes(app, database);
  registerSignatureRoutes(app, database);
  registerNotificationRoutes(app, database);
  registerMessageRoutes(app, database);
  registerNoticeRoutes(app, database);
  registerNoticeContactRoutes(app, database, cpfIdentitySecret);
  registerWhatsAppRoutes(app, database);
  if (deps.whatsApp) registerWhatsAppWebhook(app, database, deps.whatsApp);
  registerCourtConsultationRoutes(app, database, deps.courtService);
  // Minhas sessões e o encerramento pelo administrador (REI-845).
  registerSessionDeviceRoutes(app, new SessionDeviceService(database));
  registerCnjTableRoutes(app, deps.cnjTables);
  registerIntegrationRoutes(app, { court: deps.courtService, tables: deps.cnjTables,
    ...(deps.integrations ?? { tpuConfigured: false, refresh: { enabled: false, maxAgeHours: 0, workerIntervalMs: 0 } }) });
  registerProcessPreviewRoute(app, deps.courtService, deps.cnjTables);
  registerMovementLinkRoutes(app, database, deps.cnjTables);
  registerExpeditionMovementRoutes(app, database);
  registerProcessRoutes(app, database, cpfIdentitySecret, { tables: deps.cnjTables, court: deps.courtService });
  // Prévia e ativação da distribuição por produção (REI-854); não grava assignee na fase 2.
  registerProductionRoutes(app, database, app.authorizationService);
  registerAuditTrailRoutes(app, database);
  registerAnalyticsRoutes(app, database);
  registerFulfilmentRoutes(app, database);
  registerCentralHistoryRoutes(app, database);
  registerCentralDeadlinesRoutes(app, database);
  if (deps.unitProjection) {
    registerUnitProjectionRoutes(app, database, deps.unitProjection);
    registerUnitSummaryIngestRoute(app, database, deps.unitProjection);
    registerSupportRevocationRoute(app, database, deps.unitProjection);
    registerSupportTicketAccessesRoute(app, database, { ...deps.unitProjection, accessLimit: deps.unitProjection.supportAccessLimit });
    registerUnitConsultationStatusRoute(app, database, { ...deps.unitProjection, workerEnabled: (deps.integrations?.refresh.workerIntervalMs ?? 0) > 0 });
    registerUnitDirectoryRoute(app, database, deps.unitProjection);
    registerMessageCreditIngestRoute(app, database, deps.unitProjection);
    registerPlatformNoticeRoute(app, database, deps.unitProjection);
  }
  registerUnitSummaryRoutes(app, database, deps.portalUrl, deps.cloudService !== null);
  registerMessageCreditRoutes(app, database);
  registerUnitProfileRoutes(app, database, deps.portalUrl, deps.cloudService);
  registerMessageCreditSalesRoutes(app, database, deps.cloudService);
  registerUnitPolicyRoutes(app, database);
  registerSuggestionRoutes(app, database, deps.cloudService);
  registerAlertLimitRoutes(app, database);
  registerUnitCompetenceRoutes(app, database);
  registerPenalWatchRoutes(app, database, (session) => unitToday(database, session.tenant));
  registerUnitInvitationRoutes(app, new UnitInvitationService(database, (session) => app.authorizationService.resolve(session), deps.cloudService));
  registerUnitAuditRoutes(app, database);
  registerHealthRoutes(app, { pingDatabase: deps.pingDatabase });
}
