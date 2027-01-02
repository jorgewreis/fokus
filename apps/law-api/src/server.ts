import type { RowDataPacket } from 'mysql2/promise';
import { createSupportTicketGate, supportAccessLimit } from './support-tickets.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { randomBytes } from 'node:crypto';
import { createCloudOidcVerifier } from '@fokus/auth/oidc';
import { DEFAULT_AUTH_RATE_LIMITS, DEFAULT_SESSION_TTL, readSessionTtlMs, registerLawAuthentication } from './auth.js';
import { ControlReportCourier, readControlReportMailer } from './control-report-delivery.js';
import { ControlReportRoutine } from './control-reports.js';
import { ControlReviewOpener } from './control-review-opener.js';
import { BackgroundJobs } from './background-jobs.js';
import { DeadlineAdjuster } from './unit-calendar.js';
import { CnjTableService } from './cnj-tables.js';
import { CourtConsultationService } from './court-consultations.js';
import { parseCloudServiceConfig } from './unit-invitations.js';
import { registerLawRoutes } from './law-routes.js';
import { PersonDocumentHintBackfill } from './person-merge.js';
import { courtRefreshPolicy } from './integrations.js';
import { registerOpenApi } from './openapi.js';
import { courtSourcesFromEnv } from './court-sources.js';
import { CentralSnapshotService } from './central-snapshots.js';
import { ProcessDailyRecorder } from './process-daily-series.js';
import { activeUnitZones } from './unit-time-zone.js';
import { TaskEscalationService } from './task-escalation.js';
import { lawFastifyOptions, parseTrustProxy, registerErrorBoundary, registerSecurityHeaders } from './observability.js';
import { refundUnsent } from './message-credits.js';
import { checkWhatsAppTemplate, deleteExpiredWhatsAppLinks, deleteFormerMemberNumbers, noticeLowCredits, readWhatsAppConfig } from './whatsapp.js';
import { deleteExpiredContactCodes } from './notice-contact.js';
import { MysqlFixedWindowLimiter, mysqlRateLimitStore, pruneRateLimitBuckets, readRateLimit, registerGlobalRateLimit } from './rate-limit.js';
import { AccessExpiryNotifier } from './access-expiry.js';
import { PenalWatcher } from './penal-watch.js';
import { PrescriptionNotifier } from './prescription-notices.js';
import { IdleNotifier } from './idle-notices.js';
import { CustodySignalNotifier } from './custody-signal-notices.js';
import { correctClockOnce } from './clock-correction.js';
import { correctCourtTimesOnce } from './court-time-correction.js';
import { createLawDatabase, readLawDatabaseConfig } from './database.js';
import { deleteExpiredInternalNonces } from './internal-request-nonce.js';
import { deleteEndedPlatformNotices } from './platform-notices.js';
import { BetaReminder } from './law-beta.js';
import { SuggestionSync } from './suggestions.js';
import { MysqlLawSessionStore } from './mysql-session-store.js';
import { createMysqlTenantScopedRepository, MysqlLawProfileStore, MysqlTenantContextResolver } from './tenancy.js';
import { registerAuditContext } from './audit-log.js';
import { AuditArchiver } from './audit-retention.js';
import { AuthorizationService } from './authorization.js';
import { readMessagingConfig } from './channels.js';
import { NoticeDispatcher } from './system-notices.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const trustProxy = parseTrustProxy(process.env.LAW_TRUST_PROXY);
const app = Fastify(lawFastifyOptions(true, trustProxy));
registerErrorBoundary(app);
// Request id, IP parcial e navegador resumido em cada evento de auditoria gravado durante a requisição (REI-839).
registerAuditContext(app);
registerSecurityHeaders(app, { strictTransportSecurity: nodeEnv === 'production' });
// OpenAPI gerado dos schemas das rotas; /openapi.json e /docs só com LAW_API_DOCS=on (desenvolvimento e homologação).
await registerOpenApi(app, { serveDocs: process.env.LAW_API_DOCS === 'on' });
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

