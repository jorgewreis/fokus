# REI-552: painel de tarefa avulsa

Botão "Nova tarefa" em `/tasks`, para quem tem `work.create`. O painel é um `dialog` modal.

- Campos: número CNJ, título, tipo, etapa inicial (somente etapas não encerradas), prazo em dias
  corridos e alocação. A data não é digitada: a conclusão prevista é calculada na tela e o
  servidor grava criação + dias.
- Com CNJ válido e `process.read`, mostra classe, assuntos, réu e prioridades, só leitura.
- Alocação manual aparece só com `work.assign`; a API também recusa nomear responsável sem essa
  permissão, nas três rotas de criação.
- "Criar e adicionar outra" mantém o painel aberto com o processo preenchido.

`POST /workspaces/:spaceId/standalone-tasks` passa a aceitar `dueInDays` (no lugar de `dueAt`),
`stage` e `taskTypeId`.

## Interpretação adotada

"CNJ inválido bloqueia o bloco de dados e não a criação": a tela não impede o envio por causa da
consulta, mas o modelo exige processo cadastrado (sigilo é herdado dele), então a API recusa e o
erro aparece junto ao campo.

## Fora desta entrega

Há um único tipo de tarefa no catálogo. O item no menu do sistema legado é a REI-556.
