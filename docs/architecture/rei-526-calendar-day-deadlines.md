# REI-526: prazos em dias corridos

## Estado em 12/12/2026

A contagem continua em dias corridos, mas "dias úteis, feriados e suspensão" deixaram de estar fora do escopo:

- A Agenda da unidade (feriados, recesso, dias sem expediente e afastamentos) é a fonte única de dias úteis, por decisão do [ADR-0004](../adr/0004-agenda-fonte-unica-de-dias-uteis.md). Código em `apps/law-api/src/agenda.ts` (classe `UnitCalendar`, rotas `/agenda/...`), tabelas em `apps/law-api/database/migrations/063_unit_agenda.sql` (`law_unit_calendar_events`, `law_staff_absences`), tela em `apps/law-web/app/sistema/agenda/`.
- Vencimento que cai em dia sem expediente passa ao próximo dia útil, mantendo a hora (CPP, art. 798, § 3º): `adjustToBusinessDay` em `apps/law-api/src/unit-calendar.ts`, usado na criação de tarefas por `expeditions.ts` (REI-717).
- A classe `DeadlineAdjuster` (`unit-calendar.ts`) leva ao dia útil as tarefas abertas que vencem em dia sem expediente, com registro no histórico. `server.ts` a executa ao subir o servidor e depois todo dia às 00:05 de Salvador; `agenda.ts` a chama de novo quando a Agenda da unidade muda. O histórico registra o autor técnico `system/unit-calendar`, que tem lotação própria, suspensa e sem papel, para a chave estrangeira da auditoria. Até 26/12/2026 ele não tinha essa lotação: o banco recusava o registro e nenhum ajuste era gravado.
- Dias de atraso para a subida de prioridade contam só dias úteis (`overdueBusinessDays` em `unit-calendar.ts`, usado por `task-escalation.ts`).
- O "prazo próximo" de 3 dias (`LAW_NEAR_DUE_DAYS`) continua em `apps/law-api/src/notifications.ts`.
- Testes: `apps/law-api/test/unit-calendar.test.ts`, `agenda.test.ts` e, com MySQL, `deadline-agenda.integration.test.ts`.

| Critério | Onde está |
|---|---|
| Contagem sempre em dias corridos | dias digitados (REI-552/553) e dias do modelo (REI-518) somam períodos de 24 h |
| Ajuste manual com auditoria | `PATCH` da tarefa (REI-521), evento `work.task.updated` com o prazo anterior e o novo |
| Indicação de vencida | listagens de tarefas e expedições, pela data em `America/Bahia` |

Dias úteis, feriados e suspensão estão fora do escopo.

## Decisões registradas

- **Marco inicial**: o prazo conta da criação da expedição (ou da tarefa avulsa). A data de início deixou
  de ser informada ao usar um modelo; cada tarefa recebe `criação + dias`, com o instante do servidor.
  O ajuste posterior das datas de uma expedição continua a partir do mesmo marco registrado no instantâneo.
- **Prazo próximo**: vence em até 3 dias corridos fixos (`LAW_NEAR_DUE_DAYS`), aplicado às listagens,
  às notificações e à pontuação da REI-550. A antecedência não é configurável pela tela.
