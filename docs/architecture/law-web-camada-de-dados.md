# Camada de dados do front do Law (Etapa 3b)

Desde 13/12/2026 as leituras da Law API no `apps/law-web` passam pelo TanStack Query 5, em `apps/law-web/lib/law-query.ts`. O provedor (`app/query-provider.tsx`) envolve a AppShell.

## Regras

- **Leitura nova:** use `useQuery(lawQuery<T>(caminho, guarda))` num componente, ou `getLawQueryClient().fetchQuery(lawQuery(...))` fora dele. Não escreva `useEffect` com `lawGet`, `active = true` e `setState`: é esse padrão que a 3b está retirando.
- **Chave:** a chave é `['law', caminho]`, com a query string. Duas telas que leem o mesmo caminho dividem a mesma resposta e o mesmo pedido.
- **Tempo de reaproveitamento:** 30 s (`LAW_STALE_MS`). Uma leitura mais nova que isso é reaproveitada ao trocar de tela; mais velha, aparece na hora e é refeita em segundo plano.
- **Repetição:** só falhas passageiras, até duas vezes, com 1 s e 2 s de espera. Contam como passageiras rede fora, 408, 429 e 5xx. Não se repetem 4xx, `unexpected_payload` nem API sem endereço (`shouldRetryLawRead`).
- **Escritas:** continuam em `lawSend` e nunca se repetem sozinhas. Depois de gravar, chame `invalidateLaw(prefixo)` para que as leituras afetadas sejam refeitas.
- **Falha com dado na tela:** quando uma releitura em segundo plano falha, a consulta fica com `isError` e ainda guarda os dados anteriores. Trate como falha só `isError && !data`.
- **Cancelamento:** o `queryFn` repassa o `signal` para o `fetch`. Um pedido cancelado rejeita com `AbortError`, nunca com `api_unreachable`.

## O que já foi migrado

| Fatia | Leituras |
|---|---|
| 3b-1 | A lista de espaços (`/workspaces`), que doze telas buscavam por conta própria: `useWorkspaces()` nas que a usam num componente e `fetchWorkspaces()` nas funções `load()` |
| 3b-2 | Auditoria de expedições e tarefas: os registros em `useInfiniteQuery`, com chave `['law', caminho da primeira página, 'pages']` e a página seguinte pedida pelo `cursor`; o registro aberto em `useQuery`; as alterações da unidade (Sistema > Auditoria) em `useQuery` com `keepPreviousData` |

As demais leituras continuam com `useEffect` até as próximas fatias.

## Filtros

Quando a chave muda por causa de um filtro e a tela depende do resultado anterior para se manter estável (opções de um select, contagens), use `placeholderData: keepPreviousData`. A lista anterior fica visível até chegar a nova, como antes da migração.

## Listas paginadas

Use `useInfiniteQuery`, com `initialPageParam: null` e `getNextPageParam: (página) => página.nextCursor`. A chave termina em `'pages'`, para não se confundir com a consulta simples do mesmo caminho, e o `invalidateLaw(prefixo)` também a alcança. Uma página seguinte que falha mantém as já carregadas: a tela só mostra falha quando não há página nenhuma.