// Em produção o segredo CSRF vem do ambiente, como o de CPF: um valor sorteado a cada partida invalidaria os tokens em
// todo reinício e faria duas instâncias recusarem os tokens uma da outra. Fora de produção o sorteio segue, com aviso.
const csrfSecret = process.env.LAW_CSRF_SECRET || (nodeEnv === 'production' ? '' : randomBytes(32).toString('base64url'));
if (!csrfSecret || Buffer.byteLength(csrfSecret) < 32) {
  throw new Error('LAW_CSRF_SECRET deve conter ao menos 32 bytes e permanecer estável entre reinicializações e instâncias.');
}
if (!process.env.LAW_CSRF_SECRET) {
  app.log.warn('LAW_CSRF_SECRET não definido: tokens CSRF sorteados nesta partida deixam de valer no próximo reinício.');
}
const sessionTtl = {
  absoluteMs: readSessionTtlMs('LAW_SESSION_MAX_AGE_MS', process.env.LAW_SESSION_MAX_AGE_MS, DEFAULT_SESSION_TTL.absoluteMs),
  idleMs: readSessionTtlMs('LAW_SESSION_IDLE_MS', process.env.LAW_SESSION_IDLE_MS, DEFAULT_SESSION_TTL.idleMs),
};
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
// Horários gravados antes de a conexão ser fixada em UTC: corrige uma única vez, antes de atender (REI-940).
const clock = await correctClockOnce(database);
if (clock.applied) app.log.info({ offsetMinutes: clock.offsetMinutes, corrected: clock.corrected }, 'stored times corrected to UTC');
// Horários do DataJud lidos como UTC: também uma única vez, antes de atender e de qualquer rotina.
const courtTimes = await correctCourtTimesOnce(database);
if (courtTimes.applied) app.log.info({ consultations: courtTimes.consultations, links: courtTimes.links }, 'stored court times corrected');
// Um só gancho de encerramento, para a ordem não depender de como o Fastify ordena os onClose: primeiro os jobs
// param e terminam o que estava no meio, depois o banco fecha.
const jobs = new BackgroundJobs(app.log);
app.addHook('onClose', async () => { jobs.stop(); await jobs.drain(); await database.end(); });
app.decorate('tenantScopedRepository', createMysqlTenantScopedRepository(database));

await app.register(cors, {
  origin: corsOrigin || false,
  credentials: Boolean(corsOrigin),
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['content-type', 'x-csrf-token'],
  maxAge: 600,
});
// Teto global por endereço, antes de qualquer rota (REI-688). O login mantém o limite próprio por conta; /health fica fora.
// REI-845: os contadores ficam no MySQL, compartilhados por todas as instâncias.
await registerGlobalRateLimit(app, readRateLimit(process.env.LAW_RATE_LIMIT_PER_MINUTE, { max: 600, windowMs: 60_000 }), mysqlRateLimitStore(database));
const supportAccesses = supportAccessLimit(process.env.LAW_SUPPORT_MAX_ACCESSES);
const sessionStore = new MysqlLawSessionStore(database);
registerLawAuthentication(app, {
  store: sessionStore,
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
  sessionTtl,
  rateLimiter: (scope, limit) => new MysqlFixedWindowLimiter(database, scope, limit),
  auditDatabase: database,
  oidcVerifier,
  supportUnitResolver: async (tenant) => {
    const [rows] = await database.execute<RowDataPacket[]>(`SELECT 1 FROM law_units AS u
      JOIN law_organizations AS o ON o.organization_id = u.organization_id AND o.status = 'active'
      WHERE u.organization_id = ? AND u.unit_id = ? AND u.status = 'active' LIMIT 1`, [tenant.organizationId, tenant.unitId]);
    return rows.length > 0;
  },
  supportTicketGate: createSupportTicketGate(database, supportAccesses),
});
// Serviços que as rotas e os jobs dividem.
const deadlineAdjuster = new DeadlineAdjuster(database);
const controlReviews = new ControlReviewOpener(database);
const cloudService = parseCloudServiceConfig(process.env, nodeEnv !== 'production');
const whatsApp = readWhatsAppConfig(process.env);
// Sources exist only when configured in the environment; without them consultations answer as unavailable.
const courtService = new CourtConsultationService(database, courtSourcesFromEnv(process.env, cloudService));
// Tabelas unificadas de classes e assuntos do CNJ: cópia local, carregada na primeira vez e renovada quando antiga.
// Em produção (que inclui o DEV) vale o endereço público da TPU, salvo LAW_TPU_SYNC=off. Fora dela, só se LAW_TPU_URL estiver definido.
const tpuUrl = process.env.LAW_TPU_SYNC === 'off' ? null
  : process.env.LAW_TPU_URL ?? (process.env.NODE_ENV === 'production' ? 'https://gateway.cloud.pje.jus.br/tpu/api/v1/publico/download' : null);
