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
| 3b-3 | Central e Relatórios: prazos (`useCentralDeadlines`, que agora divide uma leitura entre os cartões do mesmo intervalo), histórico de 70 dias (a mesma chave na Central e na linha de evolução dos Relatórios), avisos, assinaturas, relatório analítico e layout salvo dos Relatórios |
| 3b-4 | Lista de tarefas (`useTaskList`), usada na Gestão de Expedições, nos indicadores da Central e nos cartões filtrados do Início, com a mesma forma de retorno: `list`, `error`, `changed`, `pending`, `refreshing` e `reload` |
| 3b-5 | Leituras de cadastro compartilhadas: membros da unidade (`/authorization/members`), membros do espaço (`…/members`), catálogo de tarefas (`…/task-catalog`) e resumo da unidade (`/unit/summary`). Os hooks atendem a Gestão de Expedições, os cartões do Início e as travas de módulo do menu; o `fetchLaw` atende as funções `load()` de Agenda, Inclusões, Modelos, Setores, Acessos, Assinatura e Unidade |
| 3b-6 | Agenda (Sistema > Agenda). Saem a função `load()` com seis leituras em `Promise.all` e nove estados. Entram uma consulta por leitura: autorização, eventos e afastamentos do período (`keepPreviousData` ao trocar de mês ou semana), afastados hoje, próximos afastamentos (`select`), pedidos (`retry: false`, complemento) e membros ativos (`select`, só para quem gerencia afastamentos). Depois de gravar, `invalidateLaw('/agenda/')`. O painel de acompanhamento lê com `useQuery` e grava a indicação do substituto direto no cache |
| 3b-7 | Processos e Pessoas. Acervo: lista por busca e filtros com `keepPreviousData`, classes (`select`) e setores como complementos, e `invalidateLaw('/processes')` depois de mover ou editar. Pessoas do processo: `useQuery`, com a contagem da aba avisada a cada resposta. Consultas ao tribunal: lista e vínculos com `useQuery`; o acompanhamento de consulta pendente continua com 20 releituras a cada 15 s, agora por `refetch`. Pessoas: páginas por cursor em `useInfiniteQuery`, busca com espera de 250 ms antes de virar chave, total em `useQuery` |
| 3b-8 | Leituras restantes de dados. Histórico do painel (`staleTime: 0`, relê ao abrir) e origem do modelo; movimentos do CNJ por tipo; modelos de expedição e de tarefa na nova expedição e no editor de modelos, com as telas de cadastro lendo sempre do servidor por `fetchLaw` com `fresh`; ficha do processo, com a resposta da gravação direto no cache; processos da pessoa; nomes das tabelas do CNJ por `fetchLaw`. Ficam de fora as buscas digitadas sem dado compartilhado, a prévia do cadastro de processo, os migradores de expedição aberta e as leituras de `/auth/*` |

As demais leituras continuam com `useEffect` até as próximas fatias.

## Leituras fora de componentes: `fetchLaw`

Uma função `load()` ou um `Promise.all` que ainda não virou `useQuery` lê com `fetchLaw(caminho)`, e não com `lawGet`. Ela usa a mesma chave dos hooks, então divide a leitura com eles e aproveita uma resposta ainda nova.
- **Releitura depois de gravar:** use `fetchLaw(caminho, { fresh: true })`. A leitura sempre vai ao servidor, e a resposta atualiza o cache. Por exemplo, depois de salvar na Unidade, as travas de módulo do menu passam a ver o resumo novo sem uma leitura a mais.
- **Caminhos compartilhados** ficam em `lib/law-query.ts`: `unitMembersQuery`, `spaceMembersQuery`, `taskCatalogQuery` e `unitSummaryQuery`. Use a fábrica em vez de escrever o caminho de novo, para a chave não se dividir.
- **Leituras de `/auth/*`** ficam fora daqui. Elas passam para o servidor na fatia da sessão.

## Busca digitada: a espera vem antes da chave

Uma busca que roda no servidor não vira chave a cada tecla. A tela guarda o texto digitado num estado e copia para um segundo estado (`term`) 250 ms depois da última tecla. Só esse segundo estado entra no caminho da consulta. Com `keepPreviousData`, a lista anterior fica na tela durante a espera e a leitura.

## Quem grava lê do servidor; quem só mostra lê do cache

