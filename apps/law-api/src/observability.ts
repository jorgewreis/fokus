import { randomUUID } from 'node:crypto';
import type { FastifyError, FastifyInstance, FastifyServerOptions } from 'fastify';

const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/** Usa o identificador recebido quando seguro; caso contrário, gera um novo (REI-500). */
export function requestIdFrom(incoming: unknown): string {
  return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

/** Opções de log: nunca registra cookies, credenciais nem o token CSRF (REI-500). */
export const lawLoggerOptions = {
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
    censor: '[redacted]',
  },
};

export function lawFastifyOptions(logger: boolean): FastifyServerOptions {
  return {
    logger: logger ? lawLoggerOptions : false,
    genReqId: (request) => requestIdFrom(request.headers[REQUEST_ID_HEADER]),
  };
}

/**
 * Erros internos não expõem mensagem ao cliente; o identificador da requisição permite
 * cruzar a resposta com o registro do servidor.
 */
export function registerErrorBoundary(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header(REQUEST_ID_HEADER, request.id);
    return payload;
  });
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode < 500) return reply.send(error);
    request.log.error({ err: error }, 'request failed');
    return reply.header('Cache-Control', 'no-store').code(500).send({
      error: 'internal_error',
      requestId: request.id,
    });
  });
}
