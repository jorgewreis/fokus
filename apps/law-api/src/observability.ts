import { randomUUID } from 'node:crypto';
import { LogController, type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import pino from 'pino';
import { resolveDomainError } from './http-errors.js';

const REQUEST_ID_HEADER = 'x-request-id';
const TRUST_PROXY_KEYWORDS: ReadonlySet<string> = new Set(['loopback', 'linklocal', 'uniquelocal']);
const DIAGNOSTIC_CODE = /^(?:FST_ERR_[A-Z0-9_]+|ER_[A-Z0-9_]+|E(?:CONNREFUSED|CONNRESET|TIMEDOUT|HOSTUNREACH|PIPE)|ENOTFOUND)$/;

// Mensagem, stack, causa e campos do driver podem trazer SQL, URLs, valores e credenciais.
export const lawLoggerOptions = {
  serializers: {
    err(error: unknown) {
      if (!error || typeof error !== 'object') return { type: 'error' };
      const code = 'code' in error ? error.code : undefined;
      return { type: 'error', ...(typeof code === 'string' && DIAGNOSTIC_CODE.test(code) ? { code } : {}) };
    },
  },
};

class LawRequestLog extends LogController {
  constructor() {
    // Os logs padrão incluem o caminho concreto, inclusive para rotas desconhecidas.
    super({ disableRequestLogging: true });
  }

  override requestCompleted(error: Error | null | undefined, request: FastifyRequest, reply: FastifyReply): void {
    const entry = {
      method: request.method,
      route: request.routeOptions.url ?? '<unmatched>',
      statusCode: reply.statusCode,
      responseTime: reply.elapsedTime,
    };
    if (error) request.log.error({ ...entry, err: error }, 'request errored');
    else request.log.info(entry, 'request completed');
  }
}

/**
 * Logger da API em produção. O PM2 separa stdout e stderr em arquivos distintos e `pm2 logs --err` só mostra o segundo:
 * sem isto, o erro registrado pelo Fastify ficava no out.log e passava despercebido (REI-694). Avisos e informações vão
 * ao stdout; erros e fatais, ao stderr; cada registro sai num só destino (`dedupe`).
 */
export function createLawLogger(level: string = process.env.LAW_LOG_LEVEL ?? 'info'): pino.Logger {
  return pino({ ...lawLoggerOptions, level }, pino.multistream([
    { level, stream: process.stdout },
    { level: 'error', stream: process.stderr },
  ], { dedupe: true }));
}

/**
 * Limites explícitos do servidor (etapa 3 do plano de 12/12). O maior corpo legítimo da API são textos de 16 KiB e listas
 * de 100 itens; 1 MiB (o padrão do Fastify, agora declarado) cobre isso com folga e corta despejo de carga. O tempo
 * para receber a requisição inteira vale para cabeçalhos e corpo; o padrão do Fastify (zero) deixaria conexões lentas
 * presas para sempre.
 */
export const LAW_BODY_LIMIT_BYTES = 1_048_576;
export const LAW_REQUEST_TIMEOUT_MS = 30_000;

export function lawFastifyOptions(logger: boolean, trustProxy: FastifyServerOptions['trustProxy'] = false): FastifyServerOptions {
  return {
    ...(logger ? { loggerInstance: createLawLogger() } : { logger: false }),
    // O proxy correlaciona pelo cabeçalho da resposta. Um ID enviado pelo cliente pode conter dados pessoais.
    genReqId: () => randomUUID(),
    logController: new LawRequestLog(),
    trustProxy,
    bodyLimit: LAW_BODY_LIMIT_BYTES,
    requestTimeout: LAW_REQUEST_TIMEOUT_MS,
  };
}

/**
 * Lê LAW_TRUST_PROXY: quais proxies reversos podem informar o endereço do cliente em X-Forwarded-For.
 * Sem isso, atrás do nginx todo cliente aparece como 127.0.0.1 e divide o mesmo limite de tentativas.
 * Aceita `loopback`, `linklocal`, `uniquelocal` ou uma lista de endereços/faixas CIDR. Recusa `true`, `*` e contagem de
 * saltos: confiar em todo salto deixa o cliente escolher o próprio endereço e escapar do limite.
 */
export function parseTrustProxy(value: string | undefined): FastifyServerOptions['trustProxy'] {
  const text = value?.trim() ?? '';
  if (text === '') return false;
  const items = text.split(',').map((item) => item.trim()).filter(Boolean);
  const valid = (item: string) => TRUST_PROXY_KEYWORDS.has(item) || (/^[0-9A-Fa-f:.]+(\/\d{1,3})?$/.test(item) && /[.:]/.test(item));
  if (items.length === 0 || !items.every(valid)) {
    throw new Error('LAW_TRUST_PROXY deve ser "loopback", "linklocal", "uniquelocal" ou uma lista de endereços/faixas CIDR (nunca true, * ou número de saltos).');
  }
  return items.length === 1 ? items[0] : items;
}

export type SecurityHeaderOptions = {
  /** HSTS: só em produção, atrás do TLS do proxy. Um ano e subdomínios, como o vhost do CloudPanel (deploy/law-dev/README.md). */
  strictTransportSecurity?: boolean;
};

/** Cabeçalhos de uma API que só devolve JSON: nada de sniffing, referer, recursos de dispositivo, moldura ou carga ativa. */
export function registerSecurityHeaders(app: FastifyInstance, { strictTransportSecurity = false }: SecurityHeaderOptions = {}): void {
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (strictTransportSecurity) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    return payload;
  });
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
    // Erro de domínio declarado pela rota ou pelo módulo (http-errors.ts): resposta conhecida, sem registro de erro.
    const domain = resolveDomainError(error, request.routeOptions.config.errors, app.hasDecorator('domainErrors') ? app.domainErrors : []);
    if (domain) return reply.header('Cache-Control', 'no-store').code(domain.statusCode).send(domain.body);
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode < 500) return reply.send(error);
    request.log.error({ err: error }, 'request failed');
    return reply.header('Cache-Control', 'no-store').code(500).send({
      error: 'internal_error',
      requestId: request.id,
    });
  });
}
