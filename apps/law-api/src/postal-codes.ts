import type { FastifyInstance } from 'fastify';

/** Endereço de um CEP, no formato do cadastro de pessoas: só o que o formulário preenche. */
export type PostalCodeAddress = { postalCode: string; street: string; district: string; city: string; state: string };
export type PostalCodeFetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;

const VIACEP = 'https://viacep.com.br/ws';
const TIMEOUT_MS = 4000;
const CACHE_MAX = 500;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export class PostalCodeUnavailableError extends Error {}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Consulta de CEP pelo ViaCEP (serviço público, sem chave), feita pela API e não pelo navegador: a página só fala com a
 * própria origem (CSP `connect-src 'self'`), e o CEP consultado não vai a terceiros junto com a sessão de ninguém.
 * Guarda as respostas por 24 h na memória do processo, porque endereço de CEP quase nunca muda.
 */
export class PostalCodeService {
  private readonly cache = new Map<string, { at: number; address: PostalCodeAddress | null }>();

  constructor(private readonly transport: PostalCodeFetch = (url, init) => fetch(url, init), private readonly now = () => Date.now()) {}

  /** Endereço do CEP (oito dígitos), `null` quando o CEP não existe; lança `PostalCodeUnavailableError` se o serviço falhar. */
  async lookup(digits: string): Promise<PostalCodeAddress | null> {
    const cached = this.cache.get(digits);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return cached.address;
    let body: unknown;
    try {
      const response = await this.transport(`${VIACEP}/${encodeURIComponent(digits)}/json/`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
      // O ViaCEP responde 400 para formato inválido; o formato já foi conferido aqui, então trata como CEP inexistente.
      if (response.status === 400) return this.remember(digits, null);
      if (!response.ok) throw new PostalCodeUnavailableError(`viacep answered ${response.status}`);
      body = await response.json();
    } catch (error) {
      if (error instanceof PostalCodeUnavailableError) throw error;
      throw new PostalCodeUnavailableError('viacep unreachable', { cause: error });
    }
    const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    if (record.erro === true || record.erro === 'true') return this.remember(digits, null);
    const state = text(record.uf).toUpperCase();
    const city = text(record.localidade);
    if (!/^[A-Z]{2}$/.test(state) || !city) throw new PostalCodeUnavailableError('viacep answered without city or state');
    return this.remember(digits, { postalCode: digits, street: text(record.logradouro), district: text(record.bairro), city, state });
  }

  private remember(digits: string, address: PostalCodeAddress | null): PostalCodeAddress | null {
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(digits, { at: this.now(), address });
    return address;
  }
}

const errorResponse = { type: 'object', additionalProperties: false, required: ['error'], properties: { error: { type: 'string' } } } as const;

/** `GET /people/postal-codes/:cep`: preenche o endereço no cadastro de pessoas; só para quem cadastra pessoas. */
export function registerPostalCodeRoutes(app: FastifyInstance, service = new PostalCodeService()): void {
  app.get<{ Params: { cep: string } }>('/people/postal-codes/:cep', {
    schema: {
      params: { type: 'object', additionalProperties: false, required: ['cep'], properties: { cep: { type: 'string', pattern: '^[0-9]{8}$' } } },
      response: {
        200: {
          type: 'object', additionalProperties: false, required: ['postalCode', 'street', 'district', 'city', 'state'],
          properties: {
            postalCode: { type: 'string' }, street: { type: 'string' }, district: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' },
          },
        },
        400: errorResponse, 403: errorResponse, 404: errorResponse, 503: errorResponse,
      },
    },
    config: { permission: 'person.manage' },
  }, async (request, reply) => {
    try {
      const address = await service.lookup(request.params.cep);
      if (!address) return reply.code(404).send({ error: 'postal_code_not_found' });
      return address;
    } catch (error) {
      if (!(error instanceof PostalCodeUnavailableError)) throw error;
      request.log.warn({ err: error }, 'Postal code lookup is unavailable');
      return reply.code(503).send({ error: 'postal_code_unavailable' });
    }
  });
}
