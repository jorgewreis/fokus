import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { LawHttpError, registerDomainErrors, resolveDomainError } from '../src/http-errors.js';
import { buildRouteTestApp } from './helpers/route-app.js';

class NotFoundError extends Error {}
class ClosedError extends Error {}
class FieldError extends TypeError {}
class DetailedError extends Error { constructor(readonly reason: string) { super(reason); } }

describe('resolveDomainError', () => {
  it('casa a classe exata e devolve status e código', () => {
    expect(resolveDomainError(new NotFoundError(), [], [[NotFoundError, 404, 'not_found']])).toEqual({ statusCode: 404, body: { error: 'not_found' } });
  });

  it('prefere a classe mais específica mesmo quando a genérica está na rota', () => {
    const route = [[TypeError, 422, 'invalid_change']] as const;
    const moduleTable = [[FieldError, 422, 'invalid_custom_field']] as const;
    expect(resolveDomainError(new FieldError(), route, moduleTable)?.body).toEqual({ error: 'invalid_custom_field' });
    expect(resolveDomainError(new TypeError('x'), route, moduleTable)?.body).toEqual({ error: 'invalid_change' });
  });

  it('na mesma classe a rota vence o módulo', () => {
    const route = [[NotFoundError, 404, 'expedition_not_found']] as const;
    const moduleTable = [[NotFoundError, 404, 'work_item_not_found']] as const;
    expect(resolveDomainError(new NotFoundError(), route, moduleTable)?.body).toEqual({ error: 'expedition_not_found' });
    expect(resolveDomainError(new NotFoundError(), [], moduleTable)?.body).toEqual({ error: 'work_item_not_found' });
  });

  it('aceita função para erros com detalhe e nunca mapeia Error puro', () => {
    const moduleTable = [[DetailedError, (error: Error) => ({ statusCode: 409, body: { error: 'conflict', reason: (error as DetailedError).reason } })]] as const;
    expect(resolveDomainError(new DetailedError('x'), [], moduleTable)).toEqual({ statusCode: 409, body: { error: 'conflict', reason: 'x' } });
    expect(resolveDomainError(new Error('boom'), [], [[Error as never, 400, 'never']])).toBeNull();
    expect(resolveDomainError('texto', [], moduleTable)).toBeNull();
  });

  it('LawHttpError já traz a resposta', () => {
    expect(resolveDomainError(new LawHttpError(400, 'invalid_cursor', { hint: 'x' }))).toEqual({ statusCode: 400, body: { error: 'invalid_cursor', hint: 'x' } });
  });
});

describe('handler central de erros', () => {
  let app: FastifyInstance;
  afterEach(async () => app?.close());

  it('responde o erro de domínio com no-store e deixa o resto para o 500 genérico', async () => {
    app = buildRouteTestApp();
    registerDomainErrors(app, [[NotFoundError, 404, 'not_found']]);
    registerDomainErrors(app, [[ClosedError, 409, 'closed']]);
    app.get('/missing', async () => { throw new NotFoundError(); });
    app.get('/closed', { config: { errors: [[ClosedError, 409, 'work_item_closed']] } }, async () => { throw new ClosedError(); });
    app.get('/http', async () => { throw new LawHttpError(400, 'invalid_cursor'); });
    app.get('/unknown', async () => { throw new RangeError('interno'); });
    const missing = await app.inject('/missing');
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['cache-control']).toBe('no-store');
    expect(missing.json()).toEqual({ error: 'not_found' });
    expect((await app.inject('/closed')).json()).toEqual({ error: 'work_item_closed' });
    expect((await app.inject('/http')).statusCode).toBe(400);
    const unknown = await app.inject('/unknown');
    expect(unknown.statusCode).toBe(500);
    expect(unknown.json()).toMatchObject({ error: 'internal_error' });
  });
});
