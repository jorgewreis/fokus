# REI-521: edição e cancelamento de expedições e tarefas

## Rotas

| Rota | Permissão | Efeito |
|---|---|---|
| `PATCH /workspaces/:spaceId/work-items/:workItemId` | `work.update` | título e prazo de uma tarefa aberta |
| `PATCH /workspaces/:spaceId/expeditions/:expeditionId` | `work.update` | determinação, origem e prioridade |
| `POST /workspaces/:spaceId/work-items/:workItemId/cancellation` | `work.update`; expedição inteira também `work.assign` | cancela com justificativa (3 a 500 caracteres) |

Todas exigem sessão e CSRF e respondem `204`. Item fora do sigilo de quem pede responde 404.

## Encerrados

Item concluído ou cancelado recusa edição, cancelamento, atribuição e migração de modelo com
`409 work_item_closed`. Repetir a migração para a versão já aplicada continua sem efeito.

A rota de etapa não cancela mais (`409 cancellation_requires_reason`), e a listagem deixou de
oferecer "Cancelada" entre as próximas etapas.

## Histórico

A justificativa fica em `law_work_item_stage_history.reason` (migração 018) e na auditoria
(`work.task.cancelled`, `work.determination.cancelled`, `work.expedition.cancelled`). Edições
registram valor anterior e novo (`work.task.updated`, `work.expedition.updated`). Nada é apagado.

Cancelar a expedição cancela a determinação e as tarefas abertas; as concluídas permanecem.
Cancelar a última tarefa aberta segue a propagação já existente para a expedição.

## Premissas adotadas, sujeitas a confirmação

- Cancelar uma expedição inteira exige, além de `work.update`, a permissão de atribuir.
- Expedição encerrada não recebe tarefas novas por migração de modelo.
- Prazo digitado na tela vale o dia inteiro e é gravado ao meio-dia de `America/Bahia`.

## Fora do escopo

Exclusão definitiva e reabertura.
