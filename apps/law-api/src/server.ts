import Fastify from 'fastify';
import cors from '@fastify/cors';
import { healthResponseSchema } from '@fokus/contracts';

const app = Fastify({ logger: true });
const corsOrigin = process.env.CORS_ORIGIN;

if (corsOrigin) {
  const origin = new URL(corsOrigin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== corsOrigin) {
    throw new Error('CORS_ORIGIN deve ser uma origem HTTP(S) válida, sem caminho.');
  }
}

await app.register(cors, {
  origin: corsOrigin || false,
  credentials: false,
});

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
