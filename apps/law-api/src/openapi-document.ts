/** Monta a API inteira sem banco só para extrair o OpenAPI; usado pelo script e pelo teste-guarda. */
import Fastify from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { OpenAPIV3_1 } from 'openapi-types';
import { CnjTableService } from './cnj-tables.js';
import { CourtConsultationService } from './court-consultations.js';
import { registerLawRoutes } from './law-routes.js';
import { registerOpenApi } from './openapi.js';
import { DEFAULT_SUPPORT_ACCESSES } from './support-tickets.js';

const noDatabase = (): never => { throw new Error('a geração do OpenAPI não consulta o banco'); };

export async function buildOpenApiDocument(): Promise<OpenAPIV3_1.Document> {
  const pool = { execute: noDatabase, query: noDatabase, getConnection: noDatabase } as unknown as Pool;
  const app = Fastify({ logger: false });
  await registerOpenApi(app, { serveDocs: false });
  registerLawRoutes(app, {
    database: pool,
    cpfIdentitySecret: 'openapi-generation-only-secret-32-bytes!!',
    courtService: new CourtConsultationService(pool, []),
    cnjTables: new CnjTableService(pool, null),
    adjustDeadlines: async () => undefined,
    portalUrl: null,
    unitProjection: { secret: 'openapi-generation-only-secret-32-bytes!!', issuer: 'https://cloud.example.invalid', supportAccessLimit: DEFAULT_SUPPORT_ACCESSES },
    cloudService: null,
    pingDatabase: async () => undefined,
  });
  await app.ready();
  const document = app.swagger() as OpenAPIV3_1.Document;
  await app.close();
  return document;
}
