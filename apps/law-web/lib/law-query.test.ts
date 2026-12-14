import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// O endereço da API é lido quando o módulo carrega (no build, `next build` o embute).
vi.stubEnv('NEXT_PUBLIC_LAW_API_BASE_URL', 'https://api.test');
const { LawApiError } = await import('./law-api');
const { createLawQueryClient, lawQueryKey, lawRetryDelay, shouldRetryLawRead, workspacesQuery } = await import('./law-query');

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('shouldRetryLawRead', () => {
  it('repete rede fora, 408, 429 e 5xx', () => {
    for (const status of [0, 408, 429, 500, 503]) expect(shouldRetryLawRead(0, new LawApiError(status, 'x'))).toBe(true);
  });
  it('não repete 4xx nem o que daria a mesma resposta', () => {
    for (const status of [400, 401, 403, 404, 409, 422]) expect(shouldRetryLawRead(0, new LawApiError(status, 'x'))).toBe(false);
    expect(shouldRetryLawRead(0, new LawApiError(502, 'unexpected_payload'))).toBe(false);
    expect(shouldRetryLawRead(0, new LawApiError(0, 'api_not_configured'))).toBe(false);
    expect(shouldRetryLawRead(0, new Error('programação'))).toBe(false);
  });
  it('para depois de duas repetições', () => {
    expect(shouldRetryLawRead(1, new LawApiError(503, 'x'))).toBe(true);
    expect(shouldRetryLawRead(2, new LawApiError(503, 'x'))).toBe(false);
  });
  it('espera 1 s e depois 2 s', () => {
    expect([lawRetryDelay(0), lawRetryDelay(1), lawRetryDelay(5)]).toEqual([1_000, 2_000, 4_000]);
  });
});

describe('consultas da Law API', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.stubGlobal('fetch', fetchMock); vi.useFakeTimers(); });
  afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('a chave é o caminho, com a query string', () => {
    expect(lawQueryKey('/workspaces/s/tasks?q=a')).toEqual(['law', '/workspaces/s/tasks?q=a']);
  });

  it('une leituras iguais num pedido só e reaproveita a resposta nova', async () => {
    fetchMock.mockResolvedValue(json(200, [{ id: 's', code: 'S', name: 'Espaço' }]));
    const client = createLawQueryClient();
    const [a, b] = await Promise.all([client.fetchQuery(workspacesQuery()), client.fetchQuery(workspacesQuery())]);
    expect(a).toEqual(b);
    await client.fetchQuery(workspacesQuery());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('repete um 503 e entrega a resposta seguinte', async () => {
    fetchMock.mockResolvedValueOnce(json(503, { error: 'unavailable' })).mockResolvedValueOnce(json(200, []));
    const result = createLawQueryClient().fetchQuery(workspacesQuery());
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(result).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('não repete um 403', async () => {
    fetchMock.mockResolvedValue(json(403, { error: 'forbidden' }));
    await expect(createLawQueryClient().fetchQuery(workspacesQuery())).rejects.toMatchObject({ status: 403, code: 'forbidden' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('recusa uma lista de espaços que não é lista', async () => {
    fetchMock.mockResolvedValue(json(200, { items: [] }));
    await expect(createLawQueryClient().fetchQuery(workspacesQuery())).rejects.toMatchObject({ status: 502, code: 'unexpected_payload' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('um pedido cancelado não vira "API fora do ar"', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('cancelado', 'AbortError')));
    }));
    const { lawGet } = await import('./law-api');
    const pending = lawGet('/workspaces', undefined, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
