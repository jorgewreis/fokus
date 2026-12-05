# REI-518 — avanço sequencial de tarefas

`PATCH /workspaces/:spaceId/work-items/:workItemId/stage` continua exigindo `work.update` e passa a aceitar tarefas com ou sem pai. Antes de alterar o estado, valida que o processo vinculado está visível para a sessão e que existe uma transição cadastrada do estado atual para o destino. Tentativas fora da sequência respondem conflito; itens sem acesso respondem como não encontrados.

Cada avanço grava uma linha append-only em `law_work_item_stage_history` e um evento geral de auditoria, na mesma transação que atualiza o estado. `GET /workspaces/:spaceId/work-items/:workItemId/stage-history` retorna origem, destino, ator e data, seguindo a mesma permissão de leitura e o mesmo filtro de sigilo.

O item persiste `workflow_id` e `state_id` desde sua criação. Mudanças futuras no catálogo de configuração são aplicadas a novos itens; tarefas existentes mantêm sua associação ao workflow e às etapas originais. Não há ramificações, transições condicionais, automações ou editor visual.
