# REI-526: prazos em dias corridos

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
