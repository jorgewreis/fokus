# REI-553: painel de expedição a partir de modelo

Botão "Nova expedição" em `/tasks`, para quem tem `work.create`.

- Lista apenas modelos ativos e usa a versão vigente, enviada como `templateVersion`; se outra
  for publicada antes do envio, a API responde `409 template_changed`.
- Data de início editável (hoje por padrão). Cada tarefa mostra dias ajustáveis, conclusão
  prevista (início + dias) e alocação; a opção por pessoa só aparece com `work.assign`.
- Os dias ajustados valem só para a expedição: ficam no retrato da tarefa, com a versão de origem;
  o modelo não muda. Cada tarefa leva de 1 a 3650 dias, como no modelo.
- Dados e prioridades do processo são apenas exibidos.

`POST /workspaces/:spaceId/expeditions/from-template` ganha `templateVersion` e `dueInDays`.

Origem, determinação e prioridade da expedição são pedidas porque o cadastro as exige.
