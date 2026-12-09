# REI-553 / REI-632: painel de expedição a partir de modelo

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
