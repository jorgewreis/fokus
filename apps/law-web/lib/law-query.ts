/**
 * Camada de leitura do front (Etapa 3b): cada GET da Law API vira uma consulta do TanStack Query, com cache,
 * pedidos iguais unidos num só, cancelamento quando a tela sai e repetição só das falhas passageiras.
 * As escritas continuam em `lawSend`; depois delas, `invalidateLaw` marca as leituras afetadas como velhas.
 */
import { QueryClient, isServer, queryOptions, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { LawUnitMember, LawWorkSpaceSummary } from '@fokus/contracts';
import { LawApiError, lawGet, onLawWrite, type LawUnitMemberView } from './law-api';

/** Uma leitura com menos de 30 s é reaproveitada ao trocar de tela; mais velha que isso, é refeita em segundo plano. */
export const LAW_STALE_MS = 30_000;
const MAX_RETRIES = 2;

/**
 * Repete só o que pode passar sozinho: rede fora (0), 408, 429 e 5xx, até duas vezes.
 * Não repete 4xx (sessão, permissão, dado inválido), API sem endereço nem resposta com forma inesperada:
 * a mesma pergunta daria a mesma resposta.
 */
export function shouldRetryLawRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES || !(error instanceof LawApiError)) return false;
  if (error.code === 'api_not_configured' || error.code === 'unexpected_payload') return false;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

/** Espera 1 s e depois 2 s entre as tentativas. */
export const lawRetryDelay = (attempt: number): number => Math.min(1_000 * 2 ** attempt, 4_000);

export function createLawQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: LAW_STALE_MS, retry: shouldRetryLawRead, retryDelay: lawRetryDelay },
      // Uma escrita repetida sozinha poderia gravar duas vezes; quem decide repetir é a pessoa.
      mutations: { retry: false },
    },
  });
}

let browserClient: QueryClient | undefined;

/**
 * No navegador, um cliente só para a vida da página, que também atende código fora de componentes
 * (funções `load()` das telas). No servidor, um novo a cada chamada, para nada de uma requisição vazar para outra.
 */
export function getLawQueryClient(): QueryClient {
  if (isServer) return createLawQueryClient();
  browserClient ??= createLawQueryClient();
  return browserClient;
}

/** A chave é o próprio caminho, com a query string: duas telas que leem o mesmo caminho dividem a resposta. */
export const lawQueryKey = (path: string) => ['law', path] as const;

export function lawQuery<T>(path: string, guard?: (value: unknown) => value is T) {
  return queryOptions({
    queryKey: lawQueryKey(path),
    queryFn: ({ signal }) => lawGet<T>(path, guard, { signal }),
  });
}

/** Marca como velhas as leituras cujo caminho começa por `prefix`; as que estão na tela são refeitas na hora. */
/**
 * Uma gravação em um espaço (ou em uma tarefa) muda o que mostram o agregado de todos os espaços e as
 * leituras do mesmo espaço feitas por outra tela: chaves diferentes, que o prefixo não alcança (REI-830).
 * Só marca como velhas: a tela aberta já relê o que mostra, e as outras releem ao montar.
 */
export function markSpaceReadsStale(client: QueryClient, path: string): Promise<void> {
  if (!(path.startsWith('/workspaces/') || path.startsWith('/work-items/'))) return Promise.resolve();
  return client.invalidateQueries({
    refetchType: 'none',
    predicate: (query) => query.queryKey[0] === 'law' && typeof query.queryKey[1] === 'string' && query.queryKey[1].startsWith('/workspaces/'),
  });
}
// No servidor cada chamada tem um cliente novo: não há cache a marcar.
onLawWrite((path) => { if (!isServer) void markSpaceReadsStale(getLawQueryClient(), path); });

export function invalidateLaw(prefix: string): Promise<void> {
  return getLawQueryClient().invalidateQueries({
    predicate: (query) => query.queryKey[0] === 'law' && typeof query.queryKey[1] === 'string' && query.queryKey[1].startsWith(prefix),
  });
}

/**
 * Uma leitura qualquer pelo cache, para código fora de componentes (funções `load()`, `Promise.all`).
 * Sem `fresh`, devolve a resposta do cache se ainda estiver nova. Com `fresh`, sempre lê do servidor; a resposta
 * também atualiza o cache, então as outras telas que mostram o mesmo recurso passam a ver o valor novo.
 * Use `fresh` em telas que releem o que acabaram de gravar.
 */
export function fetchLaw<T>(path: string, options: { fresh?: boolean; guard?: (value: unknown) => value is T } = {}): Promise<T> {
  return getLawQueryClient().fetchQuery({ ...lawQuery<T>(path, options.guard), staleTime: options.fresh ? 0 : LAW_STALE_MS });
}

/** Leituras de cadastro que várias telas pedem: uma chave para cada caminho, dividida por todas. */
export const unitMembersQuery = () => lawQuery<LawUnitMemberView[]>('/authorization/members');
export const spaceMembersQuery = (base: string) => lawQuery<LawUnitMember[]>(`${base}/members`);
export const taskCatalogQuery = <T>(base: string) => lawQuery<T>(`${base}/task-catalog`);
export const unitSummaryQuery = <T>() => lawQuery<T>('/unit/summary');

const isSpaceList = (value: unknown): value is LawWorkSpaceSummary[] => Array.isArray(value);
export const workspacesQuery = () => lawQuery<LawWorkSpaceSummary[]>('/workspaces', isSpaceList);

/**
 * Relê uma consulta quando `stamp` muda depois da primeira leitura, para telas que pedem "leia de novo quando X mudar".
 * O `stamp` precisa ser estável entre renderizações (um número, um texto), como a dependência de um efeito.
 */
export function useRefetchWhenChanged(stamp: unknown, refetch: () => unknown): void {
  const seen = useRef(stamp);
  const latest = useRef(refetch);
  // Declarado antes: o ref já tem a função atual quando o efeito abaixo roda.
  useEffect(() => { latest.current = refetch; });
  useEffect(() => {
    if (Object.is(seen.current, stamp)) return;
    seen.current = stamp;
    void latest.current();
  }, [stamp]);
}

/** A cada 30 s as telas "ao vivo" leem de novo; com a aba escondida, a contagem para. */
export const LAW_LIVE_EVERY_MS = 30_000;

/** Os espaços de trabalho da unidade, para componentes. Doze telas leem esta lista; o cache faz um pedido só. */
export const useWorkspaces = () => useQuery(workspacesQuery());

/** A mesma lista, para código fora de componentes: devolve a do cache se ainda estiver nova. */
export const fetchWorkspaces = (): Promise<LawWorkSpaceSummary[]> => getLawQueryClient().fetchQuery(workspacesQuery());
