# Distribuição ponderada: condições de ativação

A migração 029 cria a estrutura para apontar o último evento por tarefa e registrar reversões. A atualização da cabeça acompanha o histórico na mesma transação. Estes componentes não ativam a produção ponderada.

Antes de publicar código que atualize a cabeça, aplicar e verificar a migração 029. Sem a tabela, alterações de etapa falham e são revertidas. Não reconstruir cabeças históricas a partir de horários ou identificadores aleatórios.

Antes de ativar a regra, implementar e validar autorização e sigilo em todos os fluxos, configuração por unidade, cálculo e competência mensal, captura e revisão dos valores históricos e bloqueios consistentes para distribuição, conclusão, reabertura, elegibilidade e mudanças de permissão. Testar concorrência, reversão de transação e isolamento entre unidades com dados sintéticos.

Leitores antigos não reconhecem reversões na tabela nova. Drenar escritores e leitores antigos antes da ativação e verificar que todos os caminhos de etapa mantêm a cabeça na mesma transação. Preparar e testar procedimento de retorno que entenda as reversões novas; não retornar a uma versão que as ignore. Manter a política inativa até que esses requisitos e os controles de implantação tenham sido verificados.

A produção será contada a partir da implantação da regra, com a data inicial informada na interface; não atribuir pontuações estimadas a tarefas anteriores. Esta página registra pré-condições, não aprovação de produção nem autorização para ativar a funcionalidade.

## Estado REI-672 (parcial)

| Fase | Conteúdo | Estado |
| --- | --- | --- |
| 0 | UI deixa explícito que o modo ponderado operacional está indisponível; a tela de protótipo `/distribution-preview` foi removida (09/12/2026) | Feito |
| 1 | Persistência de `taskPoints` (1–5) em `law_work_item_production_values` no cadastro avulso (`POST …/standalone-tasks`) | Feito |
| 2 | Prévia com membros reais + política ativa + `selectByProduction` (sem write de assignee) | Feito (REI-854): `GET/POST /unit/production/distribution*`, elegibilidade, ativação, UI em Sistema › Distribuição; sorteio auditável; afastamentos excluídos |
| 3 | Modo de alocação operacional por produção nas rotas + auditoria | Pendente — bloqueado pelas pré-condições acima |
| 4 | Ligar `transitionTaskWithProduction` ao fluxo real de etapas; activate policy; sem backfill | Pendente |

A fase 2 já permite ativar a política e usar a prévia com membros reais. Não ligar a fase 3 (write de assignee) nem a fase 4 até as pré-condições e os controles deste documento.
