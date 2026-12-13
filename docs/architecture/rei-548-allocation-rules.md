# REI-548: regras de alocação por tipo de tarefa

## Estado em 12/12/2026

As regras por tipo de tarefa foram absorvidas pelo modelo de tarefa versionado (REI-662); o texto abaixo descreve a primeira versão.

- As regras de alocação pertencem hoje ao modelo de tarefa: `apps/law-api/src/task-models.ts` (`resolveModelAssignee`, `TaskModelService`), tabela `law_task_model_allocation_rules` em `apps/law-api/database/migrations/043_task_models.sql`. Cada publicação do modelo cria uma versão imutável com suas regras (condições por classe de ato, prioridade e máximo de tarefas abertas). Rotas: `GET|POST /workspaces/:spaceId/task-models`, `PUT|DELETE .../:modelId`, `POST .../migrate-from-templates`.
- A regra é aplicada na criação da expedição (`expeditions.ts`) e no sorteio/alocação (`allocation.ts`); quem está afastado hoje na Agenda não é indicado (`absentSubjectsOn` em `unit-calendar.ts`, REI-718).
- `apps/law-api/src/allocation-rules.ts` e a tabela `law_allocation_rules` (migração `016`) continuam no código: `resolveRuleAssignee` ainda é chamado por `expeditions.ts` e `allocation.ts`, e `openTaskDemand` é reutilizado. A classe `AllocationRuleService` só é usada em testes.
- As rotas `GET|POST /workspaces/:spaceId/allocation-rules`, `PUT .../:ruleId`, `PUT .../:ruleId/status` e `GET .../:ruleId/history` não estão registradas em `server.ts` nem em nenhum outro arquivo de `apps/law-api/src`.
- A tela `/rules` nunca existiu em `apps/law-web/app` (não há rota nem chamada a `allocation-rules`). Os modelos e suas regras são editados em `/expedicoes/configuracao/modelos` (`apps/law-web/app/templates/templates-workspace.tsx` e `task-models-panel.tsx`). O item "Regras de alocação" do site antigo foi retirado do círculo "Antigo" em 11/12/2026 (`apps/law-web/app/legacy.ts`).
- Testes: `apps/law-api/test/task-models.test.ts`, `task-models.integration.test.ts`, `allocation-rule-issuer.test.ts`; e2e `apps/law-web/e2e/task-models.spec.ts`.

## Regras

- Cada regra liga um tipo de tarefa a uma pessoa ou a uma função (`lead` ou `server`). Só há uma
  regra ativa por tipo.
- Criação e edição exigem pessoa com vínculo e perfil ativos ou função válida.
- A regra é consultada quando uma tarefa nasce sem responsável (REI-519). Tipo com regras usa
  somente a ativa; desativada, ninguém é indicado. Tipo que nunca teve regra continua usando o
  responsável padrão (REI-515).
- Função com várias pessoas: é indicada a com menos tarefas abertas na unidade e, no empate, o
  menor identificador. É provisório: demanda e desempate seguem pendentes na REI-549.
- O histórico vem da auditoria (`work.allocation_rule.*`), gravada na mesma transação.

## API

`GET|POST /workspaces/:spaceId/allocation-rules`, `PUT .../:ruleId`, `PUT .../:ruleId/status`,
`GET .../:ruleId/history`. Todas exigem `work.catalog.manage` (chefia e administrador).

## Tela

`/rules`, no menu somente para quem tem a permissão. Usa o primeiro espaço ativo da unidade.

Migração `016`: `law_allocation_rules`.
