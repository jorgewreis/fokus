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

As demais leituras continuam com `useEffect` até as próximas fatias. A paginação da auditoria vai para `useInfiniteQuery`.