Os modelos de expedição e de tarefa aparecem em duas telas de cadastro e em duas telas que só os mostram, a nova expedição e o editor de modelos. As telas de cadastro leem sempre do servidor (`fetchLaw` com `fresh`), como antes. A resposta atualiza o cache, e a nova expedição aberta em seguida já vê o modelo salvo, sem esperar os 30 s do `staleTime`.

O histórico do painel muda a cada gravação feita no próprio painel. Por isso usa `staleTime: 0`: mostra o que está no cache e relê toda vez que o painel abre.

## Telas que releem depois de gravar

Quando uma tela grava e precisa mostrar o resultado, ela chama `await invalidateLaw(prefixo)`, e não uma função `load()`. O `invalidateLaw` marca como vencidas as consultas do prefixo e espera a releitura das que estão na tela. As outras são relidas quando voltarem a aparecer. Um aviso de sucesso só aparece depois disso, como antes.

Uma diferença em relação ao `load()`: se a releitura falhar depois de uma gravação bem-sucedida, a tela mantém os dados anteriores e mostra o aviso de sucesso. Antes, a falha da releitura virava "não foi possível salvar", embora a gravação tivesse acontecido.

## Tempo real e "leia de novo quando X mudar"

- **Leitura periódica:** use `refetchInterval: LAW_LIVE_EVERY_MS` (30 s). O TanStack Query já para a contagem com a aba escondida (`refetchIntervalInBackground` é falso por padrão). Uma falha nessa releitura mantém os dados na tela.
- **Releitura por sinal:** quando uma tela pede "leia de novo quando este valor mudar" (um `stamp` vindo do fluxo de assinatura, por exemplo), use `useRefetchWhenChanged(stamp, consulta.refetch)`. A primeira leitura não se repete, e o `stamp` precisa ser um valor estável, como a dependência de um efeito.
- **Preferência gravada pela própria tela:** ao gravar, ponha o valor novo no cache com `getLawQueryClient().setQueryData(lawQueryKey(caminho), valor)`, para quem voltar à tela em menos de 30 s não ver o anterior.
- **Leitura que tem um padrão:** o layout dos Relatórios cai no padrão quando não pode ser lido. Ele usa `retry: false`, para a tela não esperar 3 s de repetições por algo que tem alternativa.

## Lista de tarefas: só a resposta da consulta atual

A lista de prazos não mostra o que o cache guarda de antes. Ao montar a tela ou trocar de consulta (filtro, página, visão), ela espera uma leitura nova, como antes da migração.
- **Como funciona:** o hook guarda os carimbos `dataUpdatedAt` e `errorUpdatedAt` do momento em que a consulta passou a ser a atual. Só uma resposta mais nova que eles conta, e `staleTime: 0` garante que essa leitura sempre saia.
- **Por que não mostrar o cache na hora:**
  - uma lista de prazos não deve mostrar, mesmo por um instante, uma resposta antiga como resultado dos filtros;
  - a troca de visão (Tarefas ↔ Quadro) é uma transição de visão. Com a tabela vinda do cache no mesmo commit, o React deixa de animar a entrada, e o teste `crossfades between the task views` falha. Foi confirmado por experimento: com `gcTime: 0` o teste volta a passar.
- **O que o cache ainda dá:** uma leitura em andamento dividida entre as telas que pedem o mesmo caminho, repetição de falhas passageiras e cancelamento de leituras abandonadas.
- **Destaque do que mudou:** a lista marca as linhas novas ou com outro `updatedAt` desde a resposta anterior da mesma consulta. A comparação acontece quando `dataUpdatedAt` muda, e não quando muda a referência dos dados: o cache reaproveita a mesma lista quando a resposta é igual (*structural sharing*), e mesmo assim uma releitura sem alterações precisa limpar os destaques.
- **Volta à aba:** a lista relê sempre que a aba volta a ficar visível, com o seu próprio ouvinte e `refetchOnWindowFocus: false`. O gatilho de foco do cache só relê consultas vencidas, e os dois juntos fariam duas leituras.

## Filtros

Quando a chave muda por causa de um filtro e a tela depende do resultado anterior para se manter estável (opções de um select, contagens), use `placeholderData: keepPreviousData`. A lista anterior fica visível até chegar a nova, como antes da migração.

## Listas paginadas

