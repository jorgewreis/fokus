/**
 * OpenAPI da law-api (etapa 3 do plano de 12/12/2026), gerado dos schemas que as rotas já declaram. O documento
 * versionado fica em `apps/law-api/openapi.json` (`npm run openapi:law-api` o regrava; um teste recusa divergência).
 * Com LAW_API_DOCS=on a API também serve `/openapi.json` e a referência navegável em `/docs`, públicos: só em
 * desenvolvimento e homologação, nunca por padrão.
 */
import type { FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';
import scalar from '@scalar/fastify-api-reference';

export const LAW_API_VERSION = '1.0.0-piloto';

/** Etiquetas por prefixo de rota: o primeiro segmento, ou o recurso dentro de `/workspaces/:spaceId/`. */
const TAGS: Record<string, string> = {
  auth: 'Sessão e autorização', authorization: 'Sessão e autorização',
  people: 'Pessoas', processes: 'Processos', 'process-sectors': 'Processos', 'sector-move-acts': 'Processos', 'penal-provisions': 'Processos', 'penal-watch': 'Processos', 'cnj-tables': 'Tabelas do CNJ',
  'task-catalog': 'Catálogo de tarefas', 'task-types': 'Catálogo de tarefas', 'task-models': 'Catálogo de tarefas', 'hierarchy-rules': 'Catálogo de tarefas',
  'expedition-catalog': 'Expedições', 'expedition-templates': 'Expedições', 'expedition-template-drafts': 'Expedições', 'document-numbers': 'Expedições', 'document-types': 'Expedições', expeditions: 'Expedições', 'standalone-tasks': 'Expedições',
  'control-lists': 'Listas de controle', 'work-items': 'Tarefas', 'work-listing': 'Tarefas', tasks: 'Tarefas', 'ordering-weights': 'Tarefas', 'assignment-candidates': 'Tarefas', allocations: 'Tarefas',
  signatures: 'Assinaturas', notifications: 'Avisos', notices: 'Avisos', 'message-preview': 'Mensagens externas', messages: 'Mensagens externas',
  compliance: 'Cumprimento', consultations: 'Consultas aos tribunais', 'movement-links': 'Movimentações',
  audit: 'Auditoria', analytics: 'Painéis', central: 'Painéis', 'space-configuration': 'Espaço de trabalho', workspaces: 'Espaço de trabalho',
  agenda: 'Agenda', sectors: 'Setores', unit: 'Unidade', me: 'Preferências', home: 'Início', health: 'Saúde', internal: 'Ingestões do Cloud',
  suggestions: 'Sugestões', 'expedition-list': 'Expedições', 'signature-settings': 'Assinaturas', members: 'Tarefas',
};

/** Rota sem módulo conhecido: aparece no documento para ser etiquetada, nunca escondida. */
export const OTHER_TAG = 'Outros';

export function tagFor(url: string): string {
  const segments = url.split('/').filter(Boolean);
  const inWorkspace = segments[0] === 'workspaces' && segments[1]?.startsWith(':') ? segments[2] : undefined;
  const inProcess = segments[0] === 'processes' && segments[1]?.startsWith(':') ? segments[2] : undefined;
  const key = inWorkspace ?? inProcess ?? segments[0] ?? '';
  return TAGS[key] ?? TAGS[segments[0] ?? ''] ?? OTHER_TAG;
}

export type OpenApiOptions = {
  /** Serve `/openapi.json` e `/docs` sem sessão. Só com LAW_API_DOCS=on. */
  serveDocs: boolean;
};

/** Registra antes das rotas: o @fastify/swagger coleta cada uma no `onRoute`. */
export async function registerOpenApi(app: FastifyInstance, { serveDocs }: OpenApiOptions): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Fokus Law API',
        version: LAW_API_VERSION,
        description: 'API do Fokus Law. Toda rota fora de /health e /internal exige a sessão em cookie (login pelo Fokus Cloud) e, '
          + 'quando declara permissão, o perfil ativo com ela; erros vêm como `{ "error": "<código>" }` '
          + '(docs/architecture/law-api-http-conventions.md).',
      },
      tags: [...new Set([...Object.values(TAGS), OTHER_TAG])].sort().map((name) => ({ name })),
      components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'law_session' } } },
    },
    transform: ({ schema, url }) => {
      const route = (schema ?? {}) as Record<string, unknown> & { tags?: string[]; hide?: boolean };
      return { schema: { ...route, tags: route.tags ?? [tagFor(url)], hide: route.hide ?? url.startsWith('/docs') }, url };
    },
  });
  if (!serveDocs) return;
  await app.register(async (docs) => {
    // Rotas da documentação: públicas, fora do próprio documento e com CSP que deixa a página carregar seu script e estilo.
    docs.addHook('onRoute', (route) => {
      route.config = { ...route.config, auth: 'public' };
      route.schema = { ...route.schema, hide: true };
    });
    docs.addHook('onSend', async (_request, reply, payload) => {
      reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'");
      return payload;
    });
    docs.get('/openapi.json', async () => app.swagger());
    await docs.register(scalar, { routePrefix: '/docs', configuration: { url: '/openapi.json' } });
  });
}
