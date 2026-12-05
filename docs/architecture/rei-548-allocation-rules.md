# REI-548: regras de alocação por tipo de tarefa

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