const cnjTables = new CnjTableService(database, tpuUrl);
const unitProjectionSecret = process.env.LAW_UNIT_PROJECTION_SECRET;
if (unitProjectionSecret) {
  if (Buffer.byteLength(unitProjectionSecret) < 32) throw new Error('LAW_UNIT_PROJECTION_SECRET deve conter ao menos 32 bytes.');
  if (!oidcIssuer) throw new Error('CLOUD_OIDC_ISSUER é obrigatório para a projeção de lotação.');
}

// Consulta externa (REI-843): ligada por padrão em produção, com nova consulta diária dos processos ativos.
const courtPolicy = courtRefreshPolicy(process.env, nodeEnv);
courtService.setRefreshPolicy(courtPolicy);

registerLawRoutes(app, {
  database,
  whatsApp,
  integrations: { tpuConfigured: Boolean(tpuUrl), refresh: courtPolicy },
  cpfIdentitySecret,
  courtService,
  cnjTables,
  adjustDeadlines: (scope) => deadlineAdjuster.run(scope).catch((error: unknown) => {
    app.log.error({ err: error, unitId: scope?.unitId }, 'deadline adjustment after an agenda change failed');
    throw error;
  }),
  // Até 20 por requisição; o que passar disso sai na rotina de hora em hora.
  openReviews: (scope) => controlReviews.run(scope, 20).then(() => undefined, (error: unknown) => { app.log.error({ err: error, unitId: scope.unitId }, 'opening control list reviews failed'); }),
  // Endereço do portal do Fokus Cloud, por ambiente, para o botão "Gerenciar no portal" (REI-719).
  portalUrl: process.env.LAW_CLOUD_PORTAL_URL?.replace(/\/+$/, '') || null,
  unitProjection: unitProjectionSecret && oidcIssuer ? { secret: unitProjectionSecret, issuer: oidcIssuer, supportAccessLimit: supportAccesses } : null,
  // Convite e cadastro de pessoas pelo Law (REI-727): chama o Cloud por credencial de serviço. Sem LAW_SERVICE_SECRET e
  // LAW_CLOUD_SERVICE_URL o recurso fica indisponível (503) e a interface esconde os botões.
  cloudService,
  pingDatabase: () => database.query('SELECT 1'),
});

