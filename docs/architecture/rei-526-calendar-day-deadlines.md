# REI-526: prazos em dias corridos

| Critério | Onde está |
|---|---|
| Contagem sempre em dias corridos | dias digitados (REI-552/553) e dias do modelo (REI-518) somam períodos de 24 h |
| Ajuste manual com auditoria | `PATCH` da tarefa (REI-521), evento `work.task.updated` com o prazo anterior e o novo |
| Indicação de vencida | listagens de tarefas e expedições, pela data em `America/Bahia` |

Dias úteis, feriados e suspensão estão fora do escopo.

## Premissas adotadas, sujeitas a confirmação

A issue deixou dois pontos abertos:

- **Marco inicial**: o envio do cadastro, ou a data de início informada ao usar um modelo.
- **Prazo próximo**: enquanto não há antecedência definida, a tela destaca apenas o que vence hoje.
  A pontuação da REI-550 tem a própria janela, configurável pela unidade.
