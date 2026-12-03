import Fastify from 'fastify';
import { healthResponseSchema } from '@fokus/contracts';

const app = Fastify({ logger: true });

app.get('/health', {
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
