# REI-555: auditoria de expedições e alocações

Tela `/audit` e rotas `GET /workspaces/:spaceId/audit/records[?q=]` e `.../records/:recordId`.

- Busca expedições e tarefas avulsas por título ou número do processo (25 mais recentes).
- Mostra a versão de origem do modelo (número, publicação e conteúdo) e, por tarefa, cada
  alocação: modo, indicado, quem registrou e, no sorteio, semente e candidatos com a demanda.
- A versão de origem vem do evento de criação; a migração de modelo aparece à parte.
- Abrir registro de processo de grau 2 a 5 grava `process.content.accessed` (origem `audit.read`).
- A lista de espaços aceita `work.read` ou `audit.read`.
- A trilha é lida de `law_audit_events`; não há tabela nova.
- Registros de processo fora do sigilo de quem consulta não aparecem nem abrem (404).

## Premissa adotada

Não havia perfil de auditoria. Criada a permissão `audit.read`, concedida a chefia, magistratura e
administrador, ajustável por exceção individual.

## Limites

Eventos anteriores à REI-519/549 não registram alocação na criação. Tarefas incluídas por
migração de modelo não têm evento próprio de alocação.
