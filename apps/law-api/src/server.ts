import Fastify from 'fastify';
import cors from '@fastify/cors';
import { randomBytes } from 'node:crypto';
import { healthResponseSchema } from '@fokus/contracts';
import { createCloudOidcVerifier } from '@fokus/auth/oidc';
import { registerLawAuthentication } from './auth.js';
import { readLegacyBridgeConfig, registerLegacyBridge } from './legacy-bridge.js';
import { MysqlLegacyBridgeStore } from './legacy-bridge-store.js';
import { createSecretBox } from './totp.js';
import { registerAuthorization } from './authorization.js';
import { registerProcessRoutes } from './processes.js';
import { registerTaskCatalogRoutes } from './task-catalog.js';
import { registerExpeditionRoutes } from './expeditions.js';
import { registerWorkListingRoutes } from './work-listing.js';
import { registerOrderingRoutes } from './ordering.js';
import { registerAllocationRoutes } from './allocation.js';
import { registerSignatureRoutes } from './signatures.js';
import { registerAuditTrailRoutes } from './audit-trail.js';
import { registerAllocationRuleRoutes } from './allocation-rules.js';
import { createLawDatabase, readLawDatabaseConfig } from './database.js';
import { MysqlLawSessionStore } from './mysql-session-store.js';
import { createMysqlTenantScopedRepository, MysqlLawProfileStore, MysqlTenantContextResolver } from './tenancy.js';

const app = Fastify({ logger: true });
const nodeEnv = process.env.NODE_ENV ?? 'development';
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

const legacyBridgeConfig = readLegacyBridgeConfig();
// O módulo da Vara abre num iframe do site ios1vcrime.com.br, outro site: cookies particionados (CHIPS).
const cookieSite = process.env.LAW_COOKIE_SITE === 'cross-site-embed' ? 'cross-site-embed' as const : 'strict' as const;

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
const sessionStore = new MysqlLawSessionStore(database);
const tenantContextResolver = new MysqlTenantContextResolver(database, cpfIdentitySecret);
const profileStore = new MysqlLawProfileStore(database);
registerLawAuthentication(app, {
  store: sessionStore,
  tenantContextResolver,
  profileStore,
  csrfSecret,
  cpfIdentitySecret,
  allowedOrigin: corsOrigin || null,
  secureCookies: nodeEnv === 'production',
  cookieSite,
  oidcVerifier,
});
if (legacyBridgeConfig) {
  registerLegacyBridge(app, {
    config: legacyBridgeConfig,
    store: sessionStore,
    bridgeStore: new MysqlLegacyBridgeStore(database),
    secretBox: createSecretBox(legacyBridgeConfig.totpEncryptionKey),
    tenantContextResolver,
    profileStore,
    cpfIdentitySecret,
    webOrigin: corsOrigin || null,
    secureCookies: nodeEnv === 'production',
    cookieSite,
  });
}
registerAuthorization(app, database, cpfIdentitySecret);
registerProcessRoutes(app, database);
registerTaskCatalogRoutes(app, database);
registerExpeditionRoutes(app, database);
registerWorkListingRoutes(app, database);
registerOrderingRoutes(app, database);
registerAllocationRuleRoutes(app, database);
registerAllocationRoutes(app, database);
registerSignatureRoutes(app, database);
registerAuditTrailRoutes(app, database);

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
