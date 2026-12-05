# REI-524: painéis de detalhes e formulários

Cadastro e edição acontecem em painéis laterais sobre a lista:

| Painel | Origem |
|---|---|
| Nova tarefa avulsa | REI-552 |
| Nova expedição a partir de modelo | REI-553 |
| Detalhes da tarefa: dados do processo, edição, cancelamento e histórico | REI-521 e esta |
| Dados da expedição: edição, cancelamento, tarefas e inclusão de nova tarefa | REI-521 e esta |

`POST /workspaces/:spaceId/expeditions/:expeditionId/tasks` (`work.create`; nomear a pessoa exige
também `work.assign`) inclui uma tarefa pendente em expedição aberta, com prazo em dias corridos e as
formas de alocação da REI-549. Expedição encerrada responde `409 work_item_closed`; fora do sigilo,
404. O evento é `work.expedition.task_added`.

Numa expedição criada de modelo, a migração de versão só reescreve as tarefas que o modelo criou;
as incluídas à mão permanecem como estão.

O bloco de dados do processo depende de `process.read`.

## Pendente

A conferência visual contra o protótipo aprovado (REI-532) depende de revisão humana.
