import { describe, expect, it, vi } from 'vitest';
import { PostalCodeService, PostalCodeUnavailableError, registerPostalCodeRoutes, type PostalCodeFetch } from '../src/postal-codes.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const itabuna = { cep: '45600-000', logradouro: 'Avenida Sintética', complemento: '', bairro: 'Centro', localidade: 'Itabuna', uf: 'BA' };

describe('PostalCodeService', () => {
  it('reads ViaCEP into the registration fields and keeps the answer for a day', async () => {
    let now = 0;
    const transport = vi.fn<PostalCodeFetch>(async () => json(200, itabuna));
    const service = new PostalCodeService(transport, () => now);
    const expected = { postalCode: '45600000', street: 'Avenida Sintética', district: 'Centro', city: 'Itabuna', state: 'BA' };
    expect(await service.lookup('45600000')).toEqual(expected);
    expect(transport).toHaveBeenCalledWith('https://viacep.com.br/ws/45600000/json/', expect.objectContaining({ headers: { accept: 'application/json' } }));
    now = 60_000;
    expect(await service.lookup('45600000')).toEqual(expected);
    expect(transport).toHaveBeenCalledTimes(1);
    now = 25 * 60 * 60 * 1000;
    await service.lookup('45600000');
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('tells a missing CEP apart from a failing service', async () => {
    expect(await new PostalCodeService(async () => json(200, { erro: true })).lookup('99999999')).toBeNull();
    expect(await new PostalCodeService(async () => json(200, { erro: 'true' })).lookup('99999999')).toBeNull();
    await expect(new PostalCodeService(async () => json(502, {})).lookup('45600000')).rejects.toBeInstanceOf(PostalCodeUnavailableError);
    await expect(new PostalCodeService(async () => { throw new TypeError('fetch failed'); }).lookup('45600000')).rejects.toBeInstanceOf(PostalCodeUnavailableError);
    await expect(new PostalCodeService(async () => json(200, { uf: 'BA' })).lookup('45600000')).rejects.toBeInstanceOf(PostalCodeUnavailableError);
  });
});

describe('GET /people/postal-codes/:cep', () => {
  function app(permissions: Parameters<typeof syntheticAuthorization>[0], transport: PostalCodeFetch) {
    const instance = buildRouteTestApp({ authorization: syntheticAuthorization(permissions) });
    registerPostalCodeRoutes(instance, new PostalCodeService(transport));
    return instance;
  }

  it('answers only to who registers people, and only for eight digits', async () => {
    const transport = vi.fn<PostalCodeFetch>(async () => json(200, itabuna));
    expect((await app(['person.read'], transport).inject('/people/postal-codes/45600000')).statusCode).toBe(403);
    const allowed = app(['person.manage'], transport);
    const found = await allowed.inject('/people/postal-codes/45600000');
    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ city: 'Itabuna', state: 'BA' });
    expect(found.headers['cache-control']).toBe('no-store');
    expect((await allowed.inject('/people/postal-codes/4560-000')).statusCode).toBe(400);
  });

  it('answers 404 for a CEP that does not exist and 503 when ViaCEP fails', async () => {
    expect((await app(['person.manage'], async () => json(200, { erro: true })).inject('/people/postal-codes/99999999')).json()).toEqual({ error: 'postal_code_not_found' });
    const down = await app(['person.manage'], async () => json(500, {})).inject('/people/postal-codes/45600000');
    expect(down.statusCode).toBe(503);
    expect(down.json()).toEqual({ error: 'postal_code_unavailable' });
  });
});