if (courtPolicy.workerIntervalMs > 0) {
  jobs.every('court-consultations', courtPolicy.workerIntervalMs, () => courtService.runDue());
}
// A cada hora, até 200 consultas vencidas voltam à fila; o worker as drena 10 por ciclo, sem sobrepor a fila (REI-828).
if (courtPolicy.enabled) {
  jobs.every('court-refresh', 60 * 60 * 1000, () => courtService.scheduleRefresh(new Date(), courtPolicy.maxAgeHours * 60 * 60 * 1000));
}
if (tpuUrl) {
  jobs.after('tpu-sync-initial', 5000, () => cnjTables.syncDue());
  jobs.every('tpu-sync', Number(process.env.LAW_TPU_SYNC_INTERVAL_MS ?? 6 * 60 * 60 * 1000), () => cnjTables.syncDue());
}
// Os jobs diários rodam no relógio de cada unidade (REI-836): uma vez por fuso em uso, no horário local pedido.
const unitZones = () => activeUnitZones(database);
// Retrato diário da Central: uma gravação por dia, às 00:05 do fuso da unidade. Repetir no mesmo dia não duplica (ON DUPLICATE KEY).
const centralSnapshots = new CentralSnapshotService(database);
jobs.dailyInZones('central-snapshot', 0, 5, unitZones, (zone) => centralSnapshots.runDaily(new Date(), zone));
// Registro diário do painel do Início (REI-895): às 00:05 do fuso da unidade. Ao subir o servidor só os andamentos são
// refeitos: a contagem do dia gravada fora da hora marcada dependeria de quando o servidor reiniciou.
const processDaily = new ProcessDailyRecorder(database);
jobs.after('process-movements-initial', 25_000, () => processDaily.refreshMovements());
jobs.dailyInZones('process-daily', 0, 5, unitZones, (zone) => processDaily.runInZone(zone));
// Subida de prioridade por atraso das tarefas de modelo: ao subir o servidor e depois todo dia às 00:10 do fuso da unidade.
const taskEscalation = new TaskEscalationService(database);
jobs.after('task-escalation-initial', 20_000, () => taskEscalation.runDue());
jobs.dailyInZones('task-escalation', 0, 10, unitZones, (zone) => taskEscalation.runDue(new Date(), zone));
// Prazos e Agenda (REI-717): ao subir o servidor e depois todo dia às 00:05 do fuso da unidade, leva ao dia útil as tarefas abertas que vencem em dia sem expediente.
jobs.after('deadline-adjustment-initial', 15_000, () => deadlineAdjuster.run());
jobs.dailyInZones('deadline-adjustment', 0, 5, unitZones, (zone) => deadlineAdjuster.runInZone(zone));
// Revisões das listas de controle: ao subir e de hora em hora, abre a expedição do que entrou no prazo de aviso. Repetir não duplica.
jobs.after('control-reviews-initial', 30_000, () => controlReviews.run());
jobs.every('control-reviews', 60 * 60 * 1000, () => controlReviews.run());
// Relações das listas de controle: prepara a do mês anterior no dia definido e lembra a chefia do que espera conferência.
const controlReports = new ControlReportRoutine(database, new AuthorizationService(database, cpfIdentitySecret), { secret: cpfIdentitySecret });
jobs.after('control-reports-initial', 45_000, () => controlReports.run());
jobs.every('control-reports', 60 * 60 * 1000, () => controlReports.run());
// Envio das relações aprovadas, a cada minuto, e fim da guarda do PDF. Sem e-mail configurado (LAW_MESSAGING_MODE=live), nada sai.
const controlReportCourier = new ControlReportCourier(database, controlReports, readControlReportMailer(process.env));
jobs.every('control-report-delivery', 60 * 1000, () => controlReportCourier.deliver());
jobs.after('control-report-retention-initial', 60_000, () => controlReportCourier.expire());
jobs.every('control-report-retention', 6 * 60 * 60 * 1000, () => controlReportCourier.expire());
// Auditoria (REI-839): todo dia às 03:30 UTC copia para o arquivo frio os eventos que passaram da janela da tela, sem alterar o registro.
const auditArchiver = new AuditArchiver(database);
jobs.dailyInZones('audit-archive', 3, 30, async () => ['UTC'], () => auditArchiver.run());
// Central de avisos (REI-840): os avisos "na hora" saem a cada 5 minutos e o resumo do dia às 07:00 do fuso de cada unidade,
// com os avisos de tarefas que antes só saíam pelo botão. Sem canal configurado, os dois jobs não enviam nada.
const noticeDispatcher = new NoticeDispatcher(database, new AuthorizationService(database, cpfIdentitySecret), readMessagingConfig(process.env).adapters);
jobs.every('notice-immediate', Number(process.env.LAW_NOTICE_INTERVAL_MS ?? 5 * 60 * 1000), () => noticeDispatcher.runImmediate());
// Avisos de vencimento da lotação (REI-845) antes do resumo diário, para entrarem no e-mail do mesmo dia.
const accessExpiry = new AccessExpiryNotifier(database);
jobs.dailyInZones('access-expiry-notices', 6, 30, unitZones, (zone) => accessExpiry.runInZone(zone));
// Leis penais (28/12/2026): uma leitura por dia no Planalto, antes dos avisos, e uma ao subir se a última já envelheceu.
const penalWatcher = new PenalWatcher(database);
jobs.after('penal-law-watch-initial', 2 * 60_000, () => penalWatcher.runIfStale());
jobs.dailyInZones('penal-law-watch', 8, 10, async () => ['UTC'], () => penalWatcher.run());
// Prescrição (28/12/2026), também antes do resumo diário.
const prescriptions = new PrescriptionNotifier(database, new AuthorizationService(database, cpfIdentitySecret));
jobs.dailyInZones('prescription-notices', 6, 40, unitZones, (zone) => prescriptions.runInZone(zone));
// Antes do resumo das 7h, para o aviso do dia seguir no e-mail da manhã.
const idleNotices = new IdleNotifier(database, new AuthorizationService(database, cpfIdentitySecret));
jobs.dailyInZones('idle-notices', 6, 45, unitZones, (zone) => idleNotices.runInZone(zone));
// Prisão ou soltura que o DataJud indica e a ficha não registra (01/01/2027).
const custodySignalNotices = new CustodySignalNotifier(database, new AuthorizationService(database, cpfIdentitySecret));
jobs.dailyInZones('custody-signal-notices', 6, 48, unitZones, (zone) => custodySignalNotices.runInZone(zone));
// Lembrete quinzenal do período beta, antes do resumo do dia.
const betaReminder = new BetaReminder(database);
jobs.dailyInZones('beta-reminders', 6, 50, unitZones, (zone) => betaReminder.runInZone(zone));
// Andamento das sugestões e unidades no beta: o Law busca no Cloud, que guarda as duas coisas.
if (cloudService && oidcIssuer) {
  const suggestionSync = new SuggestionSync(database, cloudService, oidcIssuer);
  jobs.every('suggestion-sync', 5 * 60 * 1000, () => suggestionSync.run(), 10_000);
}
jobs.dailyInZones('notice-digest', 7, 0, unitZones, (zone) => noticeDispatcher.runDigest(zone));
// De hora em hora: as cinco tentativas de uma entrega cobrem a manhã.
jobs.every('notice-digest-whatsapp', 60 * 60 * 1000, async () => { for (const zone of new Set(await unitZones())) await noticeDispatcher.retryWhatsAppDigest(zone); });
jobs.every('rate-limit-prune', 10 * 60 * 1000, () => pruneRateLimitBuckets(database));
// Códigos vencidos do e-mail dos avisos.
jobs.every('notice-contact-codes', 60 * 60 * 1000, () => deleteExpiredContactCodes(database, Date.now()));
jobs.every('whatsapp-links', 60 * 60 * 1000, async () => { await deleteExpiredWhatsAppLinks(database, Date.now()); await deleteFormerMemberNumbers(database, Date.now()); });
jobs.every('whatsapp-low-credits', 30 * 60 * 1000, () => noticeLowCredits(database, new AuthorizationService(database, cpfIdentitySecret)));
// Modelo de mensagem ainda aprovado e cobrado como aviso de serviço: fora disso, o envio para.
if (whatsApp) jobs.every('whatsapp-template', 15 * 60 * 1000, async () => {
  const result = await checkWhatsAppTemplate(database, whatsApp);
  if (result !== 'ready') app.log.error({ result }, 'whatsapp template is not ready');
}, 15_000);
// Créditos do WhatsApp debitados por mensagem que não saiu.
jobs.every('message-credit-refunds', 60 * 60 * 1000, () => refundUnsent(database));
// Pessoa mestre (REI-842): sinal de documento parcial das linhas antigas, em lotes de 500 a cada 6 horas; sem linhas, não faz nada.
const documentHints = new PersonDocumentHintBackfill(database, cpfIdentitySecret);
jobs.every('person-document-hints', Number(process.env.LAW_PERSON_HINT_INTERVAL_MS ?? 6 * 60 * 60 * 1000), () => documentHints.run());
// Sessões vencidas (prazo total ou inatividade), sessões de suporte vencidas e tokens OIDC consumidos saem do banco a cada 15 min.
jobs.every('session-cleanup', Number(process.env.LAW_SESSION_CLEANUP_INTERVAL_MS ?? 15 * 60 * 1000), async () => {
  const removed = await sessionStore.deleteExpired(Date.now());
  if (removed > 0) app.log.info({ removed }, 'expired sessions removed');
  // Identificadores de uso único das chamadas internas do Cloud (REI-791) já fora da janela de tolerância.
  const nonces = await deleteExpiredInternalNonces(database, Date.now());
  if (nonces > 0) app.log.info({ removed: nonces }, 'expired internal nonces removed');
  await deleteEndedPlatformNotices(database, Date.now());
}, 60_000);

const port = Number(process.env.PORT ?? 3401);
const host = process.env.HOST ?? '127.0.0.1';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT deve ser um inteiro entre 1 e 65535.');
}

// PM2 e o systemd encerram com SIGTERM (ou SIGINT no reload): fecha o servidor, para os jobs e só então solta o banco.
// Sem isto o processo era morto no meio de uma requisição ou de uma gravação de job.
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;
const shutdown = (signal: NodeJS.Signals): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  const forced = setTimeout(() => { app.log.error('shutdown timed out; exiting'); process.exit(1); }, SHUTDOWN_TIMEOUT_MS);
  forced.unref();
  app.close().then(() => { clearTimeout(forced); process.exit(0); }, (error) => { app.log.error({ err: error }, 'shutdown failed'); process.exit(1); });
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

try {
  await app.listen({ port, host });
  // PM2 com wait_ready só derruba a instância anterior quando esta já atende (deploy/law-dev/ecosystem.config.cjs).
  process.send?.('ready');
} catch (error) {
  app.log.error({ err: error }, 'listen failed');
  process.exitCode = 1;
}
