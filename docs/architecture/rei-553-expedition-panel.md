# REI-553 / REI-632: painel de expedição a partir de modelo

## Estado em 12/12/2026

O comportamento abaixo vale, com estes ajustes de endereço e de arquivos:

- A lista de tarefas e o botão "Nova expedição" estão em `/expedicoes/tarefas` (`apps/law-web/app/expedicoes/tarefas/page.tsx`, que renderiza `apps/law-web/app/tasks/task-workspace.tsx`). Não há mais rota `/tasks`.
- O painel é `apps/law-web/app/tasks/new-expedition-panel.tsx`: envia `templateVersion` e `dueInDays` em `POST /workspaces/:spaceId/expeditions/from-template` e busca os modelos de tarefa em `GET /workspaces/:spaceId/task-models` para mostrar as etapas na prévia e na conferência. A política de autoalocação está em `tasks/self-claim-policy.ts`.
- Os modelos de expedição vivem na API, não num catálogo de sessão: `apps/law-api/src/expeditions.ts` (tabelas `law_expedition_templates`, `law_expedition_template_versions`, `law_expedition_template_version_tasks`, `..._version_questions`, `..._task_conditions`) e rotas em `apps/law-api/src/expedition-routes.ts` (`/workspaces/:spaceId/expedition-templates...`, `.../expeditions/from-template`, `.../expeditions/:expeditionId/migrate-template`). Migrações `009_versioned_expedition_templates.sql`, `023`, `046` e `048`. Edição em `/expedicoes/configuracao/modelos` (`apps/law-web/app/templates/`).
- Origem e determinação saíram da sessão do navegador: `apps/law-api/src/expedition-options.ts` (`GET /workspaces/:spaceId/expedition-options`, `PUT .../:kind`), migração `050_expedition_options.sql`, tela em `/expedicoes/configuracao/origem`. O antigo `/settings/expedition-options` não existe.
- Os arquivos `rich-template-catalog.ts` e `rich-templates.spec.ts` citados em [REI-632](rei-632-criacao-expedicao.md) não existem no repositório; o que existe é o acima.
- Evidência: `apps/law-web/e2e/new-expedition.spec.ts`, `new-task.spec.ts`, `expedition-options.spec.ts`, `templates.spec.ts`; `apps/law-web/app/tasks/self-claim-policy.test.ts`.

Botão "Nova expedição" em `/tasks`, para quem tem `work.create`.

- Lista apenas modelos ativos e usa a versão vigente, enviada como `templateVersion`; se outra
  for publicada antes do envio, a API responde `409 template_changed`. A UI exibe a versão vigente
  e a etapa de conferência deixa claro que o modelo não é alterado.
- O prazo conta a partir da criação da expedição (decisão de 05/12/2026, sucedendo a de 03/12 sobre
  data inicial). Não há seletor de data inicial. Cada tarefa mostra dias ajustáveis, conclusão
  prevista a partir da criação e alocação; a opção por pessoa só aparece com `work.assign`.
- Antes de confirmar, o usuário revisa processo, modelo, versão, origem do prazo e prévia das tarefas.
- Os dias ajustados valem só para a expedição: ficam no retrato da tarefa, com a versão de origem;
  o modelo não muda. Cada tarefa leva de 1 a 3650 dias, como no modelo.
- Dados e prioridades do processo são apenas exibidos.

`POST /workspaces/:spaceId/expeditions/from-template` ganha `templateVersion` e `dueInDays`.

Origem e determinação são selects alimentados pelo catálogo sintético em
`/settings/expedition-options` (listas iniciais aprovadas em 08/12/2026, editáveis na sessão);
a prioridade da expedição também é pedida porque o cadastro as exige.
