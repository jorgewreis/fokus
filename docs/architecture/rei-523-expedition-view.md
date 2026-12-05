# REI-523: visão por expedições e ordenação

A tela alterna entre **Tarefas** (REI-551) e **Expedições**.

`GET /workspaces/:spaceId/expedition-list` (`work.read`) devolve uma linha por expedição visível:
processo, determinação, origem, prioridade, situação, andamento, tarefas vencidas, vencendo hoje,
aguardando confirmação, próximo prazo e criação. Filtros: `q`, `mine`, `due`, `pending`, `stage`,
`priority`. Ordem `sort`: `attention` (padrão), `due`, `created`. Paginação como na listagem de tarefas.

O sigilo é aplicado dentro de cada consulta pelo processo da expedição: linhas, busca, totais,
contadores e páginas não revelam itens ocultos.

A listagem de tarefas ganhou `sort=due` (grupos e tarefas pelo prazo aberto mais próximo); sem
`sort`, segue a pontuação da unidade (REI-550).

## Premissa

A escolha de colunas da visão por expedições fica no navegador (`localStorage`). As preferências
salvas no servidor continuam sendo as da visão por tarefas.
