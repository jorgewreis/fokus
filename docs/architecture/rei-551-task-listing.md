# REI-551 — listagem de tarefas (API)

## Rotas

| Rota | Permissão | Conteúdo |
|---|---|---|
| `GET /workspaces` | `work.read` | espaços ativos da unidade da sessão |
| `GET /workspaces/:spaceId/tasks` | `work.read` | linhas, grupos da página, totais e contadores dos atalhos |
| `GET /workspaces/:spaceId/members` | `work.assign` | pessoas com perfil ativo na unidade |
| `GET`, `PUT /me/view-preferences/tasks` | `work.read` (`PUT` exige CSRF) | colunas, densidade e tema do usuário |
| `GET`, `PUT /me/view-preferences/theme` | perfil na unidade (`PUT` exige CSRF) | tema do Law escolhido pela pessoa, válido em todas as unidades da organização (REI-888) |

Filtros de `tasks`: `q` (número do processo, título ou nome do responsável), `mine`,
`due=overdue|today`, `type`, `stage`, `assignee`, `priority`, `page` e `pageSize` (25; máximo 100).

## Sigilo

O processo efetivo é o da expedição ou, na tarefa avulsa, o da própria tarefa. O filtro
`processVisibilitySql`, equivalente a `canReadProcess` e usado também na consulta de
expedições, entra em todas as consultas. Item invisível não aparece em linha, busca, total,
contador, progresso nem paginação. Respostas usam `Cache-Control: no-store`.

## Regras de exibição

- Prazos contam por dia em `America/Bahia`: vencida é a tarefa aberta com prazo anterior a hoje.
  A antecedência de "prazo próximo" depende da REI-526.
- `total`, `overdue` e `dueToday` do grupo seguem os filtros. `progress` é a parcela concluída
  das tarefas visíveis e não canceladas, sem filtros.
- `quickCounts` conta tarefas abertas visíveis, sem filtros.
- Ordem provisória, até a pontuação da REI-550/556: avulsas; expedições com vencidas; demais da
  mais recente para a mais antiga; dentro do grupo, prazo.
- A prioridade da linha é a da expedição ou, na avulsa, a da tarefa.
- O grupo é identificado pelo título da determinação e pela data de criação da expedição; não
  há numeração de expedição.

## Limites

"Aguardando confirmação" depende da REI-519. A busca compara texto sem índice dedicado,
suficiente para o volume do piloto de uma unidade.
