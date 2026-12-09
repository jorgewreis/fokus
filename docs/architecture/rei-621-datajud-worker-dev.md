# REI-621: ciclo do worker DataJud no DEV

## Já confirmado no DEV (06/12/2026)

Consulta direta ao DataJud a partir do servidor: processo público de teste
`8004051-45.2024.8.05.0103`, HTTP 200, TJBA / 1ª Vara Criminal. Variáveis
`LAW_DATAJUD_URL`, `LAW_DATAJUD_AUTHORIZATION` e `LAW_COURT_WORKER_INTERVAL_MS=60000`
no `api.env` do DEV.

## Ciclo a validar na unidade

1. Cadastrar o processo com sigilo 0 (só o grau público dispara consulta externa).
2. Pedir a consulta pela tela (cadastro ou “Consultar agora”).
3. O agendador chama `CourtConsultationService.runDue` a cada
   `LAW_COURT_WORKER_INTERVAL_MS` (≥ 1000 ms) em `apps/law-api/src/server.ts`.
4. O resultado traz fonte (`datajud`), `consultedAt` e movimentos com data.
5. A primeira resposta com registros marca novidade (`has_news`); a lista mostra
   o selo NEW e o painel, “Novidade”.
6. Nenhuma tarefa é criada, alterada ou concluída; o processo em si não muda
   além da fila `law_court_consultations` e da auditoria
   `process.consultation.requested`.

## Cobertura automatizada

| Critério | Onde |
| --- | --- |
| Pedido → worker → `done` com fonte/data/entradas | `security.integration.test.ts` (REI-621) |
| Novidade na primeira resposta não vazia | `consultationHasNews` + integração |
| Sem mutação de tarefas/processo | snapshot no mesmo teste de integração |
| UI com fonte, data e “Novidade” | `apps/law-web/e2e/court-consultations.spec.ts` |
| Agendador ligado por env | `server.ts` (`setInterval` quando o intervalo é válido) |

A validação operacional no DEV continua necessária com a credencial real; os
testes acima cobrem o ciclo com fonte sintética, sem chaves nem CNJ reais.