Use `useInfiniteQuery`, com `initialPageParam: null` e `getNextPageParam: (página) => página.nextCursor`. A chave termina em `'pages'`, para não se confundir com a consulta simples do mesmo caminho, e o `invalidateLaw(prefixo)` também a alcança. Uma página seguinte que falha mantém as já carregadas: a tela só mostra falha quando não há página nenhuma.

## Erros por área (`error.tsx`)

Uma falha ao montar uma tela não leva mais a aplicação inteira junto.

| Arquivo | Pega | Mostra |
|---|---|---|
| `app/expedicoes/error.tsx`, `app/processos/error.tsx`, `app/pessoas/error.tsx`, `app/sistema/error.tsx` | erro dentro da área | o nome da área, "Tentar novamente" e um link para o painel da área |
| `app/error.tsx` | erro fora dessas áreas (Início, Central, telas avulsas) | "Tentar novamente" |
| `app/global-error.tsx` | erro no próprio layout (menu, sessão, provedores) | a página inteira, com `html` e `body` próprios |

- **Menu preservado:** nos quatro primeiros casos, o menu lateral e as outras áreas continuam funcionando. Só o conteúdo da área é trocado.
- **Componente comum:** todos usam `RouteError` (`app/route-error.tsx`). Ele diz se os dados chegaram num formato inesperado (`TypeError`) ou se foi outra falha, mostra o código do erro para o suporte (`digest`) e manda o detalhe para o console.
- **"Tentar novamente" relê do servidor:** quando a tela quebra, as consultas dela saem de uso. `RouteError` apaga essas consultas inativas (`removeQueries({ type: 'inactive' })`) antes de remontar a tela. Sem isso, a nova tentativa montaria a tela com a mesma resposta guardada no cache e quebraria de novo.
- **Falha de leitura não é erro de tela:** uma leitura que falha continua aparecendo na própria tela, com o aviso dela, sem acionar o `error.tsx`. As consultas não usam `throwOnError`.

## Sessão lida no servidor

O layout da raiz (`app/layout.tsx`) lê a sessão e a autorização antes da primeira pintura, por `readServerSession` (`lib/server-session.ts`).

- **Caminho:** o servidor do Next chama a API no loopback (`LAW_API_INTERNAL_URL`, já presente no `web.env` dos servidores e no `compose.yaml`). Repassa o cabeçalho `Cookie` do pedido e o `X-Forwarded-For`, faz as duas leituras ao mesmo tempo e desiste em 1,5 s.
- **Resultado:** com a sessão lida, o `AppShell` já nasce pronto e não mostra "Carregando sua sessão…". Com `null`, o navegador lê a sessão como antes.
- **O servidor nunca decide que a pessoa saiu:** o cookie de sessão é `SameSite=Strict`, e quem chega por um link de outro site não o envia na primeira página. Um `401` no servidor vira `null`, e só o navegador mostra "Entre para continuar".
- **Só na carga completa:** layouts não rodam de novo na navegação. A troca de perfil recarrega a página, e por isso a sessão lida continua valendo até a próxima carga.
- **Telas que liam `/auth/*` por conta própria** passam a usar `useLawSession()`: Agenda, convite de pessoa e substituições. `useUnitAccess` continua relendo a autorização a cada 30 s, porque a tela de Usuários e Perfis pode mudar o perfil de quem está usando.

### Consequências de ler cabeçalhos no layout da raiz

- **Páginas dinâmicas:** todas as páginas passam a ser renderizadas a cada pedido. A leitura acontece sempre, mesmo sem a API configurada. Se fosse condicional, o build pré-renderizaria as páginas e a leitura no servidor nunca rodaria.
- **404 decidido antes do envio:** com a página dinâmica, o `loading.tsx` da raiz começa a ser enviado antes de a página rodar, e um `notFound()` dentro dela manteria o status `200`. A lista fechada das telas do site antigo é conferida no `proxy.ts`, que responde ali mesmo com `404` e uma página curta. Uma reescrita para outra rota não serve: atrás do nginx, o host do `request.url` (`localhost`) difere do `HOSTNAME` do servidor (`127.0.0.1`), e o Next trata o destino como externo e responde `500`. Rotas inexistentes continuam respondendo `404` pelo roteador.
- **Testes:** nos testes de navegador a API interna não está configurada, então eles exercitam o caminho do navegador. O caminho do servidor é coberto por `lib/server-session.test.ts`.

