/**
 * Tradução de erro de domínio em resposta HTTP num só lugar (etapa 3 do plano de 12/12).
 *
 * Cada módulo declara uma vez, com `registerDomainErrors`, o status e o código de cada classe de erro que o seu serviço
 * lança. Uma rota que precise de outro código para a mesma classe (o mesmo "não encontrado" é `work_item_not_found`
 * numa rota e `expedition_not_found` em outra) declara a sobrescrita em `config.errors`. O handler central
 * (`registerErrorBoundary`) procura a classe mais específica na cadeia de protótipos do erro, primeiro na rota e
 * depois no registro do módulo, e responde com `Cache-Control: no-store`. O que não casar segue para o 500 genérico.
 */
import type { FastifyInstance } from 'fastify';

/** Construtor de erro aceito no mapeamento; `never[]` aceita qualquer lista de parâmetros sem recorrer a `any`. */
export type DomainErrorClass = abstract new (...args: never[]) => Error;

export type DomainErrorReply = { statusCode: number; body: Record<string, unknown> };

export type DomainErrorMapping =
  | readonly [DomainErrorClass, number, string]
  | readonly [DomainErrorClass, (error: Error) => DomainErrorReply];

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Sobrescritas desta rota: valem antes do registro do módulo para a mesma classe. */
    errors?: readonly DomainErrorMapping[];
  }
  interface FastifyInstance {
    domainErrors: DomainErrorMapping[];
  }
}

/** Erro já no formato HTTP, para regras novas que não têm classe de domínio própria (ex.: cursor de paginação inválido). */
export class LawHttpError extends Error {
  constructor(readonly statusCode: number, readonly code: string, readonly extra: Record<string, unknown> = {}) {
    super(code);
    this.name = 'LawHttpError';
  }

  toReply(): DomainErrorReply {
    return { statusCode: this.statusCode, body: { error: this.code, ...this.extra } };
  }
}

/** Soma os mapeamentos de um módulo ao registro da aplicação. Pode ser chamado várias vezes, uma por módulo. */
export function registerDomainErrors(app: FastifyInstance, mappings: readonly DomainErrorMapping[]): void {
  if (!app.hasDecorator('domainErrors')) app.decorate('domainErrors', []);
  app.domainErrors.push(...mappings);
}

function replyOf(mapping: DomainErrorMapping, error: Error): DomainErrorReply {
  if (mapping.length === 3) return { statusCode: mapping[1], body: { error: mapping[2] } };
  return mapping[1](error);
}

/**
 * Encontra a resposta de um erro: a classe mais específica vence (uma subclasse de `TypeError` mapeada não cai no
 * mapeamento genérico de `TypeError`), e na mesma classe a rota vence o módulo.
 */
export function resolveDomainError(error: unknown, routeMappings: readonly DomainErrorMapping[] = [],
  appMappings: readonly DomainErrorMapping[] = []): DomainErrorReply | null {
  if (!(error instanceof Error)) return null;
  if (error instanceof LawHttpError) return error.toReply();
  const candidates = [...routeMappings, ...appMappings];
  if (candidates.length === 0) return null;
  for (let proto: object | null = Object.getPrototypeOf(error); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    const type = (proto as { constructor: unknown }).constructor;
    if (type === Error) break;
    const hit = candidates.find((mapping) => mapping[0] === type);
    if (hit) return replyOf(hit, error);
  }
  return null;
}
